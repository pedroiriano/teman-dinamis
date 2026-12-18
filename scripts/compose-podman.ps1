$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$machine = if ($env:TD_PODMAN_MACHINE) { $env:TD_PODMAN_MACHINE } else { 'podman-machine-ipi' }
$pipe = podman machine inspect $machine --format '{{.ConnectionInfo.PodmanPipe.Path}}'
if ($LASTEXITCODE -ne 0 -or $pipe -notmatch '^\\\\\.\\pipe\\([a-zA-Z0-9_.-]+)$') {
    throw "Named pipe Podman Machine tidak ditemukan untuk $machine."
}
$podmanHost = 'npipe:////./pipe/' + $Matches[1]
$oldHost = $env:DOCKER_HOST
$oldContext = $env:DOCKER_CONTEXT
try {
    $env:DOCKER_HOST = $podmanHost
    Remove-Item Env:DOCKER_CONTEXT -ErrorAction SilentlyContinue
    & (Join-Path $PSScriptRoot 'compose.ps1') --file (Join-Path $root 'compose.podman.yaml') @args
    exit $LASTEXITCODE
} finally {
    $env:DOCKER_HOST = $oldHost
    $env:DOCKER_CONTEXT = $oldContext
}
