package form

// EditorMediaIDs returns unique in-document references, excluding external
// URLs and all response assets. Authorization is checked by the owner service.
func EditorMediaIDs(layout *Layout, theme *Theme) []string {
	var ids []string
	seen := make(map[string]bool)
	add := func(id string) {
		if id != "" && !seen[id] {
			seen[id] = true
			ids = append(ids, id)
		}
	}
	if theme != nil {
		add(theme.HeaderAssetID)
	}
	if layout != nil {
		for _, media := range layout.Images {
			add(media.AssetID)
		}
		for _, section := range layout.Sections {
			for _, item := range section.Items {
				if item.Media != nil {
					add(item.Media.AssetID)
				}
			}
		}
	}
	return ids
}
