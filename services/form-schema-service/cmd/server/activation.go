package main

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net"
	"os"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"google.golang.org/grpc"
	"google.golang.org/grpc/credentials"
	"google.golang.org/grpc/status"
	"google.golang.org/protobuf/proto"
	pb "teman-dinamis/contracts/gen/activation/v1"
	"teman-dinamis/contracts/transport"
	"teman-dinamis/forms/internal/forms"
)

func privateServer(ctx context.Context, pool *pgxpool.Pool) error {
	config, err := transport.TLS(os.Getenv("ACTIVATION_TLS_DIR"), transport.Form, transport.Submission, true)
	if err != nil {
		return err
	}
	listener, err := net.Listen("tcp", ":9082")
	if err != nil {
		return err
	}
	service := grpc.NewServer(grpc.Creds(credentials.NewTLS(config)), grpc.MaxRecvMsgSize(transport.MaxCommandBytes))
	pb.RegisterFormActivationMaterialServer(service, &forms.ActivationMaterialServer{Pool: pool})
	go func() { <-ctx.Done(); service.Stop() }()
	go func() { _ = service.Serve(listener) }()
	return nil
}

func publish(ctx context.Context, pool *pgxpool.Pool, once bool, entity string) error {
	config, err := transport.TLS(os.Getenv("ACTIVATION_TLS_DIR"), transport.Form, transport.Submission, false)
	if err != nil {
		return err
	}
	key, err := os.ReadFile(os.Getenv("FORM_ACTIVATION_KEY_FILE"))
	if err != nil || len(strings.TrimSpace(string(key))) < 32 {
		return errors.New("kunci aktivasi tidak tersedia")
	}
	conn, err := grpc.NewClient("submission-engine-service:9083", grpc.WithTransportCredentials(credentials.NewTLS(config)),
		grpc.WithDefaultCallOptions(grpc.MaxCallRecvMsgSize(1024*1024)))
	if err != nil {
		return err
	}
	defer conn.Close()
	client := pb.NewSubmissionActivationClient(conn)
	if once {
		_, err = forms.PublishOne(ctx, pool, client, []byte(strings.TrimSpace(string(key))), entity)
		return err
	}
	forms.RunPublisher(ctx, pool, client, []byte(strings.TrimSpace(string(key))))
	return nil
}

// probeActivation adalah utilitas CLI untuk verifikasi transport pada fixture.
// Payload/secret tidak dicetak. Server produksi tidak membuka endpoint uji.
func probeActivation(ctx context.Context, pool *pgxpool.Pool, material bool, deadline time.Duration) error {
	var input struct {
		CommandID     string                     `json:"command_id"`
		Mutate        map[string]json.RawMessage `json:"mutate"`
		NoCertificate bool                       `json:"no_certificate,omitempty"`
	}
	if json.NewDecoder(io.LimitReader(os.Stdin, 8192)).Decode(&input) != nil {
		return errors.New("masukan probe tidak valid")
	}
	var raw json.RawMessage
	if err := pool.QueryRow(ctx, "SELECT form_schema.activation_command($1)", input.CommandID).Scan(&raw); err != nil {
		return err
	}
	var record struct {
		Envelope forms.Command `json:"envelope"`
	}
	if json.Unmarshal(raw, &record) != nil || record.Envelope.ID == "" {
		return errors.New("command probe tidak tersedia")
	}
	remote := transport.Submission
	if material {
		remote = transport.Form
	}
	config, err := transport.TLS(os.Getenv("ACTIVATION_TLS_DIR"), transport.Form, remote, false)
	if err != nil {
		return err
	}
	if input.NoCertificate {
		config.Certificates = nil
	}
	port := ":9083"
	if material {
		port = ":9082"
	}
	conn, err := grpc.NewClient(remote+port, grpc.WithTransportCredentials(credentials.NewTLS(config)))
	if err != nil {
		return err
	}
	defer conn.Close()
	// Gunakan encoder produsen agar byte JSON pada envelope protobuf sama
	// dengan publisher aktual. Mutasi fixture dilakukan setelah encoding.
	command := forms.EncodeCommand(record.Envelope)
	data, _ := json.Marshal(command)
	var object map[string]json.RawMessage
	_ = json.Unmarshal(data, &object)
	for name, value := range input.Mutate {
		object[name] = value
	}
	data, _ = json.Marshal(object)
	if json.Unmarshal(data, command) != nil {
		return errors.New("mutasi probe tidak valid")
	}
	call, cancel := context.WithTimeout(ctx, deadline)
	defer cancel()
	code, digest, reason := "OK", "", ""
	if material {
		_, err = pb.NewFormActivationMaterialClient(conn).ResolveCommand(call, command)
	} else {
		var ack *pb.ActivationAck
		ack, err = pb.NewSubmissionActivationClient(conn).ApplyCommand(call, command)
		if err == nil {
			raw, _ := proto.MarshalOptions{Deterministic: true}.Marshal(ack)
			hash := sha256.Sum256(raw)
			digest = hex.EncodeToString(hash[:])
		}
	}
	if err != nil {
		code = status.Code(err).String()
		reason = status.Convert(err).Message()
	}
	return json.NewEncoder(os.Stdout).Encode(map[string]string{"code": code, "ack_digest": digest, "reason": reason})
}
