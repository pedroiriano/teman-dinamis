package forms

import (
	"encoding/json"
	"net/http"
	"sort"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5"
)

type Difference struct {
	Path   string `json:"path"`
	Before any    `json:"before"`
	After  any    `json:"after"`
}

func flatten(path string, value any, result map[string]any) {
	switch item := value.(type) {
	case map[string]any:
		for key, child := range item {
			next := key
			if path != "" {
				next = path + "." + key
			}
			flatten(next, child, result)
		}
	case []any:
		ids := []string{}
		for _, child := range item {
			object, ok := child.(map[string]any)
			if !ok {
				result[path] = value
				return
			}
			id, ok := object["id"].(string)
			if !ok {
				result[path] = value
				return
			}
			ids = append(ids, id)
		}
		result[path+".$order"] = strings.Join(ids, ",")
		for index, child := range item {
			flatten(path+"["+ids[index]+"]", child, result)
		}
	default:
		result[path] = value
	}
}

func compareVersions(a, b VersionSnapshot) []Difference {
	left, right := map[string]any{}, map[string]any{}
	project := func(v VersionSnapshot) any {
		raw, _ := json.Marshal(map[string]any{"title": v.Title, "metadata": v.Metadata, "fields": v.Fields,
			"settings": v.Settings, "review_required": v.ReviewRequired})
		var value any
		_ = json.Unmarshal(raw, &value)
		return value
	}
	flatten("", project(a), left)
	flatten("", project(b), right)
	keys := map[string]bool{}
	for k := range left {
		keys[k] = true
	}
	for k := range right {
		keys[k] = true
	}
	sorted := []string{}
	for k := range keys {
		sorted = append(sorted, k)
	}
	sort.Strings(sorted)
	differences := []Difference{}
	for _, key := range sorted {
		x, _ := json.Marshal(left[key])
		y, _ := json.Marshal(right[key])
		if string(x) != string(y) {
			differences = append(differences, Difference{Path: key, Before: left[key], After: right[key]})
		}
	}
	return differences
}

func (s *server) compare(w http.ResponseWriter, r *http.Request, scope requestScope) {
	from, e1 := strconv.Atoi(r.URL.Query().Get("from"))
	to, e2 := strconv.Atoi(r.URL.Query().Get("to"))
	if e1 != nil || e2 != nil || from < 1 || to < 1 {
		writeError(w, requestError{400, "Dua nomor versi diperlukan."})
		return
	}
	var differences []Difference
	err := s.scoped(r.Context(), scope, func(tx pgx.Tx) error {
		a, err := loadVersion(r.Context(), tx, r.PathValue("draft"), from)
		if err != nil {
			return err
		}
		b, err := loadVersion(r.Context(), tx, r.PathValue("draft"), to)
		if err != nil {
			return err
		}
		differences = compareVersions(a.Snapshot, b.Snapshot)
		return nil
	})
	if err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, 200, map[string]any{"from": from, "to": to, "differences": differences})
}
