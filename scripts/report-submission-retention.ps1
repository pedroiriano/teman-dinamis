#!/usr/bin/env pwsh
$ErrorActionPreference = 'Stop'
# Laporan metadata saja. Penghapusan data nyata memerlukan kebijakan dan
# persetujuan operator tersendiri; ledger tidak ikut retensi partisi respons.
$sql = @'
SELECT c.relname AS partition,pg_size_pretty(pg_total_relation_size(c.oid)) AS size
FROM pg_inherits i JOIN pg_class c ON c.oid=i.inhrelid
WHERE i.inhparent='submission.responses'::regclass ORDER BY c.relname;
SELECT count(*) AS retained_keys,count(*) FILTER(WHERE retry_until<=now()) AS expired_retry_keys
FROM submission.intake_ledger;
SELECT count(*) AS fallback_rows FROM submission.responses_default;
'@
& "$PSScriptRoot/compose.ps1" exec -T postgres psql -X -v ON_ERROR_STOP=1 -U teman_admin -d teman_dinamis -c $sql
if ($LASTEXITCODE -ne 0) { throw 'Laporan retensi gagal.' }
