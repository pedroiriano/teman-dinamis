package main

import (
	"context"
	"errors"
	"flag"
	"log"
	"net/http"
	"net/url"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"teman-dinamis/iam/internal/iam"
	"teman-dinamis/iam/internal/obs"
)

func main() {
	probe := flag.Bool("probe", false, "check IAM readiness")
	provision := flag.Bool("provision", false, "apply an operator provisioning plan from standard input")
	flag.Parse()
	if *probe {
		client := http.Client{Timeout: 2 * time.Second}
		response, err := client.Get("http://127.0.0.1:8081/health/ready")
		if err != nil {
			log.Fatal("IAM is unavailable")
		}
		response.Body.Close()
		if response.StatusCode != http.StatusOK {
			log.Fatal("IAM is not ready")
		}
		return
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	user, passwordFile := "iam_runtime", "IAM_DB_PASSWORD_FILE"
	if *provision {
		user, passwordFile = "teman_admin", "IAM_ADMIN_PASSWORD_FILE"
	}
	password, err := iam.ReadSecret(os.Getenv(passwordFile))
	if err != nil {
		log.Fatal("IAM database credential file is missing or empty")
	}
	credentials, err := iam.NewCredentials(os.Getenv("IAM_MFA_KEY_FILE"))
	if err != nil {
		log.Fatal(err)
	}
	// Koneksi ini hanya melalui jaringan privat Compose lokal.
	dsn := url.URL{
		Scheme: "postgres", User: url.UserPassword(user, password),
		Host: "postgres:5432", Path: "/teman_dinamis", RawQuery: "sslmode=disable",
	}
	pool, err := pgxpool.New(ctx, dsn.String())
	if err != nil {
		log.Fatal("cannot configure IAM database pool")
	}
	defer pool.Close()

	if *provision {
		if err := iam.Provision(ctx, pool, credentials, os.Stdin); err != nil {
			log.Fatal("provisioning failed: ", err)
		}
		log.Print("provisioning completed")
		return
	}
	serviceKey, err := iam.ReadSecret(os.Getenv("IAM_FORM_KEY_FILE"))
	if err != nil {
		log.Fatal("form service key is missing")
	}
	profileCipher, err := iam.NewProfileCipher(os.Getenv("IAM_PROFILE_KEY_FILE"))
	if err != nil {
		log.Fatal("profile encryption key is missing or invalid: ", err)
	}
	// Enkripsi aditif & pembersihan nilai plaintext lama pada iam.account_profiles saat startup.
	if migrated, err := iam.BackfillPlaintextProfiles(ctx, pool, profileCipher); err != nil {
		log.Printf("warning: profile encryption backfill skipped/partial: %v", err)
	} else if migrated > 0 {
		log.Printf("profile encryption backfill completed for %d account(s)", migrated)
	}
	handler, err := iam.NewHandler(pool, credentials, os.Getenv("IAM_PUBLIC_ORIGIN"), serviceKey, profileCipher)
	if err != nil {
		log.Fatal(err)
	}

	metrics := obs.New("iam-rbac-service")
	server := &http.Server{
		Addr: ":8081", Handler: metrics.Wrap(handler), ReadHeaderTimeout: 3 * time.Second,
		ReadTimeout: 5 * time.Second, WriteTimeout: 5 * time.Second, IdleTimeout: 30 * time.Second,
	}
	go func() {
		<-ctx.Done()
		shutdown, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		if err := server.Shutdown(shutdown); err != nil {
			_ = server.Close()
		}
	}()
	log.Print("IAM readiness endpoint listening on :8081")
	if err := server.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
		log.Fatal(err)
	}
}
