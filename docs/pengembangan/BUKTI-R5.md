# Bukti verifikasi lokal Fase R5 (R5.1–R5.2)

**Tanggal verifikasi:** 19 November 2026  
**Cakupan:** Penilaian Kuis & Ujian Unggulan — R5.1 (auto-grade, penilaian manual/parsial lintas peserta per soal, pelepasan segera/tertunda, isolasi Grader, dan regrade massal berversi beralasan + riwayat nilai) serta R5.2 (Bank Soal berizin bertag/kesulitan, paket acak beku per attempt, timer & ledger attempt berbasis jam server, batas percobaan, ambang lulus, dan kebijakan retry).  
**Batasan UI (*UI Shell Freeze*):** Seluruh perubahan UI bersifat aditif di dalam panel kuis, tab penilaian respons, dan banner ujian mode `QUIZ`; tidak mengubah Navbar, Footer, Beranda, Koleksi, Scope Bar, Data Tables, maupun tampilan formulir non-kuis.

## 1. Ringkasan perubahan utama

### Kontrak & penilaian (`contracts/quiz`)
- [model.go](../../contracts/quiz/model.go): Menambahkan `ExamSettings`, `PublicExamSettings`, `QuizConfig.Exam`, serta metadata `Tags` dan `Difficulty` (`EASY`/`MEDIUM`/`HARD`) pada `QuizQuestion`.
- [scoring.go](../../contracts/quiz/scoring.go): Menambahkan `EvaluateAttempt(...)` (menghitung hanya subset soal dalam paket attempt), `Result.Percentage`, `Result.Passed`, `Result.ApplyThreshold(exam)`, dan proyeksi `percentage`/`passed`/`pass_threshold` pada hasil peserta.
- [scoring_test.go](../../contracts/quiz/scoring_test.go): Menambahkan `TestR52AttemptSubsetAndPassThreshold`.

### Layanan `form-schema-service`
- [016_question_bank.sql](../../services/form-schema-service/migrations/016_question_bank.sql) & [migrate.sh](../../services/form-schema-service/migrations/migrate.sh): Migrasi aditif tabel `form_schema.question_bank` dengan `FORCE ROW LEVEL SECURITY` (visibilitas `PRIVATE` / `UNIT`, isolasi entitas/unit/pemilik), diterapkan ke Postgres lokal (`schema_version = 16`).
- [quiz.go](../../services/form-schema-service/internal/forms/quiz.go): Validasi `ExamSettings` (`timer_seconds` 0 atau 30–28800 detik, `max_attempts` 0–20, `retry_policy`, `pass_threshold` 0–100, `draw_count`) dan `tags`/`difficulty` soal.
- [publication_model.go](../../services/form-schema-service/internal/forms/publication_model.go) & [publication_store.go](../../services/form-schema-service/internal/forms/publication_store.go): Meneruskan `Exam *sharedquiz.PublicExamSettings` non-rahasia ke proyeksi peserta saat publikasi (nol kunci jawaban/rubrik).
- [question_bank.go](../../services/form-schema-service/internal/forms/question_bank.go): Endpoint `GET/POST /entities/{entity}/question-bank`, `DELETE /entities/{entity}/question-bank/{item}`, dan `POST /entities/{entity}/drafts/{draft}/import-bank` dengan `cloneFieldWithFreshIDs` (UUID soal & opsi baru + pemetaan ulang kunci jawaban).
- [response_http.go](../../services/form-schema-service/internal/forms/response_http.go) & [http.go](../../services/form-schema-service/internal/forms/http.go): Rute `question-answers`, `grade-question` (Owner & Grader), `regrade-version` (khusus Owner), Bank Soal, dan kesiapan migrasi v16.
- [quiz_test.go](../../services/form-schema-service/internal/forms/quiz_test.go): Menambahkan `TestR52ExamValidationAndQuestionBankCloning`.

### Layanan `submission-engine-service`
- [016_quiz_attempts_and_regrade.sql](../../services/submission-engine-service/migrations/016_quiz_attempts_and_regrade.sql) & [migrate.sh](../../services/submission-engine-service/migrations/migrate.sh): Migrasi aditif tabel `submission.grade_history` dan `submission.quiz_attempts` dengan `FORCE ROW LEVEL SECURITY`, diterapkan ke Postgres lokal (`schema_version = 16`).
- [activation.go](../../services/submission-engine-service/internal/domain/activation.go) & [application/activation.go](../../services/submission-engine-service/internal/application/activation.go): Dukungan field `exam` pada proyeksi publik dan `grading` privat dalam gerbang aktivasi gRPC.
- [r5_quiz.go](../../services/submission-engine-service/internal/application/r5_quiz.go):
  - `POST /forms/{form}/attempt`: Membuat paket acak beku (`question_order`, `option_orders`) dengan `crypto/rand`, memulihkan attempt `ACTIVE` identik saat refresh/reconnect (`resumed: true`) tanpa menambah waktu/percobaan atau mengganti urutan soal, menegakkan batas percobaan (`403 ATTEMPT_LIMIT_REACHED`), dan menandai attempt kadaluarsa berdasarkan jam server (`EXPIRED`).
  - `QUESTION_ANSWERS` & `GRADE_QUESTION`: Penilaian manual/parsial lintas peserta per soal (dengan isolasi Grader & audit per koreksi).
  - `REGRADE_VERSION`: Regrade massal berversi khusus Owner dengan alasan wajib, idempoten lewat `request_id`, mempertahankan skor manual yang sudah ada, dan menyimpan riwayat nilai lama di `submission.grade_history`.
