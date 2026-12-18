package main

import (
	"context"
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
	"google.golang.org/grpc"
	"google.golang.org/grpc/credentials"
	pb "teman-dinamis/contracts/gen/activation/v1"
	"teman-dinamis/contracts/obs"
	"teman-dinamis/contracts/transport"
	"teman-dinamis/submission/internal/application"
)

func main() {
	probe := flag.Bool("probe", false, "check Submission readiness")
	flag.Parse()
	if *probe {
		response, err := (&http.Client{Timeout: 2 * time.Second}).Get("http://127.0.0.1:8083/health/ready")
		if err != nil {
			log.Fatal("Submission unavailable")
		}
		response.Body.Close()
		if response.StatusCode != 200 {
			log.Fatal("Submission not ready")
		}
		return
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	password, err := os.ReadFile(os.Getenv("SUBMISSION_DB_PASSWORD_FILE"))
	if err != nil || strings.TrimSpace(string(password)) == "" {
		log.Fatal("Submission credential missing")
	}
	dsn := url.URL{Scheme: "postgres", User: url.UserPassword("submission_runtime", strings.TrimSpace(string(password))),
		Host: "postgres:5432", Path: "/teman_dinamis", RawQuery: "sslmode=disable"}
	// Jaga pool koneksi hangat agar tidak terjadi cold-start handshake PostgreSQL pada burst submit.
	poolCfg, err := pgxpool.ParseConfig(dsn.String())
	if err != nil {
		log.Fatal("Submission database configuration failed")
	}
	poolCfg.MinConns = 4
	poolCfg.MaxConns = 24
	poolCfg.MaxConnIdleTime = 10 * time.Minute
	poolCfg.HealthCheckPeriod = 30 * time.Second
	pool, err := pgxpool.NewWithConfig(ctx, poolCfg)
	if err != nil {
		log.Fatal("Submission database configuration failed")
	}
	defer pool.Close()
	directory := os.Getenv("ACTIVATION_TLS_DIR")
	serverTLS, err := transport.TLS(directory, transport.Submission, transport.Form, true)
	if err != nil {
		log.Fatal("Submission server identity missing")
	}
	clientTLS, err := transport.TLS(directory, transport.Submission, transport.Form, false)
	if err != nil {
		log.Fatal("Submission client identity missing")
	}
	conn, err := grpc.NewClient("form-schema-service:9082", grpc.WithTransportCredentials(credentials.NewTLS(clientTLS)),
		grpc.WithDefaultCallOptions(grpc.MaxCallRecvMsgSize(1024*1024)))
	if err != nil {
		log.Fatal("Form Schema connection configuration failed")
	}
	defer conn.Close()
	key, err := os.ReadFile(os.Getenv("FORM_ACTIVATION_KEY_FILE"))
	if err != nil || len(strings.TrimSpace(string(key))) < 32 {
		log.Fatal("Activation key missing")
	}
	listener, err := net.Listen("tcp", ":9083")
	if err != nil {
		log.Fatal("Activation listener unavailable")
	}
	pdpKekRaw, err := os.ReadFile(os.Getenv("SUBMISSION_PDP_KEK_FILE"))
	if err != nil || len(strings.TrimSpace(string(pdpKekRaw))) < 64 {
		log.Fatal("Submission PDP KEK missing")
	}
	pdpCipher, err := application.NewPDPCipherFromHex(strings.TrimSpace(string(pdpKekRaw)))
	if err != nil {
		log.Fatal("Submission PDP KEK invalid")
	}
	service := grpc.NewServer(grpc.Creds(credentials.NewTLS(serverTLS)), grpc.MaxRecvMsgSize(transport.MaxCommandBytes))
	pb.RegisterSubmissionActivationServer(service, &application.Activation{Pool: pool,
		Material: pb.NewFormActivationMaterialClient(conn), Key: []byte(strings.TrimSpace(string(key)))})
	pb.RegisterSubmissionResponsesServer(service, &application.Responses{Pool: pool, PDPCipher: pdpCipher})
	go func() {
		if err := service.Serve(listener); err != nil {
			log.Print("Activation listener stopped")
			stop()
		}
	}()
	intakeKey, err := os.ReadFile(os.Getenv("SUBMISSION_INTAKE_KEY_FILE"))
	if err != nil || len(strings.TrimSpace(string(intakeKey))) < 32 {
		log.Fatal("Intake key missing")
	}
	mux := http.NewServeMux()
	intake := &application.Intake{Pool: pool, Key: []byte(strings.TrimSpace(string(intakeKey))), PDPCipher: pdpCipher, Origin: os.Getenv("SUBMISSION_PUBLIC_ORIGIN"), ScannerAddress: os.Getenv("CLAMAV_ADDRESS")}
	intake.Register(mux)
	go intake.RunAttachmentCleanup(ctx)
	go application.RunPDPRetentionCleanup(ctx, pool)
	go application.RunLegacyEmailBackfill(ctx, pool, pdpCipher)
	eventTLS, err := transport.TLS(directory, transport.Submission, transport.Notification, false)
	if err != nil {
		log.Fatal("Notification transport identity missing")
	}
	eventClient := &http.Client{Timeout: 5 * time.Second, Transport: &http.Transport{TLSClientConfig: eventTLS},
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	go application.RunResponseDelivery(ctx, pool, eventClient, "https://notification-audit-service:9084/events")
	mux.HandleFunc("GET /health/ready", func(w http.ResponseWriter, r *http.Request) {
		check, cancel := context.WithTimeout(r.Context(), time.Second)
		defer cancel()
		var version int
		if err := pool.QueryRow(check, "SELECT max(version) FROM submission.schema_migrations").Scan(&version); err != nil || version < 21 {
			w.WriteHeader(503)
			return
		}
		w.WriteHeader(200)
	})
	metrics := obs.New("submission-engine-service")
	server := &http.Server{Addr: ":8083", Handler: metrics.Wrap(mux), ReadHeaderTimeout: 3 * time.Second,
		ReadTimeout: 5 * time.Second, WriteTimeout: 5 * time.Second, IdleTimeout: 30 * time.Second}
	go func() {
		<-ctx.Done()
		service.Stop()
		finish, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = server.Shutdown(finish)
	}()
	if err := server.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
		log.Fatal("Submission HTTP listener failed")
	}
}
