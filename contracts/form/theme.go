package form

import (
	"regexp"
	"slices"
)

type Theme struct {
	Palette       string `json:"palette"`
	Font          string `json:"font"`
	Header        string `json:"header"`
	Accent        string `json:"accent,omitempty"`
	Background    string `json:"background,omitempty"`
	HeaderArt     string `json:"header_art,omitempty"`
	HeaderImage   string `json:"header_image,omitempty"`
	HeaderAssetID string `json:"header_asset_id,omitempty"`
}

var themeColor = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)

// Valid mempertahankan tema lama. Warna dibatasi hex dan gambar memakai
// allowlist media kanonis; tidak menerima CSS, SVG pengguna atau data URL.
func (theme *Theme) Valid() bool {
	return theme == nil || (slices.Contains([]string{"LAVENDER", "MINT", "PEACH"}, theme.Palette) &&
		slices.Contains([]string{"SANS", "SERIF", "ROUNDED", "MONO"}, theme.Font) && slices.Contains([]string{"PLAIN", "BANNER"}, theme.Header) &&
		(theme.Accent == "" || themeColor.MatchString(theme.Accent)) && (theme.Background == "" || themeColor.MatchString(theme.Background)) &&
		slices.Contains([]string{"", "BOTANICAL", "CITY", "WAVES"}, theme.HeaderArt) &&
		(theme.HeaderImage == "" && theme.HeaderAssetID == "" || theme.HeaderArt == "" && (Media{URL: theme.HeaderImage, AssetID: theme.HeaderAssetID, Alt: "Header formulir"}).valid(false)))
}
