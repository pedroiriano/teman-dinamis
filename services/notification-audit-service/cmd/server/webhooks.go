package main

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"os"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"teman-dinamis/contracts/events"
)

type webhookTarget struct {
	ID  string `json:"id"`
	URL string `json:"url"`
	Key string `json:"key"`
}

var targetID = regexp.MustCompile(`^[a-z][a-z0-9-]{1,39}$`)

func (target webhookTarget) binding() string {
	sum := sha256.Sum256([]byte(target.URL))
	return target.ID + ":" + hex.EncodeToString(sum[:])
}

func loadTargets(path string) (map[string]webhookTarget, error) {
	raw, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	var list []webhookTarget
	if len(raw) > 32768 || json.Unmarshal(raw, &list) != nil || list == nil || len(list) > 20 {
		return nil, errors.New("invalid target file")
	}
	targets := make(map[string]webhookTarget, len(list))
	for _, target := range list {
		u, err := url.Parse(target.URL)
		key, keyErr := hex.DecodeString(target.Key)
		if err != nil || !safeTargetURL(u) || !targetID.MatchString(target.ID) || keyErr != nil || len(key) != 32 || targets[target.ID].ID != "" {
			return nil, errors.New("invalid webhook target")
		}
		targets[target.ID] = target
	}
	return targets, nil
}

func safeTargetURL(u *url.URL) bool {
	return u != nil && u.Scheme == "https" && u.User == nil && strings.Contains(u.Hostname(), ".") &&
		net.ParseIP(u.Hostname()) == nil && (u.Port() == "" || u.Port() == "443") &&
		u.Fragment == "" && u.RawQuery == "" && !u.ForceQuery
}

var blockedNetworks = []netip.Prefix{
	netip.MustParsePrefix("0.0.0.0/8"), netip.MustParsePrefix("100.64.0.0/10"), netip.MustParsePrefix("192.0.0.0/24"),
	netip.MustParsePrefix("192.0.2.0/24"), netip.MustParsePrefix("198.18.0.0/15"), netip.MustParsePrefix("198.51.100.0/24"),
	netip.MustParsePrefix("203.0.113.0/24"), netip.MustParsePrefix("240.0.0.0/4"), netip.MustParsePrefix("64:ff9b::/96"),
	netip.MustParsePrefix("64:ff9b:1::/48"), netip.MustParsePrefix("2001::/32"), netip.MustParsePrefix("2001:db8::/32"),
	netip.MustParsePrefix("2002::/16"),
}

func publicIP(address netip.Addr) bool {
	address = address.Unmap()
	if !address.IsGlobalUnicast() || address.IsPrivate() {
		return false
	}
	for _, network := range blockedNetworks {
		if network.Contains(address) {
			return false
		}
	}
	return true
}

func safeWebhookClient() *http.Client {
	return &http.Client{Timeout: 5 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
		Transport: &http.Transport{DisableKeepAlives: true, TLSHandshakeTimeout: 3 * time.Second,
			DialContext: func(ctx context.Context, network, address string) (net.Conn, error) {
				host, port, err := net.SplitHostPort(address)
				if err != nil || port != "443" {
					return nil, errors.New("webhook address rejected")
				}
				addresses, err := net.DefaultResolver.LookupNetIP(ctx, "ip", host)
				if err != nil || len(addresses) == 0 {
					return nil, errors.New("webhook resolution unavailable")
				}
				for _, address := range addresses {
					if !publicIP(address) {
						return nil, errors.New("webhook resolved to a non-public address")
					}
				}
				// Dial the verified addresses directly. TLS still checks the
				// hostname from the configured HTTPS URL.
				dialer := &net.Dialer{Timeout: 2 * time.Second}
				for _, address := range addresses {
					conn, err := dialer.DialContext(ctx, network, net.JoinHostPort(address.Unmap().String(), port))
					if err == nil {
						return conn, nil
					}
				}
				return nil, errors.New("webhook connection unavailable")
			}}}
}

type subscriptionState struct {
	Target          string         `json:"target"`
	TargetAvailable bool           `json:"target_available"`
	Revision        int            `json:"revision"`
	Targets         []string       `json:"targets"`
	Delivery        map[string]int `json:"delivery"`
}

