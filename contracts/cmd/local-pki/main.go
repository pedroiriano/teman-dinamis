package main

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/pem"
	"flag"
	"fmt"
	"math/big"
	"net/url"
	"os"
	"path/filepath"
	"time"
)

func main() {
	directory := flag.String("dir", "", "direktori PKI pengembangan lokal")
	flag.Parse()
	if *directory == "" {
		panic("direktori PKI diperlukan")
	}
	if err := setup(*directory); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	fmt.Println("PASS PKI layanan lokal")
}

func setup(directory string) error {
	names := []string{"ca.crt", "ca.key", "form-schema-service.crt", "form-schema-service.key",
		"submission-engine-service.crt", "submission-engine-service.key"}
	count := 0
	for _, name := range names {
		if _, err := os.Stat(filepath.Join(directory, name)); err == nil {
			count++
		}
	}
	// Pertahankan CA dan identitas yang sudah ada. Set yang parsial memerlukan
	// pemulihan oleh operator, agar setup tidak merotasi secret tersimpan.
	if count > 0 {
		if count != len(names) {
			return fmt.Errorf("PKI lokal tidak lengkap, pulihkan berkas yang hilang")
		}
		for _, name := range []string{"ca.crt", "form-schema-service.crt", "submission-engine-service.crt"} {
			raw, err := os.ReadFile(filepath.Join(directory, name))
			if err != nil {
				return err
			}
			block, _ := pem.Decode(raw)
			if block == nil {
				return fmt.Errorf("sertifikat lokal tidak valid")
			}
			certificate, err := x509.ParseCertificate(block.Bytes)
			if err != nil || time.Now().After(certificate.NotAfter) {
				return fmt.Errorf("sertifikat lokal perlu diperbarui oleh operator")
			}
		}
		return ensureNotificationIdentity(directory)
	}
	if err := os.MkdirAll(directory, 0700); err != nil {
		return err
	}
	now := time.Now()
	caKey, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return err
	}
	ca := &x509.Certificate{SerialNumber: big.NewInt(1), Subject: pkix.Name{CommonName: "Teman Dinamis Local Services"},
		NotBefore: now.Add(-time.Hour), NotAfter: now.AddDate(2, 0, 0), IsCA: true, BasicConstraintsValid: true,
		KeyUsage: x509.KeyUsageCertSign | x509.KeyUsageCRLSign}
	if err := writePair(directory, "ca", ca, ca, &caKey.PublicKey, caKey, caKey); err != nil {
		return err
	}
	for index, identity := range []string{"form-schema-service", "submission-engine-service"} {
		key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
		if err != nil {
			return err
		}
		uri, _ := url.Parse("spiffe://teman-dinamis/services/" + identity)
		cert := &x509.Certificate{SerialNumber: big.NewInt(int64(index + 2)), Subject: pkix.Name{CommonName: identity},
			DNSNames: []string{identity}, URIs: []*url.URL{uri}, NotBefore: now.Add(-time.Hour), NotAfter: now.AddDate(1, 0, 0),
			KeyUsage: x509.KeyUsageDigitalSignature, ExtKeyUsage: []x509.ExtKeyUsage{x509.ExtKeyUsageClientAuth, x509.ExtKeyUsageServerAuth}}
		if err := writePair(directory, identity, cert, ca, &key.PublicKey, caKey, key); err != nil {
			return err
		}
	}
	return ensureNotificationIdentity(directory)
}

func ensureNotificationIdentity(directory string) error {
	const identity = "notification-audit-service"
	_, certErr := os.Stat(filepath.Join(directory, identity+".crt"))
	_, keyErr := os.Stat(filepath.Join(directory, identity+".key"))
	if certErr == nil && keyErr == nil {
		_, err := tls.LoadX509KeyPair(filepath.Join(directory, identity+".crt"), filepath.Join(directory, identity+".key"))
		return err
	}
	if !os.IsNotExist(certErr) || !os.IsNotExist(keyErr) {
		return fmt.Errorf("identitas notifikasi tidak lengkap")
	}
	// Tambahkan satu identitas pada CA yang sudah ada. Jangan mengganti
	// identitas Form Schema atau Submission ketika host memperbarui stack.
	pair, err := tls.LoadX509KeyPair(filepath.Join(directory, "ca.crt"), filepath.Join(directory, "ca.key"))
	if err != nil {
		return err
	}
	ca, err := x509.ParseCertificate(pair.Certificate[0])
	if err != nil {
		return err
	}
	caKey, ok := pair.PrivateKey.(*ecdsa.PrivateKey)
	if !ok {
		return fmt.Errorf("kunci CA lokal tidak valid")
	}
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return err
	}
	uri, _ := url.Parse("spiffe://teman-dinamis/services/" + identity)
	now := time.Now()
	cert := &x509.Certificate{SerialNumber: big.NewInt(4), Subject: pkix.Name{CommonName: identity},
		DNSNames: []string{identity}, URIs: []*url.URL{uri}, NotBefore: now.Add(-time.Hour), NotAfter: minTime(now.AddDate(1, 0, 0), ca.NotAfter),
		KeyUsage: x509.KeyUsageDigitalSignature, ExtKeyUsage: []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth}}
	return writePair(directory, identity, cert, ca, &key.PublicKey, caKey, key)
}

func minTime(first, second time.Time) time.Time {
	if first.Before(second) {
		return first
	}
	return second
}

func writePair(directory, name string, cert, parent *x509.Certificate, public *ecdsa.PublicKey, signer, key *ecdsa.PrivateKey) error {
	der, err := x509.CreateCertificate(rand.Reader, cert, parent, public, signer)
	if err != nil {
		return err
	}
	rawKey, err := x509.MarshalPKCS8PrivateKey(key)
	if err != nil {
		return err
	}
	keyMode := os.FileMode(0644)
	if name == "ca" {
		keyMode = 0600
	}
	// Direktori host 0700 membatasi traversal. Compose file-secrets memakai
	// bind mount sehingga key layanan harus terbaca UID runtime non-root.
	// Kunci CA tetap 0600 dan tidak dipasang pada container aplikasi.
	if err := os.WriteFile(filepath.Join(directory, name+".key"), pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: rawKey}), keyMode); err != nil {
		return err
	}
	return os.WriteFile(filepath.Join(directory, name+".crt"), pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der}), 0644)
}
