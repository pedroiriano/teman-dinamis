package main

import (
	"context"
	"errors"
	"flag"
	"google.golang.org/grpc"
	"google.golang.org/grpc/credentials"
	"log"
	"net/http"
	"net/url"
	"os"
	"os/signal"
	"strings"
	"syscall"
	pb "teman-dinamis/contracts/gen/activation/v1"
	"teman-dinamis/contracts/obs"
	"teman-dinamis/contracts/transport"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"teman-dinamis/forms/internal/forms"
)

func main() {
	probe := flag.Bool("probe", false, "check Form Schema readiness")
	dispatch := flag.Bool("dispatch-once", false, "run isolated F2.3 producer harness")
	dispatchEntity := flag.String("dispatch-entity", "", "synthetic entity UUID for harness")
	publisher := flag.Bool("publish", false, "run gRPC outbox publisher")
	publishOnce := flag.Bool("publish-once", false, "deliver one gRPC outbox command")
	activationProbe := flag.Bool("activation-probe", false, "verify activation transport for a CLI fixture")
	materialProbe := flag.Bool("material-probe", false, "verify rejection of incorrect service identity")
	probeDeadline := flag.Duration("probe-deadline", 4*time.Second, "CLI probe deadline")
	flag.Parse()
	if *probe {
		client := &http.Client{Timeout: 2 * time.Second}
		response, err := client.Get("http://127.0.0.1:8082/health/ready")
		if err != nil {
			log.Fatal("Form Schema unavailable")
		}
		response.Body.Close()
		if response.StatusCode != 200 {
			log.Fatal("Form Schema not ready")
		}
		return
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	password, err := os.ReadFile(os.Getenv("FORM_DB_PASSWORD_FILE"))
	if err != nil || strings.TrimSpace(string(password)) == "" {
		log.Fatal("database credential missing")
	}
	dsn := url.URL{Scheme: "postgres", User: url.UserPassword("form_runtime", strings.TrimSpace(string(password))),
		Host: "postgres:5432", Path: "/teman_dinamis", RawQuery: "sslmode=disable"}
	pool, err := pgxpool.New(ctx, dsn.String())
	if err != nil {
		log.Fatal("database pool configuration failed")
	}
	defer pool.Close()
	if *dispatch {
		key, err := os.ReadFile(os.Getenv("FORM_ACTIVATION_KEY_FILE"))
		if err != nil {
			log.Fatal("harness key unavailable")
		}
		if err = forms.DispatchOne(ctx, pool, os.Getenv("FORM_TEST_CONSUMER_URL"), []byte(strings.TrimSpace(string(key))), *dispatchEntity); err != nil {
			log.Fatal("scoped producer harness failed")
		}
		log.Print("scoped producer harness completed")
		return
	}
	if *publisher || *publishOnce {
		if err := publish(ctx, pool, *publishOnce, *dispatchEntity); err != nil {
			log.Fatal("activation publisher configuration failed")
		}
		return
	}
	if *activationProbe || *materialProbe {
		if err := probeActivation(ctx, pool, *materialProbe, *probeDeadline); err != nil {
			log.Fatal("activation probe failed")
		}
		return
	}
	if os.Getenv("ACTIVATION_TLS_DIR") != "" {
		if err := privateServer(ctx, pool); err != nil {
			log.Fatal("activation material listener failed")
		}
	}
	key, err := os.ReadFile(os.Getenv("FORM_IAM_KEY_FILE"))
	if err != nil || len(strings.TrimSpace(string(key))) < 32 {
		log.Fatal("IAM service key missing")
	}
	responseTLS, err := transport.TLS(os.Getenv("ACTIVATION_TLS_DIR"), transport.Form, transport.Submission, false)
	if err != nil {
		log.Fatal("response service identity missing")
	}
	responseConnection, err := grpc.NewClient("submission-engine-service:9083", grpc.WithTransportCredentials(credentials.NewTLS(responseTLS)), grpc.WithDefaultCallOptions(grpc.MaxCallRecvMsgSize(16*1024*1024)))
	if err != nil {
		log.Fatal("response channel configuration failed")
	}
	defer responseConnection.Close()
	handler, err := forms.NewHandler(pool, os.Getenv("FORM_PUBLIC_ORIGIN"), "http://iam:8081", strings.TrimSpace(string(key)), pb.NewSubmissionResponsesClient(responseConnection))
	if err != nil {
		log.Fatal(err)
	}
	metrics := obs.New("form-schema-service")
	server := &http.Server{Addr: ":8082", Handler: metrics.Wrap(handler), ReadHeaderTimeout: 3 * time.Second,
		ReadTimeout: 8 * time.Second, WriteTimeout: 35 * time.Second, IdleTimeout: 30 * time.Second}
	go func() {
		<-ctx.Done()
		shutdown, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		if err := server.Shutdown(shutdown); err != nil {
			_ = server.Close()
		}
	}()
	if err := server.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
		log.Fatal(err)
	}
}