- [intake.go](../../services/submission-engine-service/internal/application/intake.go) & [responses.go](../../services/submission-engine-service/internal/application/responses.go): Penegakan `403 ATTEMPT_REQUIRED` & `409 ATTEMPT_EXPIRED` pada jam server, pembaruan status `SUBMITTED` atomik, perhitungan `ApplyThreshold`, dan integrasi aksi manajemen R5.1.
- [r5_quiz_test.go](../../services/submission-engine-service/internal/application/r5_quiz_test.go): Menambahkan `TestR52BuildFrozenExamPackageAndSubsetValidation`.

### Antarmuka (`web-client`)
- [QuestionGradingPanel.jsx](../../web-client/src/components/QuestionGradingPanel.jsx): Panel penilaian lintas peserta per soal (R5.1) untuk Owner dan Grader.
- [QuizPanel.jsx](../../web-client/src/components/QuizPanel.jsx): Seksi *Pengaturan Ujian & Paket Acak (R5.2)*, metadata kesulitan/tag per soal, aksi simpan ke Bank Soal, dan panel pilih/impor Bank Soal.
- [ResponsesPanel.jsx](../../web-client/src/components/ResponsesPanel.jsx): Tab aditif `Per soal` / `Nilai per soal` pada tab Respons & Panel Penilai.
- [ParticipantResult.jsx](../../web-client/src/components/ParticipantResult.jsx): Menampilkan persentase skor dan lencana `LULUS` / `BELUM LULUS` saat ambang lulus aktif.
- [RespondentPage.jsx](../../web-client/src/components/RespondentPage.jsx): Aktivasi attempt otomatis (`/attempt`), bar hitung mundur ujian berbasis jam server (`.r5-exam-bar`), serta urutan soal/opsi sesuai paket beku hanya untuk mode `QUIZ` berujian.
- [ux-polish.css](../../web-client/src/styles/ux-polish.css): Kelas CSS aditif (`.quiz-exam-settings`, `.quiz-bank-*`, `.r5-qg-*`, `.r5-exam-bar`, `.r5-pass-badge`).

## 2. Pemeriksaan dan bukti PASS/FAIL

| Pemeriksaan | Perintah | Hasil |
| --- | --- | --- |
| Uji unit `contracts/quiz` | `cd contracts/quiz; go test -v ./...` | **PASS** (4/4 tes lulus termasuk `TestR52AttemptSubsetAndPassThreshold`) |
| Uji unit & build `form-schema-service` | `.\.local\tools\5.7.1\docker-compose.exe --file compose.yaml --project-name teman-dinamis up -d --build --no-deps form-schema-service` (`go test ./...` dalam build) | **PASS** (`ok teman-dinamis/forms/internal/forms`) |
| Uji unit & build `submission-engine-service` | `.\.local\tools\5.7.1\docker-compose.exe --file compose.yaml --project-name teman-dinamis up -d --build --no-deps submission-engine-service` (`SCHEMA_FIXTURE_DIR=/fixtures go test ./...` dalam build) | **PASS** (`ok teman-dinamis/submission/internal/application`, `ok teman-dinamis/submission/internal/domain`) |
| Smoke E2E live R5.1 & R5.2 | `node scripts/smoke-r5-quiz-exam.cjs` | **PASS** (seluruh 4 kelompok skenario R5.2a, R5.2b, R5.1a, R5.1b lulus + cleanup) |
| Verifikasi bundel UI live di gateway | `Invoke-WebRequest http://127.0.0.1:18080/` (`/assets/index-CoN00O9G.js`, `/assets/index-CU7SiK88.css`) | **PASS** (8/8 penanda JS/CSS R5 terverifikasi) |
| Regresi UX2 (wire lama, isolasi Grader non-kuis, intake historis) | `node scripts/smoke-ux2.cjs --regression-only` | **PASS** |
| Regresi P3 (integrasi, analytics non-PII, DLP & isolasi PII) | `node scripts/smoke-p3-integrations-analytics-pdp.cjs` | **PASS** (7/7) |
| Kesehatan seluruh stack Docker (`teman-dinamis`) | `.\.local\tools\5.7.1\docker-compose.exe --file compose.yaml --project-name teman-dinamis ps` | **PASS** (9/9 layanan berjalan/healthy) |
| Otomasi browser E2E (Playwright) & UAT antarmuka Owner | — | **BELUM DIJALANKAN** (Playwright belum terpasang pada host Windows lokal; evaluasi UAT/aksesibilitas penuh direncanakan pada R8) |

## 3. Batasan jujur & risiko residual
- **Bukan jaminan anti-kecurangan klien:** Sesuai `FASE.md`, perpindahan tab browser atau perubahan alamat IP tidak diklaim sebagai proteksi anti-kecurangan; integritas ujian ditegakkan pada jam server, paket soal beku, batas percobaan, dan isolasi kunci jawaban.
- **Sertifikat kelulusan:** Status kelulusan (`passed`) dan persentase skor sudah tercatat otoritatif di server, sedangkan penerbitan sertifikat + QR verifikasi tetap menunggu Fase R7.2.
- **Statistik kuis & analisis butir (`B44`, `U10`):** Distribusi skor, median, dan analisis indeks kesukaran/daya pembeda butir menunggu Fase R6.1.
