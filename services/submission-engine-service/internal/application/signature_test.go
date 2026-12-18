package application

import (
	"bytes"
	"image"
	"image/color"
	"image/png"
	"testing"
)

func TestSignatureDecodesAndRejectsBlank(t *testing.T) {
	for _, background := range []color.NRGBA{{}, {R: 255, G: 255, B: 255, A: 255}} {
		drawing := image.NewNRGBA(image.Rect(0, 0, 64, 24))
		for y := 0; y < 24; y++ {
			for x := 0; x < 64; x++ {
				drawing.SetNRGBA(x, y, background)
			}
		}
		var source bytes.Buffer
		if err := png.Encode(&source, drawing); err != nil {
			t.Fatal(err)
		}
		if _, err := sanitizeSignature(source.Bytes()); err == nil {
			t.Fatal("blank signature accepted")
		}
		for x := 4; x < 24; x++ {
			drawing.SetNRGBA(x, 10, color.NRGBA{A: 255})
		}
		source.Reset()
		if err := png.Encode(&source, drawing); err != nil {
			t.Fatal(err)
		}
		original := append([]byte(nil), source.Bytes()...)
		padded := append(original, []byte("private metadata must be removed")...)
		clean, err := sanitizeSignature(padded)
		if err != nil || bytes.Contains(clean, []byte("private metadata")) {
			t.Fatalf("signature normalization: %v", err)
		}
		if _, err := png.Decode(bytes.NewReader(clean)); err != nil {
			t.Fatal(err)
		}
		if _, err := sanitizeSignature(original[:len(original)/2]); err == nil {
			t.Fatal("truncated PNG accepted")
		}
	}
	large := image.NewNRGBA(image.Rect(0, 0, signatureMaxDimension+1, 1))
	var body bytes.Buffer
	_ = png.Encode(&body, large)
	if _, err := sanitizeSignature(body.Bytes()); err == nil {
		t.Fatal("oversized dimension accepted")
	}
}
