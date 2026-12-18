package assetmedia

import (
	"bufio"
	"context"
	"encoding/binary"
	"errors"
	"net"
	"strings"
	"time"
)

// Scan accepts only an explicit clean ClamAV INSTREAM result.
func Scan(ctx context.Context, address string, body []byte) (bool, error) {
	ctx, cancel := context.WithTimeout(ctx, 18*time.Second)
	defer cancel()
	conn, err := (&net.Dialer{Timeout: 2 * time.Second}).DialContext(ctx, "tcp", address)
	if err != nil {
		return false, err
	}
	defer conn.Close()
	extra := context.AfterFunc(ctx, func() { _ = conn.Close() })
	defer extra()
	deadline, _ := ctx.Deadline()
	_ = conn.SetDeadline(deadline)
	if _, err = conn.Write([]byte("zINSTREAM\x00")); err != nil {
		return false, err
	}
	for len(body) > 0 {
		size := min(len(body), 64*1024)
		if err = binary.Write(conn, binary.BigEndian, uint32(size)); err != nil {
			return false, err
		}
		if _, err = conn.Write(body[:size]); err != nil {
			return false, err
		}
		body = body[size:]
	}
	if err = binary.Write(conn, binary.BigEndian, uint32(0)); err != nil {
		return false, err
	}
	result, err := bufio.NewReaderSize(conn, 1024).ReadSlice(0)
	if err != nil {
		return false, err
	}
	message := strings.TrimRight(string(result), "\x00\n\r")
	if message == "stream: OK" {
		return false, nil
	}
	if strings.HasSuffix(message, " FOUND") {
		return true, nil
	}
	return false, errors.New("scanner did not confirm clean stream")
}
