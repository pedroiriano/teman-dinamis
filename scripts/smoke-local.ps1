param([int]$Port = 18080)

$ErrorActionPreference = 'Stop'
$compose = Join-Path $PSScriptRoot 'compose.ps1'
$origin = "http://127.0.0.1:$Port"

function Invoke-Compose {
    & $compose @args
    if ($LASTEXITCODE -ne 0) { throw "Perintah Compose gagal ($LASTEXITCODE)." }
}

function Invoke-DatabaseQuery([string]$Sql) {
    Invoke-Compose exec -T postgres psql -X -qAt -v ON_ERROR_STOP=1 -U teman_admin -d teman_dinamis -c $Sql
}

function Wait-Iam {
    for ($attempt = 0; $attempt -lt 45; $attempt++) {
        try {
            $ready = Invoke-WebRequest "$origin/api/iam/health/ready" -TimeoutSec 3
            if ($ready.StatusCode -eq 200 -and $ready.Content.Trim() -eq 'ok') { return }
        } catch {
            # Gateway dan pool database perlu waktu untuk pulih setelah restart.
        }
        Start-Sleep -Seconds 1
    }
    throw 'IAM tidak siap melalui gateway.'
}

$composeVersion = (Get-Content -LiteralPath (Join-Path $PSScriptRoot 'compose.version') -Raw).Trim()
if ((Invoke-Compose version --short) -ne $composeVersion) { throw 'Versi Compose tidak sesuai.' }
$config = Invoke-Compose config --format json | ConvertFrom-Json
if ($config.name -ne 'teman-dinamis') { throw 'Nama proyek tidak sesuai.' }
if ($config.services.postgres.ports -or $config.services.iam.ports -or $config.services.gateway.ports.host_ip -ne '127.0.0.1') {
    throw 'Hanya gateway pada loopback yang boleh menerbitkan port lokal.'
}
Invoke-Compose exec -T gateway nginx -t
Invoke-Compose exec -T gateway nginx -v
if ((Invoke-DatabaseQuery 'SHOW server_version') -notmatch '^18\.7(\s|$)') { throw 'Versi PostgreSQL tidak sesuai.' }

Wait-Iam
$page = Invoke-WebRequest "$origin/" -TimeoutSec 5
if ($page.Content -notmatch 'Teman Dinamis') { throw 'Klien web tidak ditemukan.' }
$bundle = [regex]::Match($page.Content, 'src="(/assets/[^"]+\.js)"').Groups[1].Value
if (!$bundle -or (Invoke-WebRequest "$origin$bundle" -TimeoutSec 5).StatusCode -ne 200) {
    throw 'Bundle React tidak tersedia.'
}
if ((Invoke-WebRequest "$origin/brand/teman-dinamis-navbar.svg" -TimeoutSec 5).StatusCode -ne 200) {
    throw 'Aset identitas aplikasi tidak tersedia.'
}

$migrationSql = 'SELECT applied_at FROM iam.schema_migrations WHERE version = 1'
$initialMigration = Invoke-DatabaseQuery $migrationSql
$permission = Invoke-DatabaseQuery "SELECT has_table_privilege('iam_runtime','iam.entities','INSERT')"
if (!$initialMigration -or $permission -ne 'f') { throw 'Migrasi atau batas izin IAM keliru.' }

$fixture = [Guid]::NewGuid().ToString()
Invoke-DatabaseQuery "INSERT INTO iam.entities (id, name) VALUES ('$fixture', 'F1.2 synthetic smoke')"
try {
    Invoke-Compose restart postgres iam gateway
    Wait-Iam
    Invoke-Compose run --rm iam-migrate
    if ((Invoke-DatabaseQuery $migrationSql) -ne $initialMigration) { throw 'Migrasi awal tercatat ulang.' }
    if ((Invoke-DatabaseQuery "SELECT name FROM iam.entities WHERE id = '$fixture'") -ne 'F1.2 synthetic smoke') {
        throw 'Data sintetis hilang setelah restart.'
    }
} finally {
    Invoke-DatabaseQuery "DELETE FROM iam.entities WHERE id = '$fixture'"
}

Write-Output 'PASS nama proyek, gateway, React, IAM, migrasi, batas izin, dan persistensi setelah restart.'
