package application

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"teman-dinamis/contracts/events"
)

// RunResponseDelivery retries an unacknowledged event after its lease. A
// successful return from the receiver proves the consumer transaction committed.
// When ANALYTICS_EVENT_ENDPOINT is configured, the same PII-free event envelope
// is also delivered idempotently to analytics-aggregation-service.
func RunResponseDelivery(ctx context.Context, pool *pgxpool.Pool, client *http.Client, endpoint string) {
	analyticsEndpoint := strings.TrimSpace(os.Getenv("ANALYTICS_EVENT_ENDPOINT"))
	var analyticsKey string
	if keyFile := strings.TrimSpace(os.Getenv("ANALYTICS_INTERNAL_KEY_FILE")); keyFile != "" {
		if raw, err := os.ReadFile(keyFile); err == nil {
			analyticsKey = strings.TrimSpace(string(raw))
		}
	}
	analyticsClient := &http.Client{
		Timeout:       5 * time.Second,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}
	for ctx.Err() == nil {
		worked, err := deliverResponseEvent(ctx, pool, client, endpoint, analyticsClient, analyticsEndpoint, analyticsKey)
		if err != nil && ctx.Err() == nil {
			log.Print("response event delivery unavailable")
		}
		if worked && err == nil {
			continue
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(time.Second):
		}
	}
}

func deliverResponseEvent(ctx context.Context, pool *pgxpool.Pool, client *http.Client, endpoint string, analyticsClient *http.Client, analyticsEndpoint, analyticsKey string) (bool, error) {
	step, cancel := context.WithTimeout(ctx, 9*time.Second)
	defer cancel()
	var lease string
	var event events.Response
	err := pool.QueryRow(step, `SELECT lease,event FROM submission.claim_response_event()`).Scan(&lease, &event)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	result := "REJECT"
	if event.Valid() {
		raw, _ := json.Marshal(event)
		request, err := http.NewRequestWithContext(step, http.MethodPost, endpoint, bytes.NewReader(raw))
		if err != nil {
			return true, err
		}
		request.Header.Set("Content-Type", "application/json")
		result = "RETRY"
		if reply, err := client.Do(request); err == nil {
			reply.Body.Close()
			switch reply.StatusCode {
			case http.StatusNoContent:
				result = "OK"
			case http.StatusBadRequest, http.StatusConflict:
				result = "REJECT"
			}
		}
		// Kirim amplop event non-PII yang sama ke analytics-aggregation-service secara idempoten.
		if result == "OK" && analyticsEndpoint != "" && analyticsClient != nil {
			aReq, err := http.NewRequestWithContext(step, http.MethodPost, analyticsEndpoint, bytes.NewReader(raw))
			if err == nil {
				aReq.Header.Set("Content-Type", "application/json")
				if analyticsKey != "" {
					aReq.Header.Set("X-Internal-Key", analyticsKey)
				}
				if aReply, aErr := analyticsClient.Do(aReq); aErr == nil {
					aReply.Body.Close()
					if aReply.StatusCode != http.StatusNoContent && aReply.StatusCode != http.StatusOK {
						result = "RETRY"
					}
				} else {
					result = "RETRY"
				}
			}
		}
	}
	_, err = pool.Exec(step, `SELECT submission.finish_response_event($1,$2)`, lease, result)
	return true, err
}
