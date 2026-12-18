package application

import (
	"bufio"
	"context"
	"encoding/binary"
	"io"
	"net"
	"testing"

	"teman-dinamis/contracts/assetmedia"
)

func TestScannerRequiresExplicitCleanResult(t *testing.T) {
	for _, test := range []struct {
		name, response string
		infected, fail bool
	}{
		{"bersih", "stream: OK\x00", false, false},
		{"terdeteksi", "stream: Test-Signature FOUND\x00", true, false},
		{"gagal", "INSTREAM size limit exceeded. ERROR\x00", false, true},
		{"terputus", "stream: OK", false, true},
	} {
		t.Run(test.name, func(t *testing.T) {
			listener, err := net.Listen("tcp", "127.0.0.1:0")
			if err != nil {
				t.Fatal(err)
			}
			defer listener.Close()
			go func() {
				conn, err := listener.Accept()
				if err != nil {
					return
				}
				defer conn.Close()
				reader := bufio.NewReader(conn)
				command, err := reader.ReadString(0)
				if err != nil || command != "zINSTREAM\x00" {
					return
				}
				var size uint32
				if binary.Read(reader, binary.BigEndian, &size) != nil || size != 3 {
					return
				}
				if _, err = io.CopyN(io.Discard, reader, int64(size)); err != nil {
					return
				}
				if binary.Read(reader, binary.BigEndian, &size) != nil || size != 0 {
					return
				}
				_, _ = io.WriteString(conn, test.response)
			}()
			infected, err := assetmedia.Scan(context.Background(), listener.Addr().String(), []byte("td!"))
			if infected != test.infected || (err != nil) != test.fail {
				t.Fatalf("infected=%v error=%v", infected, err)
			}
		})
	}
}
