$ErrorActionPreference = 'Stop'
$project = Split-Path -Parent $PSScriptRoot
$directory = Join-Path $project '.local/tools/protobuf/36.2'
New-Item -ItemType Directory -Force -Path $directory | Out-Null
$platform = if ($IsWindows) { 'win64' } else { 'linux-x86_64' }
$compiler = Join-Path $directory ('bin/protoc' + $(if ($IsWindows) { '.exe' } else { '' }))
if (!(Test-Path -LiteralPath $compiler)) {
    $release = Invoke-RestMethod 'https://api.github.com/repos/protocolbuffers/protobuf/releases/tags/v36.2'
    $asset = $release.assets | Where-Object name -eq "protoc-36.2-$platform.zip"
    if (!$asset -or $asset.digest -notmatch '^sha256:([a-f0-9]{64})$') { throw 'Digest resmi protoc tidak tersedia.' }
    $expected = $Matches[1]
    $archive = Join-Path $directory 'protoc.zip'
    Invoke-WebRequest $asset.browser_download_url -OutFile $archive
    if ((Get-FileHash -LiteralPath $archive).Hash.ToLowerInvariant() -ne $expected) { throw 'Digest protoc berbeda.' }
    Expand-Archive -LiteralPath $archive -DestinationPath $directory -Force
    if ($IsLinux) { chmod u+x $compiler }
}
$previousBin = $env:GOBIN
$previousToolchain = $env:GOTOOLCHAIN
try {
    $env:GOBIN = $directory
    $env:GOTOOLCHAIN = 'go1.27.5'
    go install google.golang.org/protobuf/cmd/protoc-gen-go@v1.36.12
    if ($LASTEXITCODE) { throw 'Generator protobuf gagal.' }
    go install google.golang.org/grpc/cmd/protoc-gen-go-grpc@v1.6.2
    if ($LASTEXITCODE) { throw 'Generator gRPC gagal.' }
    $suffix = if ($IsWindows) { '.exe' } else { '' }
    & $compiler "--proto_path=$project/contracts/proto" "--go_out=$project/contracts" '--go_opt=module=teman-dinamis/contracts' "--plugin=protoc-gen-go=$directory/protoc-gen-go$suffix" "--go-grpc_out=$project/contracts" '--go-grpc_opt=module=teman-dinamis/contracts' "--plugin=protoc-gen-go-grpc=$directory/protoc-gen-go-grpc$suffix" (Join-Path $project 'contracts/proto/form_activation.proto')
    if ($LASTEXITCODE) { throw 'Generasi binding gagal.' }
    'PASS binding protobuf dan gRPC'
} finally {
    $env:GOBIN = $previousBin
    $env:GOTOOLCHAIN = $previousToolchain
}
