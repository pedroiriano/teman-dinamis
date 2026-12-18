package application

import (
	"context"
	"encoding/json"
	"math"
	"sort"
	"time"

	"github.com/jackc/pgx/v5"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
	shared "teman-dinamis/contracts/form"
	"teman-dinamis/contracts/quiz"
)

// R6.1: Statistik nilai kuis (B44), tren respons harian, dan analisis butir (U10).
// Dihitung langsung dari snapshot transaksi RepeatableRead versi terpilih agar
// sampel, definisi indikator, dan angka selalu dapat direkonsiliasi.

type DailyTrendPoint struct {
	Day   string `json:"day"`
	Count int64  `json:"count"`
}

type ScoreBucket struct {
	Range string `json:"range"`
	Count int    `json:"count"`
}

type QuizStatsSummary struct {
	SampleSize          int           `json:"sample_size"`
	HasSufficientSample bool          `json:"has_sufficient_sample"`
	MaximumPoints       float64       `json:"maximum_points"`
	Mean                *float64      `json:"mean"`
	Median              *float64      `json:"median"`
	Min                 *float64      `json:"min"`
	Max                 *float64      `json:"max"`
	StdDev              *float64      `json:"std_dev"`
	PassThreshold       *float64      `json:"pass_threshold,omitempty"`
	PassedCount         int           `json:"passed_count"`
	FailedCount         int           `json:"failed_count"`
	PassRate            *float64      `json:"pass_rate"`
	ScoreDistribution   []ScoreBucket `json:"score_distribution"`
}

type ItemAnalysisRow struct {
	FieldID             string   `json:"field_id"`
	Label               string   `json:"label"`
	Type                string   `json:"type"`
	Strategy            string   `json:"strategy"`
	MaxPoints           float64  `json:"max_points"`
	SampleSize          int      `json:"sample_size"`
	CorrectCount        int      `json:"correct_count"`
	PartialCount        int      `json:"partial_count"`
	IncorrectCount      int      `json:"incorrect_count"`
	PendingCount        int      `json:"pending_count"`
	MeanPoints          *float64 `json:"mean_points"`
	DifficultyIndex     *float64 `json:"difficulty_index"`
	DifficultyBand      string   `json:"difficulty_band"`
	DiscriminationIndex *float64 `json:"discrimination_index"`
	DiscriminationBand  string   `json:"discrimination_band"`
}

type FormAnalyticsResponse struct {
	FormID              string            `json:"form_id"`
	Version             int               `json:"version"`
	Title               string            `json:"title"`
	Mode                string            `json:"mode"`
	UpdatedAt           time.Time         `json:"updated_at"`
	TotalResponses      int64             `json:"total_responses"`
	GradedCount         int64             `json:"graded_count"`
	PendingManualCount  int64             `json:"pending_manual_count"`
	ReleasedCount       int64             `json:"released_count"`
	DailyTrend          []DailyTrendPoint `json:"daily_trend"`
	QuizStats           *QuizStatsSummary `json:"quiz_stats,omitempty"`
	ItemAnalysis        []ItemAnalysisRow `json:"item_analysis"`
	IndicatorDefinition string            `json:"indicator_definition"`
}

type gradedSample struct {
	totalScore float64
	maximum    float64
	percentage float64
	passed     *bool
	marks      map[string]quiz.Mark
}

func round2(v float64) float64 {
	return math.Round(v*100) / 100
}

func round3(v float64) float64 {
	return math.Round(v*1000) / 1000
}

