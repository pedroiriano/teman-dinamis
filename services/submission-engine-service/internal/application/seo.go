package application

import (
	"context"
	"encoding/xml"
	"errors"
	"html"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

const unindexedShell = http.StatusTeapot // Internal gateway signal to serve the generic shell.

var shellClient = &http.Client{
	Timeout:       2 * time.Second,
	Transport:     &http.Transport{MaxIdleConnsPerHost: 8, IdleConnTimeout: 30 * time.Second},
	CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
}

func (service *Intake) canonicalOrigin() (string, bool) {
	origin, err := url.Parse(service.Origin)
	if err != nil || origin.Hostname() == "" || origin.User != nil ||
		(origin.Scheme != "http" && origin.Scheme != "https") ||
		(origin.Path != "" && origin.Path != "/") || origin.RawQuery != "" || origin.Fragment != "" {
		return "", false
	}
	return origin.Scheme + "://" + origin.Host, true
}

func (service *Intake) shouldIndex(ctx context.Context, id string) (bool, error) {
	var indexable bool
	err := pgx.BeginFunc(ctx, service.Pool, func(tx pgx.Tx) error {
		var entity string
		var unit *string
		if err := tx.QueryRow(ctx, `SELECT entity_id,unit_id FROM submission.public_scope($1)`, id).Scan(&entity, &unit); err != nil {
			return err
		}
		unitID := ""
		if unit != nil {
			unitID = *unit
		}
		if err := setIntakeScope(ctx, tx, entity, unitID); err != nil {
			return err
		}
		gate, err := readGate(ctx, tx, id)
		if err == nil {
			indexable = gate.Settings.Indexable && gate.available(time.Now().UTC()) == nil
		}
		return err
	})
	return indexable, err
}

func renderIndexedShell(shell, canonical string) (string, bool) {
	const robots = `<meta name="robots" content="noindex" />`
	const root = `<div id="root"></div>`
	if !strings.Contains(shell, robots) || !strings.Contains(shell, root) {
		return "", false
	}
	// Only the configured origin and effective form ID enter HTML. Form labels,
	// free-text metadata, participant answers and keys never enter the index.
	head := `<meta name="robots" content="index, follow" />` +
		`<meta name="description" content="Isi formulir layanan Pemerintah Kota Depok melalui Teman Dinamis." />` +
		`<link rel="canonical" href="` + html.EscapeString(canonical) + `" />`
	shell = strings.Replace(shell, robots, head, 1)
	return strings.Replace(shell, root, `<div id="root"><main><h1>Formulir layanan Pemerintah Kota Depok</h1><p>Buka Teman Dinamis untuk mengisi formulir ini.</p></main></div>`, 1), true
}

func (service *Intake) indexablePage(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	id := r.PathValue("form")
	origin, valid := service.canonicalOrigin()
	if !valid || !intakeID.MatchString(id) || r.URL.RawQuery != "" {
		w.WriteHeader(unindexedShell)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), time.Second)
	defer cancel()
	eligible, err := service.shouldIndex(ctx, id)
	if err != nil || !eligible {
		w.WriteHeader(unindexedShell)
		return
	}
	// Fetch current hashed Vite assets from the internal gateway listener.
	request, err := http.NewRequestWithContext(r.Context(), http.MethodGet, "http://gateway:8088/index.html", nil)
	if err != nil {
		w.WriteHeader(unindexedShell)
		return
	}
	response, err := shellClient.Do(request)
	if err != nil {
		w.WriteHeader(unindexedShell)
		return
	}
	defer response.Body.Close()
	const limit = 64 << 10
	body, err := io.ReadAll(io.LimitReader(response.Body, limit+1))
	if err != nil || response.StatusCode != http.StatusOK || len(body) > limit {
		w.WriteHeader(unindexedShell)
		return
	}
	shell, ok := renderIndexedShell(string(body), origin+"/f/"+id)
	if !ok {
		w.WriteHeader(unindexedShell)
		return
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	_, _ = io.WriteString(w, shell)
}

type sitemap struct {
	XMLName xml.Name `xml:"urlset"`
	NS      string   `xml:"xmlns,attr"`
	URLs    []struct {
		Location string `xml:"loc"`
	} `xml:"url"`
}

func (service *Intake) publicSitemap(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	origin, ok := service.canonicalOrigin()
	if !ok {
		w.WriteHeader(http.StatusServiceUnavailable)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
	defer cancel()
	journal := sitemap{NS: "http://www.sitemaps.org/schemas/sitemap/0.9"}
	rows, err := service.Pool.Query(ctx, `SELECT form_id::text FROM submission.indexable_forms()`)
	if err == nil {
		defer rows.Close()
		for rows.Next() {
			var id string
			if err = rows.Scan(&id); err != nil {
				break
			}
			journal.URLs = append(journal.URLs, struct {
				Location string `xml:"loc"`
			}{origin + "/f/" + id})
		}
		err = errors.Join(err, rows.Err())
	}
	if err != nil {
		w.WriteHeader(http.StatusServiceUnavailable)
		return
	}
	w.Header().Set("Content-Type", "application/xml; charset=utf-8")
	_, _ = io.WriteString(w, xml.Header)
	_ = xml.NewEncoder(w).Encode(journal)
}
