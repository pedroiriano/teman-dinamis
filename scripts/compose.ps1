$root = Split-Path -Parent $PSScriptRoot
$composeVersion = (Get-Content -LiteralPath (Join-Path $PSScriptRoot 'compose.version') -Raw).Trim()
$binary = Join-Path $root ".local/tools/$composeVersion/docker-compose"
if ($IsWindows) { $binary += '.exe' }
if (!(Test-Path -LiteralPath $binary -PathType Leaf)) {
    throw 'Jalankan scripts/setup-local.ps1 terlebih dahulu.'
}

Push-Location $root
try {
    if ($MyInvocation.ExpectingInput) {
        $input | & $binary --file compose.yaml --project-name teman-dinamis @args
    } else {
        & $binary --file compose.yaml --project-name teman-dinamis @args
    }
    exit $LASTEXITCODE
} finally {
    Pop-Location
}
