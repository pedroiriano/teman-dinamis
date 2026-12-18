package main

import (
	"context"
	"crypto/tls"
	"errors"
	"flag"
	"log"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"teman-dinamis/contracts/obs"
	"teman-dinamis/contracts/transport"
)

func main() {
	probe := flag.Bool("probe", false, "check notification readiness")
	flag.Parse()
	if *probe {
		response, err := (&http.Client{Timeout: 2 * time.Second}).Get("http://127.0.0.1:8084/health/ready")
		if err != nil {
			log.Fatal("notification unavailable")
		}
		defer response.Body.Close()
		if response.StatusCode != http.StatusNoContent {
			log.Fatal("notification not ready")
		}
		return
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	password, err := os.ReadFile(os.Getenv("NOTIFICATION_DB_PASSWORD_FILE"))
	if err != nil || strings.TrimSpace(string(password)) == "" {
		log.Fatal("notification database credential missing")
	}
	dsn := url.URL{Scheme: "postgres", User: url.UserPassword("notification_runtime", strings.TrimSpace(string(password))),
		Host: "postgres:5432", Path: "/teman_dinamis", RawQuery: "sslmode=disable"}
	pool, err := pgxpool.New(ctx, dsn.String())
	if err != nil {
		log.Fatal("notification database configuration invalid")
	}
	defer pool.Close()
	targets, err := loadTargets(os.Getenv("NOTIFICATION_WEBHOOK_TARGETS_FILE"))
	if err != nil {
		log.Fatal("notification webhook configuration invalid")
	}
	app := &service{pool: pool, targets: targets}
	directory := os.Getenv("ACTIVATION_TLS_DIR")
	producerTLS, err := transport.TLS(directory, transport.Notification, transport.Submission, true)
	if err != nil {
		log.Fatal("notification producer identity unavailable")
	}
	editorTLS, err := transport.TLS(directory, transport.Notification, transport.Form, true)
	if err != nil {
		log.Fatal("notification editor identity unavailable")
	}
	ingress := http.NewServeMux()
	ingress.HandleFunc("POST /events", app.ingest)
	editor := http.NewServeMux()
	editor.HandleFunc("GET /forms/{form}/events", app.feed)
	editor.HandleFunc("GET /forms/{form}/webhook", app.subscription)
	editor.HandleFunc("PUT /forms/{form}/webhook", app.subscription)
	metrics := obs.New("notification-audit-service")
	health := http.NewServeMux()
	health.HandleFunc("GET /health/ready", app.ready)
	go serve(stop, ":9084", metrics.Wrap(ingress), producerTLS)
	go serve(stop, ":9085", metrics.Wrap(editor), editorTLS)
	go serve(stop, ":8084", metrics.Wrap(health), nil)
	go app.runWebhooks(ctx, safeWebhookClient())
	<-ctx.Done()
}

func serve(stop context.CancelFunc, address string, handler http.Handler, config *tls.Config) {
	listener, err := net.Listen("tcp", address)
	if err != nil {
		log.Print("notification listener unavailable")
		stop()
		return
	}
	if config != nil {
		listener = tls.NewListener(listener, config)
	}
	server := &http.Server{Handler: handler, ReadHeaderTimeout: 3 * time.Second, ReadTimeout: 5 * time.Second,
		WriteTimeout: 15 * time.Second, IdleTimeout: 15 * time.Second, MaxHeaderBytes: 8192}
	if err := server.Serve(listener); err != nil && !errors.Is(err, http.ErrServerClosed) {
		log.Print("notification listener stopped")
		stop()
	}
}
