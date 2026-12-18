package application

import (
	"archive/zip"
	"bytes"
	"compress/zlib"
	"encoding/csv"
	"encoding/json"
	"encoding/xml"
	"fmt"
	"image/png"
	"strings"
	"time"

	shared "teman-dinamis/contracts/form"
	"teman-dinamis/contracts/quiz"
)

// R6.2: Generator ekspor multi-format (CSV, XLSX, JSON, PDF, ATTENDANCE_PDF) tanpa
// dependensi pihak ketiga. Semua format menggunakan snapshot transaksi yang sama,
// mempertahankan label historis versi, dan menetralkan formula spreadsheet.

type ExportSnapshotRow struct {
	ID            string
	Version       int
	ReceivedAt    time.Time
	Answers       map[string]any
	Grade         *quiz.Result
	Released      bool
	SignaturePNGs map[string][]byte // fieldID -> bytes PNG tanda tangan berizin
}

type ExportSnapshot struct {
	FormID      string
	Title       string
	Mode        string
	Version     int
	SnapshotAt  time.Time
	Unmasked    bool
	SearchQuery string
	Fields      []shared.Field
	Rows        []ExportSnapshotRow
}

func BuildCSVExport(snap ExportSnapshot) ([]byte, error) {
	buf := &bytes.Buffer{}
	buf.WriteString("\ufeff")
	w := csv.NewWriter(buf)
	headers := []string{"ID respons", "Versi", "Diterima (UTC)"}
	for _, f := range snap.Fields {
		headers = append(headers, safeCSV(f.Label+" ["+f.ID[:8]+"]"))
	}
	headers = append(headers, "Status nilai", "Nilai", "Maksimum", "Dilepas")
	if err := w.Write(headers); err != nil {
		return nil, err
	}
	for _, r := range snap.Rows {
		line := []string{r.ID, fmt.Sprint(r.Version), r.ReceivedAt.UTC().Format(time.RFC3339)}
		for _, f := range snap.Fields {
			line = append(line, safeCSV(answerText(f, r.Answers[f.ID])))
		}
		if r.Grade != nil {
			score := ""
			if r.Grade.Score != nil {
				score = fmt.Sprint(*r.Grade.Score)
			}
			line = append(line, r.Grade.Status, score, fmt.Sprint(r.Grade.Maximum), fmt.Sprint(r.Released))
		} else {
			line = append(line, "", "", "", "")
		}
		if err := w.Write(line); err != nil {
			return nil, err
		}
	}
	w.Flush()
	return buf.Bytes(), w.Error()
}

func BuildJSONExport(snap ExportSnapshot) ([]byte, error) {
	type fieldMeta struct {
		ID    string `json:"id"`
		Label string `json:"label"`
		Type  string `json:"type"`
	}
	type jsonRow struct {
		ID         string            `json:"id"`
		Version    int               `json:"version"`
		ReceivedAt string            `json:"received_at"`
		Answers    map[string]string `json:"answers"`
		Grade      *quiz.Result      `json:"grade,omitempty"`
		Released   bool              `json:"released,omitempty"`
	}
	fields := make([]fieldMeta, 0, len(snap.Fields))
	for _, f := range snap.Fields {
		fields = append(fields, fieldMeta{ID: f.ID, Label: f.Label, Type: f.Type})
	}
	items := make([]jsonRow, 0, len(snap.Rows))
	for _, r := range snap.Rows {
		ans := make(map[string]string, len(snap.Fields))
		for _, f := range snap.Fields {
			ans[f.ID] = answerText(f, r.Answers[f.ID])
		}
		items = append(items, jsonRow{
			ID:         r.ID,
			Version:    r.Version,
			ReceivedAt: r.ReceivedAt.UTC().Format(time.RFC3339),
			Answers:    ans,
			Grade:      r.Grade,
			Released:   r.Released,
		})
	}
	payload := map[string]any{
		"schema":       "teman-dinamis.export.v1",
		"form_id":      snap.FormID,
		"title":        snap.Title,
		"mode":         snap.Mode,
		"version":      snap.Version,
		"snapshot_at":  snap.SnapshotAt.UTC().Format(time.RFC3339),
		"pdp_masked":   !snap.Unmasked,
		"search":       snap.SearchQuery,
		"row_count":    len(items),
		"fields":       fields,
		"items":        items,
	}
	return json.MarshalIndent(payload, "", "  ")
}

