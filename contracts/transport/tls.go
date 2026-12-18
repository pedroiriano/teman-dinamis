package transport

import (
	"crypto/hmac"
	"crypto/sha256"
	"crypto/tls"
	"crypto/x509"
	"encoding/hex"
	"errors"
	"os"
	"path/filepath"
	"strconv"
	"strings"

	pb "teman-dinamis/contracts/gen/activation/v1"
)

const Form = "form-schema-service"
const Submission = "submission-engine-service"
const Notification = "notification-audit-service"

// Matriks mengulang enum kolom untuk setiap baris pada skema hasil kompilasi.
// Batas wire memberi ruang bagi draf 256 KiB yang mengembang saat dikompilasi.
const MaxCommandBytes = 16 * 1024 * 1024

// TLS memverifikasi rantai sertifikat dan identitas URI peer selain nama DNS.
// Sertifikat yang sah dari CA sama tetap ditolak bila identitasnya berbeda.
func TLS(directory, identity, remote string, server bool) (*tls.Config, error) {
	pair, err := tls.LoadX509KeyPair(filepath.Join(directory, identity+".crt"), filepath.Join(directory, identity+".key"))
	if err != nil {
		return nil, errors.New("sertifikat layanan tidak tersedia")
	}
	raw, err := os.ReadFile(filepath.Join(directory, "ca.crt"))
	roots := x509.NewCertPool()
	if err != nil || !roots.AppendCertsFromPEM(raw) {
		return nil, errors.New("CA layanan tidak tersedia")
	}
	config := &tls.Config{MinVersion: tls.VersionTLS13, Certificates: []tls.Certificate{pair}, RootCAs: roots,
		ServerName: remote, VerifyConnection: func(state tls.ConnectionState) error {
			if len(state.VerifiedChains) == 0 || len(state.PeerCertificates) == 0 {
				return errors.New("identitas peer tidak terverifikasi")
			}
			uris := state.PeerCertificates[0].URIs
			if len(uris) != 1 || uris[0].String() != "spiffe://teman-dinamis/services/"+remote {
				return errors.New("identitas layanan ditolak")
			}
			return nil
		}}
	if server {
		config.ClientCAs = roots
		config.ClientAuth = tls.RequireAndVerifyClientCert
		config.ServerName = ""
	}
	return config, nil
}

// SignAck mengikuti kontrak HMAC F2.3 agar validator produsen tetap kompatibel.
func SignAck(ack *pb.ActivationAck, key []byte) string {
	message := strings.Join([]string{ack.Protocol, ack.CommandId, ack.FormId, ack.EntityId, ack.UnitId,
		strconv.FormatInt(ack.Sequence, 10), strconv.Itoa(int(ack.Version)), ack.VersionHash, ack.Status, ack.Result}, "\n")
	mac := hmac.New(sha256.New, key)
	mac.Write([]byte(message))
	return hex.EncodeToString(mac.Sum(nil))
}