// ComputeQuizAnalytics menghitung statistik kuis dan analisis butir (U10) secara murni
// dari daftar sampel hasil penilaian dan konfigurasi kuis versi yang tepat.
// Sampel kosong/PENDING_MANUAL tidak pernah dipalsukan menjadi angka nol.
func ComputeQuizAnalytics(cfg quiz.QuizConfig, fields []shared.Field, samples []gradedSample, pendingCount int) (*QuizStatsSummary, []ItemAnalysisRow) {
	fieldMap := map[string]shared.Field{}
	for _, f := range fields {
		fieldMap[f.ID] = f
	}
	var maxPts float64
	for _, q := range cfg.Questions {
		maxPts += float64(q.Points)
	}
	buckets := []ScoreBucket{
		{Range: "0-20%", Count: 0},
		{Range: "21-40%", Count: 0},
		{Range: "41-60%", Count: 0},
		{Range: "61-80%", Count: 0},
		{Range: "81-100%", Count: 0},
	}
	stats := &QuizStatsSummary{
		SampleSize:          len(samples),
		HasSufficientSample: len(samples) > 0,
		MaximumPoints:       round2(maxPts),
		ScoreDistribution:   buckets,
	}
	if cfg.Exam != nil && cfg.Exam.PassThreshold != nil {
		pt := round2(*cfg.Exam.PassThreshold)
		stats.PassThreshold = &pt
	}

	if len(samples) > 0 {
		scores := make([]float64, 0, len(samples))
		var sum float64
		for _, s := range samples {
			scores = append(scores, s.totalScore)
			sum += s.totalScore
			pct := s.percentage
			if pct <= 20 {
				stats.ScoreDistribution[0].Count++
			} else if pct <= 40 {
				stats.ScoreDistribution[1].Count++
			} else if pct <= 60 {
				stats.ScoreDistribution[2].Count++
			} else if pct <= 80 {
				stats.ScoreDistribution[3].Count++
			} else {
				stats.ScoreDistribution[4].Count++
			}
			if stats.PassThreshold != nil {
				if s.passed != nil && *s.passed || (s.passed == nil && pct >= *stats.PassThreshold) {
					stats.PassedCount++
				} else {
					stats.FailedCount++
				}
			}
		}
		sort.Float64s(scores)
		mean := sum / float64(len(scores))
		var median float64
		mid := len(scores) / 2
		if len(scores)%2 == 1 {
			median = scores[mid]
		} else {
			median = (scores[mid-1] + scores[mid]) / 2
		}
		var sqDiff float64
		for _, sc := range scores {
			d := sc - mean
			sqDiff += d * d
		}
		stdDev := math.Sqrt(sqDiff / float64(len(scores)))
		meanR := round2(mean)
		medR := round2(median)
		minR := round2(scores[0])
		maxR := round2(scores[len(scores)-1])
		sdR := round2(stdDev)
		stats.Mean = &meanR
		stats.Median = &medR
		stats.Min = &minR
		stats.Max = &maxR
		stats.StdDev = &sdR
		if stats.PassThreshold != nil {
			pr := round2((float64(stats.PassedCount) / float64(len(samples))) * 100)
			stats.PassRate = &pr
		}
	}

	// Urutkan sampel menurut persentase skor total menurun untuk indeks daya pembeda (D = P_atas - P_bawah, kelompok 27%).
	ranked := append([]gradedSample(nil), samples...)
	sort.SliceStable(ranked, func(i, j int) bool {
		if ranked[i].percentage == ranked[j].percentage {
			return ranked[i].totalScore > ranked[j].totalScore
		}
		return ranked[i].percentage > ranked[j].percentage
	})
	groupN := int(math.Round(float64(len(ranked)) * 0.27))
	if len(ranked) >= 4 && groupN < 1 {
		groupN = 1
	}

	rows := make([]ItemAnalysisRow, 0, len(cfg.Questions))
	for _, q := range cfg.Questions {
		f := fieldMap[q.FieldID]
		qMax := float64(q.Points)
		row := ItemAnalysisRow{
			FieldID:            q.FieldID,
			Label:              f.Label,
			Type:               f.Type,
			Strategy:           q.Strategy,
			MaxPoints:          round2(qMax),
			DifficultyBand:     "BELUM_CUKUP_SAMPEL",
			DiscriminationBand: "BELUM_CUKUP_SAMPEL",
		}
		if row.Label == "" {
			row.Label = q.FieldID
		}
		var sumPts float64
		for _, s := range samples {
			mark, ok := s.marks[q.FieldID]
			if !ok || mark.Skipped {
				continue
			}
			if mark.Points == nil {
				row.PendingCount++
				continue
			}
			row.SampleSize++
			pts := *mark.Points
			sumPts += pts
			if qMax > 0 && pts >= qMax-1e-6 {
				row.CorrectCount++
			} else if pts > 1e-6 {
				row.PartialCount++
			} else {
				row.IncorrectCount++
			}
		}
		if row.SampleSize == 0 && pendingCount > 0 {
			row.PendingCount = pendingCount
		}
		if row.SampleSize > 0 {
			mp := round2(sumPts / float64(row.SampleSize))
			row.MeanPoints = &mp
			if qMax > 0 {
				pVal := round3(sumPts / (float64(row.SampleSize) * qMax))
				row.DifficultyIndex = &pVal
				switch {
				case pVal >= 0.70:
					row.DifficultyBand = "MUDAH"
				case pVal >= 0.30:
					row.DifficultyBand = "SEDANG"
				default:
					row.DifficultyBand = "SUKAR"
				}
			}
		}
		// Indeks daya pembeda memerlukan minimal 4 sampel selesai agar tidak menyesatkan.
		if len(ranked) >= 4 && groupN >= 1 && qMax > 0 {
			var upperSum, lowerSum float64
			var upperN, lowerN int
			for i := 0; i < groupN; i++ {
				if mk, ok := ranked[i].marks[q.FieldID]; ok && mk.Points != nil {
					upperSum += *mk.Points / qMax
					upperN++
				}
			}
			for i := len(ranked) - groupN; i < len(ranked); i++ {
				if mk, ok := ranked[i].marks[q.FieldID]; ok && mk.Points != nil {
					lowerSum += *mk.Points / qMax
					lowerN++
				}
			}
			if upperN > 0 && lowerN > 0 {
				dVal := round3((upperSum / float64(upperN)) - (lowerSum / float64(lowerN)))
				row.DiscriminationIndex = &dVal
				switch {
				case dVal >= 0.40:
					row.DiscriminationBand = "SANGAT_BAIK"
				case dVal >= 0.30:
					row.DiscriminationBand = "BAIK"
				case dVal >= 0.20:
					row.DiscriminationBand = "CUKUP"
				default:
					row.DiscriminationBand = "PERLU_REVISI"
				}
			}
		}
		rows = append(rows, row)
	}
	return stats, rows
}

