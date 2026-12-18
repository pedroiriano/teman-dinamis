param([switch]$ComposeOnly)

$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$composeVersion = (Get-Content -LiteralPath (Join-Path $PSScriptRoot 'compose.version') -Raw).Trim()
$tools = Join-Path $root ".local/tools/$composeVersion"
$secrets = Join-Path $root '.local/secrets'
New-Item -ItemType Directory -Force -Path $tools | Out-Null

if ([System.Runtime.InteropServices.RuntimeInformation]::OSArchitecture -ne 'X64') {
    throw 'Lingkungan F1.2 memerlukan host x64.'
}
if ($IsLinux) {
    $asset = 'docker-compose-linux-x86_64'
    $filename = 'docker-compose'
} elseif ($IsWindows) {
    $asset = 'docker-compose-windows-x86_64.exe'
    $filename = 'docker-compose.exe'
} else {
    throw 'Gunakan PowerShell 7 di Windows atau Linux.'
}

$binary = Join-Path $tools $filename
$checksum = Join-Path $tools 'compose.sha256'
$release = "https://github.com/docker/compose/releases/download/v$composeVersion/$asset"
if (!(Test-Path -LiteralPath $checksum)) {
    Invoke-WebRequest "$release.sha256" -OutFile $checksum
}
if (!(Test-Path -LiteralPath $binary)) {
    # Validasi unduhan sementara sebelum biner dapat digunakan.
    $download = "$binary.download"
    Invoke-WebRequest $release -OutFile $download
    $expected = ((Get-Content -LiteralPath $checksum -Raw).Trim() -split '\s+')[0]
    if ((Get-FileHash -LiteralPath $download).Hash -ne $expected) {
        throw 'Checksum unduhan Compose berbeda.'
    }
    Move-Item -LiteralPath $download -Destination $binary
}
$expected = ((Get-Content -LiteralPath $checksum -Raw).Trim() -split '\s+')[0]
if ((Get-FileHash -LiteralPath $binary).Hash -ne $expected) {
    throw 'Checksum biner Compose lokal berbeda.'
}
if ($IsLinux) {
    chmod u+x $binary
    if ($LASTEXITCODE -ne 0) { throw 'Biner Compose gagal dibuat executable.' }
}
if ((& $binary version --short) -ne $composeVersion) {
    throw "Biner Docker Compose harus $composeVersion."
}
if ($ComposeOnly) {
    Write-Output "Docker Compose $composeVersion tersedia dan checksum cocok."
    return
}

New-Item -ItemType Directory -Force -Path $secrets | Out-Null
if ($IsLinux) {
    chmod 700 $secrets
    if ($LASTEXITCODE -ne 0) { throw 'Izin direktori secret gagal diatur.' }
}

$secretPaths = @('postgres_password', 'iam_db_password') | ForEach-Object { Join-Path $secrets $_ }
$existing = @($secretPaths | Where-Object { Test-Path -LiteralPath $_ })
if ($existing.Count -eq 1) {
    throw 'Salah satu secret hilang. Pulihkan pasangan berkas secret untuk volume lokal.'
}
foreach ($path in $secretPaths) {
    if (!(Test-Path -LiteralPath $path)) {
        $password = [Convert]::ToHexString([System.Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
        [IO.File]::WriteAllText($path, $password)
    }
}

$mfaKey = Join-Path $secrets 'iam_mfa_key'
if (!(Test-Path -LiteralPath $mfaKey)) {
    $key = [Convert]::ToHexString([System.Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
    [IO.File]::WriteAllText($mfaKey, $key)
}

Write-Output "Docker Compose $composeVersion dan secret lokal tersedia."

foreach ($name in @('iam_profile_key', 'form_db_password', 'form_iam_key', 'form_activation_key', 'submission_db_password', 'submission_intake_key', 'submission_pdp_kek', 'notification_db_password', 'analytics_db_password', 'analytics_internal_key')) {
    $path = Join-Path $secrets $name
    if (!(Test-Path -LiteralPath $path)) {
        $value = [Convert]::ToHexString([System.Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
        [IO.File]::WriteAllText($path, $value)
    }
}

$webhookTargets = Join-Path $secrets 'notification_webhook_targets.json'
if (!(Test-Path -LiteralPath $webhookTargets)) {
    [IO.File]::WriteAllText($webhookTargets, '[]')
}

$pkiDirectory = Join-Path $secrets 'activation'
go -C (Join-Path $root 'contracts') run ./cmd/local-pki -dir $pkiDirectory
if ($LASTEXITCODE) { throw 'Penyiapan identitas layanan lokal gagal.' }
