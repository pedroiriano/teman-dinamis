package events

import (
	"regexp"
	"time"
)

var objectID = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)

type Scope struct {
	Form   string `json:"form_id"`
	Entity string `json:"entity_id"`
	Unit   string `json:"unit_id,omitempty"`
}

func ValidID(id string) bool { return objectID.MatchString(id) }
func (scope Scope) Valid() bool {
	return ValidID(scope.Form) && ValidID(scope.Entity) && (scope.Unit == "" || ValidID(scope.Unit))
}

// Response is the complete wire allowlist. Answer values, assets, and
// participant details never leave Submission in this event.
type Response struct {
	Scope
	ID         string    `json:"id"`
	Type       string    `json:"type"`
	Time       time.Time `json:"occurred_at"`
	Version    int       `json:"version"`
	ResponseID string    `json:"response_id"`
	ActorID    string    `json:"actor_id,omitempty"`
}

func (event Response) Valid() bool {
	if !event.Scope.Valid() || !ValidID(event.ID) || event.Time.IsZero() || (event.ActorID != "" && !ValidID(event.ActorID)) {
		return false
	}
	switch event.Type {
	case "response.accepted.v1", "response.edited.v1", "grade.updated.v1", "grade.released.v1", "asset.downloaded.v1", "pdp.dlp_flagged.v1":
		return ValidID(event.ResponseID) && event.Version > 0
	case "pdp.response_unmask.v1", "pdp.retention_purge.v1":
		return ValidID(event.ResponseID) && event.Version >= 0
	case "pdp.response_export.v1":
		return (event.ResponseID == "" || ValidID(event.ResponseID)) && event.Version > 0
	default:
		return false
	}
}