func quizAnalytics(ctx context.Context, tx pgx.Tx, formID string, input responseQuery) (FormAnalyticsResponse, error) {
	version := input.Version
	if version == 0 {
		err := tx.QueryRow(ctx, `SELECT coalesce(max(version), 0) FROM submission.form_versions WHERE form_id=$1`, formID).Scan(&version)
		if err != nil {
			return FormAnalyticsResponse{}, err
		}
		if version == 0 {
			return FormAnalyticsResponse{
				FormID:              formID,
				UpdatedAt:           time.Now().UTC(),
				DailyTrend:          []DailyTrendPoint{},
				ItemAnalysis:        []ItemAnalysisRow{},
				IndicatorDefinition: "Indeks Kesukaran p = rata-rata poin / poin maksimum (0..1); Daya Pembeda D = P_atas27% - P_bawah27% (min. 4 sampel).",
			}, nil
		}
	}
	var projRaw, gradingRaw []byte
	err := tx.QueryRow(ctx, `SELECT projection, grading FROM submission.form_versions WHERE form_id=$1 AND version=$2`, formID, version).Scan(&projRaw, &gradingRaw)
	if err != nil {
		return FormAnalyticsResponse{}, status.Error(codes.NotFound, "Versi formulir tidak tersedia.")
	}
	var proj publicSnapshot
	if json.Unmarshal(projRaw, &proj) != nil {
		return FormAnalyticsResponse{}, status.Error(codes.Internal, "Proyeksi versi tidak dapat dibaca.")
	}
	mode := proj.Mode
	if mode == "" {
		mode = "FORM"
	}

	out := FormAnalyticsResponse{
		FormID:              formID,
		Version:             version,
		Title:               proj.Title,
		Mode:                mode,
		UpdatedAt:           time.Now().UTC(),
		DailyTrend:          []DailyTrendPoint{},
		ItemAnalysis:        []ItemAnalysisRow{},
		IndicatorDefinition: "Indeks Kesukaran p = rata-rata poin / poin maksimum (MUDAH >=0.70, SEDANG 0.30–0.69, SUKAR <0.30); Daya Pembeda D = P_atas27% - P_bawah27% (dihitung jika sampel >=4).",
	}

	// Tren respons harian (30 hari terakhir pada versi ini, waktu UTC).
	tRows, err := tx.Query(ctx, `SELECT to_char(received_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, count(*)
		FROM submission.responses
		WHERE form_id=$1 AND version=$2
		GROUP BY day ORDER BY day DESC LIMIT 30`, formID, version)
	if err != nil {
		return FormAnalyticsResponse{}, err
	}
	for tRows.Next() {
		var pt DailyTrendPoint
		if err := tRows.Scan(&pt.Day, &pt.Count); err != nil {
			tRows.Close()
			return FormAnalyticsResponse{}, err
		}
		out.DailyTrend = append(out.DailyTrend, pt)
	}
	tRows.Close()
	if err := tRows.Err(); err != nil {
		return FormAnalyticsResponse{}, err
	}
	// Balik agar kronologis (lama -> baru) untuk grafik tren.
	for i, j := 0, len(out.DailyTrend)-1; i < j; i, j = i+1, j-1 {
		out.DailyTrend[i], out.DailyTrend[j] = out.DailyTrend[j], out.DailyTrend[i]
	}

	// Hitung ringkasan total & kumpulkan sampel penilaian versi ini.
	rows, err := tx.Query(ctx, `SELECT r.id, g.result, g.released
		FROM submission.responses r
		LEFT JOIN submission.response_grades g ON g.response_id=r.id
		WHERE r.form_id=$1 AND r.version=$2
		ORDER BY r.received_at, r.id`, formID, version)
	if err != nil {
		return FormAnalyticsResponse{}, err
	}
	var samples []gradedSample
	for rows.Next() {
		var rid string
		var res *quiz.Result
		var released *bool
		if err := rows.Scan(&rid, &res, &released); err != nil {
			rows.Close()
			return FormAnalyticsResponse{}, err
		}
		out.TotalResponses++
		if released != nil && *released {
			out.ReleasedCount++
		}
		if res == nil {
			continue
		}
		if res.Status == "PENDING_MANUAL" || res.Score == nil {
			out.PendingManualCount++
			continue
		}
		out.GradedCount++
		pct := 0.0
		if res.Percentage != nil {
			pct = *res.Percentage
		} else if res.Maximum > 0 {
			pct = (*res.Score / float64(res.Maximum)) * 100
		}
		markMap := map[string]quiz.Mark{}
		for _, mk := range res.Marks {
			markMap[mk.FieldID] = mk
		}
		samples = append(samples, gradedSample{
			totalScore: *res.Score,
			maximum:    float64(res.Maximum),
			percentage: pct,
			passed:     res.Passed,
			marks:      markMap,
		})
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return FormAnalyticsResponse{}, err
	}

	if mode == "QUIZ" && len(gradingRaw) > 0 {
		var cfg quiz.QuizConfig
		if json.Unmarshal(gradingRaw, &cfg) == nil {
			out.QuizStats, out.ItemAnalysis = ComputeQuizAnalytics(cfg, proj.Fields, samples, int(out.PendingManualCount))
		}
	}
	return out, nil
}
