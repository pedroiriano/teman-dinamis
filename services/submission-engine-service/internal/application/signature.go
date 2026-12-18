package application

import (
	"bytes"
	"context"
	"errors"
	"image/png"

	"github.com/jackc/pgx/v5"
)

const signatureLimit = 1 << 20
const signatureMaxDimension = 2048

func sanitizeSignature(body []byte) ([]byte, error) {
	config, err := png.DecodeConfig(bytes.NewReader(body))
	if err != nil || config.Width < 1 || config.Height < 1 || config.Width > signatureMaxDimension || config.Height > signatureMaxDimension {
		return nil, errors.New("Gunakan PNG hingga 2.048 × 2.048 piksel.")
	}
	drawing, err := png.Decode(bytes.NewReader(body))
	if err != nil {
		return nil, errors.New("Isi PNG tanda tangan rusak.")
	}
	visiblePixels := 0
	for y := 0; y < config.Height && visiblePixels < 8; y++ {
		for x := 0; x < config.Width && visiblePixels < 8; x++ {
			r, g, b, a := drawing.At(x, y).RGBA()
			if a > 16*257 && min(r, g, b)*255 < a*245 {
				visiblePixels++
			}
		}
	}
	if visiblePixels < 8 {
		return nil, errors.New("PNG belum berisi tanda tangan yang terlihat.")
	}
	// Encode ulang hanya piksel yang didekode. Metadata dan byte tambahan
	// dari berkas sumber tidak ikut disimpan dalam aset privat.
	var clean bytes.Buffer
	if err := png.Encode(&clean, drawing); err != nil || clean.Len() > signatureLimit {
		return nil, errors.New("PNG tanda tangan melampaui batas 1 MiB setelah diproses.")
	}
	return clean.Bytes(), nil
}

func bindSignature(ctx context.Context, tx pgx.Tx, ticket intakeTicket, fieldID string, value any, responseID string) error {
	invalid := intakeError{Status: 422, Code: "INVALID_SIGNATURE", Message: "Tanda tangan perlu diunggah kembali pada sesi ini.",
		Fields: map[string]string{fieldID: "Tanda tangan tidak tersedia pada sesi ini."}}
	answer, ok := value.(map[string]any)
	assetID, _ := answer["asset_id"].(string)
	if !ok || !intakeID.MatchString(assetID) {
		return invalid
	}
	// RLS mengikat entitas dan unit. Kunci formulir dan transaksi submit
	// mengikat sisanya, termasuk penggunaan sekali dan rollback bersama respons.
	result, err := tx.Exec(ctx, `UPDATE submission.attachment_assets SET response_id=$6
		WHERE id=$1 AND form_id=$2 AND version=$3 AND ticket_id=$4 AND field_id=$5
		  AND mime='image/png' AND response_id IS NULL AND expires_at>now()`,
		assetID, ticket.Form, ticket.Version, ticket.ID, fieldID, responseID)
	if err == nil && result.RowsAffected() != 1 {
		return invalid
	}
	return err
}
