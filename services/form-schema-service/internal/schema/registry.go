package schema

import (
	_ "embed"
	"encoding/json"
)

// Registry adalah kontrak tipe kanonis yang juga diimpor oleh klien React.
//
//go:embed registry.json
var registryJSON []byte

type Definition struct {
	Type     string          `json:"type"`
	Label    string          `json:"label"`
	Controls []string        `json:"controls"`
	Options  bool            `json:"options"`
	Matrix   bool            `json:"matrix"`
	Defaults json.RawMessage `json:"defaults"`
}

// Definitions mengembalikan salinan registry bawaan tanpa input eksternal.
// Panic menandakan artefak registry rusak; pengujian build harus menolaknya.
func Definitions() []Definition {
	var definitions []Definition
	if err := json.Unmarshal(registryJSON, &definitions); err != nil {
		panic(err)
	}
	return definitions
}