// BuildXLSXExport menghasilkan berkas Excel (.xlsx / OpenXML) valid menggunakan
// archive/zip bawaan Go. Setiap sel teks dinetralkan dari injeksi formula.
func BuildXLSXExport(snap ExportSnapshot) ([]byte, error) {
	buf := &bytes.Buffer{}
	zw := zip.NewWriter(buf)

	addFile := func(name, content string) error {
		f, err := zw.Create(name)
		if err != nil {
			return err
		}
		_, err = f.Write([]byte(content))
		return err
	}

	if err := addFile("[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`); err != nil {
		return nil, err
	}

	if err := addFile("_rels/.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`); err != nil {
		return nil, err
	}

	if err := addFile("xl/workbook.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets><sheet name="Respons" sheetId="1" r:id="rId1"/></sheets>
</workbook>`); err != nil {
		return nil, err
	}

	if err := addFile("xl/_rels/workbook.xml.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`); err != nil {
		return nil, err
	}

	if err := addFile("xl/styles.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="2"><font><sz val="10"/><name val="Calibri"/></font><font><b/><sz val="10"/><color rgb="FF2D2447"/><name val="Calibri"/></font></fonts>
  <fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFEDE7FA"/></patternFill></fill></fills>
  <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs>
</styleSheet>`); err != nil {
		return nil, err
	}

	var sheet strings.Builder
	sheet.WriteString(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`)
	sheet.WriteString(`<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>`)

	writeRow := func(rowIdx int, cells []string, style int) {
		fmt.Fprintf(&sheet, `<row r="%d">`, rowIdx)
		for colIdx, val := range cells {
			ref := xlsxColName(colIdx) + fmt.Sprint(rowIdx)
			var esc bytes.Buffer
			_ = xml.EscapeText(&esc, []byte(safeCSV(val)))
			if style > 0 {
				fmt.Fprintf(&sheet, `<c r="%s" t="inlineStr" s="%d"><is><t xml:space="preserve">%s</t></is></c>`, ref, style, esc.String())
			} else {
				fmt.Fprintf(&sheet, `<c r="%s" t="inlineStr"><is><t xml:space="preserve">%s</t></is></c>`, ref, esc.String())
			}
		}
		sheet.WriteString(`</row>`)
	}

	headers := []string{"ID respons", "Versi", "Diterima (UTC)"}
	for _, f := range snap.Fields {
		headers = append(headers, f.Label+" ["+f.ID[:8]+"]")
	}
	headers = append(headers, "Status nilai", "Nilai", "Maksimum", "Dilepas")
	writeRow(1, headers, 1)

	for i, r := range snap.Rows {
		line := []string{r.ID, fmt.Sprint(r.Version), r.ReceivedAt.UTC().Format(time.RFC3339)}
		for _, f := range snap.Fields {
			line = append(line, answerText(f, r.Answers[f.ID]))
		}
		if r.Grade != nil {
			score := ""
			if r.Grade.Score != nil {
				score = fmt.Sprint(*r.Grade.Score)
			}
			line = append(line, r.Grade.Status, score, fmt.Sprint(r.Grade.Maximum), fmt.Sprint(r.Released))
		} else {
			line = append(line, "", "", "", "")
		}
		writeRow(i+2, line, 0)
	}

	sheet.WriteString(`</sheetData></worksheet>`)
	if err := addFile("xl/worksheets/sheet1.xml", sheet.String()); err != nil {
		return nil, err
	}
	if err := zw.Close(); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

func xlsxColName(idx int) string {
	name := ""
	for idx >= 0 {
		name = string(rune('A'+(idx%26))) + name
		idx = idx/26 - 1
	}
	return name
}

// --- Native PDF 1.4 Generator dengan dukungan gambar tanda tangan PNG berizin ---

type pdfImageObj struct {
	name       string
	width      int
	height     int
	compressed []byte
}

func decodePNGToPDFRGB(raw []byte, name string) (*pdfImageObj, error) {
	img, err := png.Decode(bytes.NewReader(raw))
	if err != nil {
		return nil, err
	}
	b := img.Bounds()
	w, h := b.Dx(), b.Dy()
	if w <= 0 || h <= 0 || w > 4000 || h > 4000 {
		return nil, fmt.Errorf("invalid png dimensions")
	}
	// Kompositkan ke latar putih agar tanda tangan transparan tampil jelas di PDF.
	rgb := make([]byte, 0, w*h*3)
	for y := b.Min.Y; y < b.Max.Y; y++ {
		for x := b.Min.X; x < b.Max.X; x++ {
			r, g, bl, a := img.At(x, y).RGBA()
			alpha := float64(a) / 65535.0
			inv := 1.0 - alpha
			rr := uint8((float64(r)/65535.0)*alpha*255.0 + inv*255.0)
			gg := uint8((float64(g)/65535.0)*alpha*255.0 + inv*255.0)
			bb := uint8((float64(bl)/65535.0)*alpha*255.0 + inv*255.0)
			rgb = append(rgb, rr, gg, bb)
		}
	}
	var zbuf bytes.Buffer
	zw := zlib.NewWriter(&zbuf)
	if _, err := zw.Write(rgb); err != nil {
		return nil, err
	}
	if err := zw.Close(); err != nil {
		return nil, err
	}
	return &pdfImageObj{name: name, width: w, height: h, compressed: zbuf.Bytes()}, nil
}

func pdfClean(s string, maxLen int) string {
	var b strings.Builder
	count := 0
	for _, r := range s {
		if maxLen > 0 && count >= maxLen {
			b.WriteString("...")
			break
		}
		if r == '\n' || r == '\r' || r == '\t' {
			r = ' '
		}
		if r < 32 || r > 126 {
			if r >= 160 && r <= 255 {
				// Latin-1 aman pada WinAnsiEncoding
			} else {
				r = '?'
			}
		}
		switch r {
		case '(', ')', '\\':
			b.WriteByte('\\')
			b.WriteRune(r)
		default:
			b.WriteByte(byte(r))
		}
		count++
	}
	return b.String()
}

// BuildPDFExport membangun dokumen PDF 1.4 resmi (ringkasan respons atau Rekap
// Daftar Hadir bertanda tangan visual dari aset privat berizin).
func BuildPDFExport(snap ExportSnapshot, attendanceMode bool) ([]byte, error) {
	loc := time.FixedZone("WIB", 7*3600)
	var sigFieldID string
	textFields := make([]shared.Field, 0, 4)
	for _, f := range snap.Fields {
		if f.Type == "signature" && sigFieldID == "" {
			sigFieldID = f.ID
			continue
		}
		if len(textFields) < 3 && f.Type != "file_attachment" && f.Type != "signature" {
			textFields = append(textFields, f)
		}
	}
	includeSig := attendanceMode || sigFieldID != ""

	type pageData struct {
		stream bytes.Buffer
		images []*pdfImageObj
	}
	pages := []*pageData{}
	imgSeq := 0

	startPage := func(pageNum int) *pageData {
		p := &pageData{}
		// Header resmi A4 (595 x 842 pt)
		p.stream.WriteString("0.94 0.92 0.98 rg 36 756 523 56 re f\n")
		p.stream.WriteString("0.31 0.21 0.52 rg 36 756 4 56 re f\n")
		p.stream.WriteString("BT /F2 13 Tf 0.16 0.13 0.24 rg 48 792 Td (")
		if attendanceMode {
			p.stream.WriteString("REKAP DAFTAR HADIR RESMI - ")
		} else {
			p.stream.WriteString("REKAP RESPONS FORMULIR - ")
		}
		p.stream.WriteString(pdfClean(snap.Title, 44))
		p.stream.WriteString(") Tj ET\n")

		meta := fmt.Sprintf("Versi %d | Total: %d respons | Snapshot: %s WIB | Mode PDP: %s | Hal. %d",
			snap.Version, len(snap.Rows), snap.SnapshotAt.In(loc).Format("02-01-2006 15:04"),
			map[bool]string{true: "TERBUKA (TERAUDIT)", false: "TERSAMAR"}[snap.Unmasked], pageNum)
		p.stream.WriteString("BT /F1 8.5 Tf 0.35 0.32 0.45 rg 48 773 Td (" + pdfClean(meta, 110) + ") Tj ET\n")
		p.stream.WriteString("BT /F1 7.5 Tf 0.42 0.39 0.52 rg 48 761 Td (Teman Dinamis v3 - Dokumen dihasilkan dari snapshot otoritatif server) Tj ET\n")

		// Header kolom tabel
		yHead := 734.0
		p.stream.WriteString(fmt.Sprintf("0.91 0.89 0.96 rg 36 %.1f 523 20 re f\n", yHead-6))
		p.stream.WriteString("0.18 0.15 0.28 rg\n")
		p.stream.WriteString(fmt.Sprintf("BT /F2 8.5 Tf 42 %.1f Td (No) Tj ET\n", yHead))
		p.stream.WriteString(fmt.Sprintf("BT /F2 8.5 Tf 66 %.1f Td (Waktu Server WIB) Tj ET\n", yHead))
		if includeSig {
			p.stream.WriteString(fmt.Sprintf("BT /F2 8.5 Tf 168 %.1f Td (Identitas / Ringkasan Jawaban) Tj ET\n", yHead))
			p.stream.WriteString(fmt.Sprintf("BT /F2 8.5 Tf 446 %.1f Td (Tanda Tangan) Tj ET\n", yHead))
		} else {
			p.stream.WriteString(fmt.Sprintf("BT /F2 8.5 Tf 168 %.1f Td (Ringkasan Jawaban & Skor) Tj ET\n", yHead))
		}
		pages = append(pages, p)
		return p
	}

	rowHeight := 44.0
	if !includeSig {
		rowHeight = 28.0
	}
	curPage := startPage(1)
	y := 718.0

	if len(snap.Rows) == 0 {
		curPage.stream.WriteString("BT /F1 10 Tf 0.35 0.32 0.45 rg 48 690 Td (Belum ada respons pada versi ini.) Tj ET\n")
	}

	for idx, r := range snap.Rows {
		if y-rowHeight < 52 {
			curPage = startPage(len(pages) + 1)
			y = 718.0
		}
		// Garis batas baris
		curPage.stream.WriteString(fmt.Sprintf("0.88 0.85 0.93 RG 0.5 w 36 %.1f m 559 %.1f l S\n", y-rowHeight+6, y-rowHeight+6))
		textY := y - 10
		curPage.stream.WriteString(fmt.Sprintf("BT /F1 8.5 Tf 0.16 0.13 0.24 rg 42 %.1f Td (%d) Tj ET\n", textY, idx+1))
		curPage.stream.WriteString(fmt.Sprintf("BT /F1 8 Tf 0.25 0.22 0.35 rg 66 %.1f Td (%s) Tj ET\n", textY, pdfClean(r.ReceivedAt.In(loc).Format("02/01/06 15:04"), 20)))

		parts := []string{}
		for _, tf := range textFields {
			val := strings.TrimSpace(answerText(tf, r.Answers[tf.ID]))
			if val != "" {
				parts = append(parts, tf.Label+": "+val)
			}
		}
		if r.Grade != nil {
			sc := "-"
			if r.Grade.Score != nil {
				sc = fmt.Sprintf("%.2f/%d", *r.Grade.Score, r.Grade.Maximum)
			}
			parts = append(parts, "Skor: "+sc+" ("+r.Grade.Status+")")
		}
		summaryLine := strings.Join(parts, " | ")
		if summaryLine == "" {
			summaryLine = "ID " + r.ID[:8]
		}
		maxChars := 72
		if includeSig {
			maxChars = 48
		}
		curPage.stream.WriteString(fmt.Sprintf("BT /F1 8 Tf 0.16 0.13 0.24 rg 168 %.1f Td (%s) Tj ET\n", textY, pdfClean(summaryLine, maxChars)))
		curPage.stream.WriteString(fmt.Sprintf("BT /F1 7 Tf 0.48 0.45 0.58 rg 168 %.1f Td (ID: %s) Tj ET\n", textY-12, pdfClean(r.ID, 36)))

		if includeSig {
			if pngBytes := r.SignaturePNGs[sigFieldID]; len(pngBytes) > 0 {
				imgSeq++
				imgName := fmt.Sprintf("Im%d", imgSeq)
				if imgObj, err := decodePNGToPDFRGB(pngBytes, imgName); err == nil {
					curPage.images = append(curPage.images, imgObj)
					boxW, boxH := 102.0, 32.0
					scale := boxW / float64(imgObj.width)
					if float64(imgObj.height)*scale > boxH {
						scale = boxH / float64(imgObj.height)
					}
					dw := float64(imgObj.width) * scale
					dh := float64(imgObj.height) * scale
					ix := 446.0
					iy := y - rowHeight + 9
					curPage.stream.WriteString(fmt.Sprintf("q %.2f 0 0 %.2f %.2f %.2f cm /%s Do Q\n", dw, dh, ix, iy, imgName))
				}
			} else {
				curPage.stream.WriteString(fmt.Sprintf("BT /F1 7.5 Tf 0.55 0.50 0.62 rg 446 %.1f Td ((Tanpa tanda tangan)) Tj ET\n", textY-4))
			}
		}
		y -= rowHeight
	}

	// Rakit objek PDF 1.4 lengkap dengan xref akurat
	var out bytes.Buffer
	out.WriteString("%PDF-1.4\n%\xff\xff\xff\xff\n")
	offsets := []int{0}
	writeObj := func(id int, body []byte) {
		offsets = append(offsets, out.Len())
		fmt.Fprintf(&out, "%d 0 obj\n", id)
		out.Write(body)
		out.WriteString("\nendobj\n")
	}

	// 1: Catalog, 2: Pages, 3: Font Helvetica, 4: Font Helvetica-Bold
	pageIDs := make([]int, len(pages))
	nextID := 5
	type compiledPage struct {
		pageID    int
		contentID int
		imgIDs    []int
		data      *pageData
	}
	compiled := make([]compiledPage, 0, len(pages))
	for i, p := range pages {
		cp := compiledPage{pageID: nextID, contentID: nextID + 1, data: p}
		pageIDs[i] = cp.pageID
		nextID += 2
		for range p.images {
			cp.imgIDs = append(cp.imgIDs, nextID)
			nextID++
		}
		compiled = append(compiled, cp)
	}

	writeObj(1, []byte("<< /Type /Catalog /Pages 2 0 R >>"))
	kids := []string{}
	for _, pid := range pageIDs {
		kids = append(kids, fmt.Sprintf("%d 0 R", pid))
	}
	writeObj(2, []byte(fmt.Sprintf("<< /Type /Pages /Kids [%s] /Count %d >>", strings.Join(kids, " "), len(pageIDs))))
	writeObj(3, []byte("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>"))
	writeObj(4, []byte("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>"))

	for _, cp := range compiled {
		xobj := ""
		if len(cp.data.images) > 0 {
			entries := []string{}
			for i, im := range cp.data.images {
				entries = append(entries, fmt.Sprintf("/%s %d 0 R", im.name, cp.imgIDs[i]))
			}
			xobj = " /XObject << " + strings.Join(entries, " ") + " >>"
		}
		pageDict := fmt.Sprintf("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >>%s >> /Contents %d 0 R >>", xobj, cp.contentID)
		writeObj(cp.pageID, []byte(pageDict))

		var zStream bytes.Buffer
		zw := zlib.NewWriter(&zStream)
		_, _ = zw.Write(cp.data.stream.Bytes())
		_ = zw.Close()
		var cObj bytes.Buffer
		fmt.Fprintf(&cObj, "<< /Length %d /Filter /FlateDecode >>\nstream\n", zStream.Len())
		cObj.Write(zStream.Bytes())
		cObj.WriteString("\nendstream")
		writeObj(cp.contentID, cObj.Bytes())

		for i, im := range cp.data.images {
			var iObj bytes.Buffer
			fmt.Fprintf(&iObj, "<< /Type /XObject /Subtype /Image /Width %d /Height %d /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length %d >>\nstream\n",
				im.width, im.height, len(im.compressed))
			iObj.Write(im.compressed)
			iObj.WriteString("\nendstream")
			writeObj(cp.imgIDs[i], iObj.Bytes())
		}
	}

	xrefOffset := out.Len()
	fmt.Fprintf(&out, "xref\n0 %d\n0000000000 65535 f \n", len(offsets))
	for i := 1; i < len(offsets); i++ {
		fmt.Fprintf(&out, "%010d 00000 n \n", offsets[i])
	}
	fmt.Fprintf(&out, "trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n", len(offsets), xrefOffset)
	return out.Bytes(), nil
}