func (s *service) subscription(w http.ResponseWriter, r *http.Request) {
	scope, actor := requestScope(r), r.Header.Get("X-TD-Actor")
	if !scope.Valid() || !events.ValidID(actor) {
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	var input struct {
		Target   string `json:"target"`
		Revision int    `json:"revision"`
	}
	if r.Method == http.MethodPut {
		if !decode(w, r, &input) || input.Revision < 0 || input.Target != "" && s.targets[input.Target].ID == "" {
			w.WriteHeader(http.StatusBadRequest)
			return
		}
	}
	ctx, cancel := context.WithTimeout(r.Context(), 4*time.Second)
	defer cancel()
	state := subscriptionState{Targets: make([]string, 0, len(s.targets)), Delivery: map[string]int{}}
	for id := range s.targets {
		state.Targets = append(state.Targets, id)
	}
	sort.Strings(state.Targets)
	err := scoped(ctx, s.pool, scope, func(tx pgx.Tx) error {
		if r.Method == http.MethodPut {
			if err := lockForm(ctx, tx, scope.Form); err != nil {
				return err
			}
		}
		var current string
		err := tx.QueryRow(ctx, `SELECT target,revision FROM notification.subscriptions WHERE form_id=$1`, scope.Form).Scan(&current, &state.Revision)
		if err != nil && err != pgx.ErrNoRows {
			return err
		}
		if r.Method == http.MethodPut {
			if state.Revision != input.Revision {
				return errConflict
			}
			next := ""
			if input.Target != "" {
				next = s.targets[input.Target].binding()
			}
			if current != next {
				current, state.Revision = next, state.Revision+1
				_, err = tx.Exec(ctx, `INSERT INTO notification.subscriptions(form_id,entity_id,unit_id,target,revision)
					VALUES($1,$2,nullif($3,'')::uuid,$4,$5) ON CONFLICT(form_id) DO UPDATE
					SET target=excluded.target,revision=excluded.revision,changed_at=now()`, scope.Form, scope.Entity, scope.Unit, current, state.Revision)
				if err != nil {
					return err
				}
				if _, err = tx.Exec(ctx, `INSERT INTO notification.subscription_audit(form_id,entity_id,unit_id,actor_id,revision,target)
					VALUES($1,$2,nullif($3,'')::uuid,$4,$5,$6)`, scope.Form, scope.Entity, scope.Unit, actor, state.Revision, current); err != nil {
					return err
				}
			}
		}
		state.Target, _, _ = strings.Cut(current, ":")
		selected, ok := s.targets[state.Target]
		state.TargetAvailable = current == "" || ok && selected.binding() == current
		rows, err := tx.Query(ctx, `SELECT state,count(*) FROM notification.deliveries WHERE form_id=$1 GROUP BY state`, scope.Form)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var status string
			var count int
			if err := rows.Scan(&status, &count); err != nil {
				return err
			}
			state.Delivery[status] = count
		}
		return rows.Err()
	})
	if errors.Is(err, errConflict) {
		w.WriteHeader(http.StatusConflict)
	} else if err != nil {
		w.WriteHeader(http.StatusServiceUnavailable)
	} else {
		jsonReply(w, http.StatusOK, state)
	}
}

func (s *service) runWebhooks(ctx context.Context, client *http.Client) {
	for ctx.Err() == nil {
		if s.sendPending(ctx, client) {
			continue
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(time.Second):
		}
	}
}

func (s *service) sendPending(ctx context.Context, client *http.Client) bool {
	step, cancel := context.WithTimeout(ctx, 9*time.Second)
	defer cancel()
	var lease, binding string
	var event events.Response
	if err := s.pool.QueryRow(step, `SELECT lease,target,payload FROM notification.claim_delivery()`).Scan(&lease, &binding, &event); err != nil {
		return false
	}
	result := "CANCELLED"
	id, _, _ := strings.Cut(binding, ":")
	// An operator changing a URL under the same ID cannot repoint
	// deliveries for the endpoint that the form owner approved.
	if target, ok := s.targets[id]; ok && target.binding() == binding {
		result = sendWebhook(step, client, target, event)
	}
	_, err := s.pool.Exec(step, `SELECT notification.finish_delivery($1,$2)`, lease, result)
	return err == nil
}

func sendWebhook(ctx context.Context, client *http.Client, target webhookTarget, event events.Response) string {
	// Tenant, unit, internal actor and response ID stay in the audit ledger.
	body, _ := json.Marshal(struct {
		ID      string    `json:"id"`
		Type    string    `json:"type"`
		Form    string    `json:"form_id"`
		Version int       `json:"version"`
		Time    time.Time `json:"occurred_at"`
	}{event.ID, event.Type, event.Form, event.Version, event.Time})
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, target.URL, bytes.NewReader(body))
	if err != nil {
		return "FAILED"
	}
	timestamp := strconv.FormatInt(time.Now().Unix(), 10)
	key, _ := hex.DecodeString(target.Key)
	mac := hmac.New(sha256.New, key)
	_, _ = mac.Write([]byte(timestamp + "."))
	_, _ = mac.Write(body)
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("X-TD-Event-ID", event.ID)
	request.Header.Set("X-TD-Timestamp", timestamp)
	request.Header.Set("X-TD-Signature", "sha256="+hex.EncodeToString(mac.Sum(nil)))
	reply, err := client.Do(request)
	if err != nil {
		return "RETRY"
	}
	reply.Body.Close()
	switch {
	case reply.StatusCode >= 200 && reply.StatusCode < 300:
		return "DELIVERED"
	case reply.StatusCode >= 500 || reply.StatusCode == 408 || reply.StatusCode == 425 || reply.StatusCode == 429:
		return "RETRY"
	default:
		return "FAILED"
	}
}
