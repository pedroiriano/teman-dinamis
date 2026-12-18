package forms

import (
	"bytes"
	"image"
	"image/png"
	"testing"
)

func TestEditorMediaNormalizesAndLimitsImages(t *testing.T) {
	var source bytes.Buffer
	if err := png.Encode(&source, image.NewNRGBA(image.Rect(0, 0, 40, 30))); err != nil {
		t.Fatal(err)
	}
	mime, clean, err := sanitizeEditorImage(append(source.Bytes(), []byte("metadata")...))
	if err != nil || mime != "image/png" || bytes.Contains(clean, []byte("metadata")) {
		t.Fatalf("image normalization: mime=%s err=%v", mime, err)
	}
	for _, body := range [][]byte{[]byte("<svg onload='alert(1)'/>"), source.Bytes()[:30]} {
		if _, _, err := sanitizeEditorImage(body); err == nil {
			t.Fatal("invalid image accepted")
		}
	}
	source.Reset()
	_ = png.Encode(&source, image.NewNRGBA(image.Rect(0, 0, 2401, 1)))
	if _, _, err := sanitizeEditorImage(source.Bytes()); err == nil {
		t.Fatal("oversized dimension accepted")
	}
}
