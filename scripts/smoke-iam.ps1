param([int]$Port = 18080)

$ErrorActionPreference = 'Stop'
$compose = Join-Path $PSScriptRoot 'compose.ps1'
$origin = "http://127.0.0.1:$Port"

function Assert-Status($Response, [int]$Status, [string]$Scenario) {
    if ($Response.StatusCode -ne $Status) {
        throw "$Scenario menghasilkan HTTP $($Response.StatusCode), diharapkan $Status."
    }
}

function Provision($Plan) {
    $Plan | ConvertTo-Json -Depth 8 -Compress | & $compose run --rm -T --no-deps iam-admin
    if ($LASTEXITCODE) { throw 'Provisioning IAM gagal.' }
}

function Query([string]$Sql) {
    & $compose exec -T postgres psql -X -qAt -v ON_ERROR_STOP=1 -U teman_admin -d teman_dinamis "-c" $Sql
    if ($LASTEXITCODE) { throw 'Pemeriksaan PostgreSQL gagal.' }
}

function Get-Base32([byte[]]$Key) {
    $bits = ($Key | ForEach-Object { [Convert]::ToString($_, 2).PadLeft(8, '0') }) -join ''
    $alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
    $result = for ($i = 0; $i -lt $bits.Length; $i += 5) {
        $alphabet[[Convert]::ToInt32($bits.Substring($i, 5), 2)]
    }
    return ($result -join '')
}

function Get-Otp([byte[]]$Key, [long]$Step) {
    $bytes = [BitConverter]::GetBytes($Step)
    if ([BitConverter]::IsLittleEndian) { [Array]::Reverse($bytes) }
    $digest = [Security.Cryptography.HMACSHA1]::HashData($Key, $bytes)
    $offset = $digest[-1] -band 15
    $number = (($digest[$offset] -band 127) -shl 24) -bor (($digest[$offset+1] -band 255) -shl 16) -bor
        (($digest[$offset+2] -band 255) -shl 8) -bor ($digest[$offset+3] -band 255)
    return ($number % 1000000).ToString('D6')
}

function Api([string]$Path, [string]$Method = 'GET', [string]$Cookie = '', $Body = $null, [string]$From = $origin) {
    $headers = @{Origin = $From}
    if ($Cookie) { $headers.Cookie = $Cookie }
    $options = @{Uri = "$origin/api/iam$Path"; Method = $Method; Headers = $headers; TimeoutSec = 8; SkipHttpErrorCheck = $true}
    if ($null -ne $Body) {
        $options.ContentType = 'application/json'
        $options.Body = ($Body | ConvertTo-Json -Compress)
    }
    return Invoke-WebRequest @options
}

function SessionCookie($Response) {
    $header = $Response.Headers['Set-Cookie'] -join ';'
    if ($header -notmatch '^__Host-td_session=' -or $header -notmatch '(?i)HttpOnly' -or
        $header -notmatch '(?i)Secure' -or $header -notmatch '(?i)SameSite=Strict') {
        throw 'Atribut keamanan cookie sesi tidak lengkap.'
    }
    return ($header -split ';')[0]
}

$tag = [Guid]::NewGuid().ToString('N')
$ownerMail = "f13-owner-$tag@example.invalid"
$unitMail = "f13-unit-$tag@example.invalid"
$tenantA, $tenantB, $tenantHidden, $unitA1, $unitA2, $unitB = 1..6 | ForEach-Object { [Guid]::NewGuid().ToString() }
$ownerSeed = [Security.Cryptography.RandomNumberGenerator]::GetBytes(20)
$unitSeed = [Security.Cryptography.RandomNumberGenerator]::GetBytes(20)
$ownerPass = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(20))
$unitPass = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(20))
$verifier = @{email=$ownerMail; entityId=$tenantB; role='ROLE_VERIFIER'}
$plan = @{
    accounts = @(
        @{email=$ownerMail; password=$ownerPass; totpSecret=(Get-Base32 $ownerSeed)}
        @{email=$unitMail; password=$unitPass; totpSecret=(Get-Base32 $unitSeed)}
    )
    entities = @(
        @{id=$tenantA; name='F1.3 Instansi A'; category='GOVERNMENT'}
        @{id=$tenantB; name='F1.3 Organisasi B'; category='ORGANIZATION'}
        @{id=$tenantHidden; name='F1.3 Entitas Tersembunyi'; category='COMPANY'}
    )
    units = @(
        @{id=$unitA1; entityId=$tenantA; name='F1.3 Unit A1'}
        @{id=$unitA2; entityId=$tenantA; name='F1.3 Unit A2'}
        @{id=$unitB; entityId=$tenantB; name='F1.3 Unit B'}
    )
    assignments = @(
        @{email=$ownerMail; entityId=$tenantA; role='ROLE_ENTITY_OWNER'}
        $verifier
        @{email=$unitMail; entityId=$tenantA; unitId=$unitA1; role='ROLE_UNIT_MANAGER'}
    )
}

Provision $plan
try {
    Assert-Status (Api '/entities') 401 'Daftar tanpa sesi'
    $currentStep = [long][Math]::Floor([DateTimeOffset]::UtcNow.ToUnixTimeSeconds() / 30)
    $login = @{email=$ownerMail; password=$ownerPass; code=(Get-Otp $ownerSeed $currentStep)}
    Assert-Status (Api '/login' POST '' $login 'https://cross-origin.example') 403 'CSRF login'
    $wrong = $login.Clone()
    $wrong.password = 'wrong-password'
    Assert-Status (Api '/login' POST '' $wrong) 401 'Kata sandi salah'
    $wrong = $login.Clone()
    $wrong.code = (Get-Otp $ownerSeed ($currentStep - 50))
    if ($wrong.code -in $login.code, (Get-Otp $ownerSeed ($currentStep - 1)), (Get-Otp $ownerSeed ($currentStep + 1))) {
        $wrong.code = '{0:D6}' -f (([int]$wrong.code + 1) % 1000000)
    }
    Assert-Status (Api '/login' POST '' $wrong) 401 'OTP salah'
    $login.code = Get-Otp $ownerSeed ([long][Math]::Floor([DateTimeOffset]::UtcNow.ToUnixTimeSeconds() / 30))
    $response = Api '/login' POST '' $login
    Assert-Status $response 200 'Login dan MFA'
    $cookie = SessionCookie $response
    Assert-Status (Api '/login' POST '' $login) 401 'OTP dipakai ulang'
    Assert-Status (Api '/session' GET $cookie) 200 'Pemulihan sesi'

    $response = Api '/entities' GET $cookie
    Assert-Status $response 200 'Daftar entitas pemilik'
    $items = @($response.Content | ConvertFrom-Json)
    if ($items.Count -ne 2 -or $tenantA -notin $items.id -or $tenantB -notin $items.id) {
        throw 'Daftar entitas tidak sesuai penugasan.'
    }
    Assert-Status (Api "/entities/$tenantA/access?action=form:publish:approve" GET $cookie) 200 'Owner menyetujui di A'
    Assert-Status (Api "/entities/$tenantB/access?action=submission:data:verify" GET $cookie) 200 'Verifier memeriksa di B'
    Assert-Status (Api "/entities/$tenantB/access?action=form:publish:approve" GET $cookie) 403 'Peran Owner tidak terbawa ke B'
    Assert-Status (Api "/entities/$tenantA/access?unit=$unitB" GET $cookie) 403 'Unit dari entitas lain'
    Assert-Status (Api "/entities/$tenantHidden/units" GET $cookie) 403 'Rute langsung ke entitas tersembunyi'

    $code = Get-Otp $unitSeed ([long][Math]::Floor([DateTimeOffset]::UtcNow.ToUnixTimeSeconds() / 30))
    $response = Api '/login' POST '' @{email=$unitMail; password=$unitPass; code=$code}
    Assert-Status $response 200 'Login manajer unit'
    $unitCookie = SessionCookie $response
    $response = Api "/entities/$tenantA/units" GET $unitCookie
    Assert-Status $response 200 'Daftar unit'
    $items = @($response.Content | ConvertFrom-Json)
    if ($items.Count -ne 1 -or $items[0].id -ne $unitA1) { throw 'Daftar unit membocorkan lingkup lain.' }
    Assert-Status (Api "/entities/$tenantA/access?unit=$unitA1&action=rbac:role:assign" GET $unitCookie) 200 'Izin pada unit sendiri'
    Assert-Status (Api "/entities/$tenantA/access?action=rbac:role:assign" GET $unitCookie) 403 'Manajer unit tanpa target unit'
    Assert-Status (Api "/entities/$tenantA/access?unit=$unitA2" GET $unitCookie) 403 'Manajer mengakses unit lain'

    $actor = Query "SELECT id FROM iam.accounts WHERE email='$ownerMail'"
    $rls = @(Query "SET ROLE iam_runtime; SELECT count(*) FROM iam.entities; BEGIN; SELECT set_config('td.actor_id','$actor',true); SELECT count(*) FROM iam.entities; COMMIT; SELECT count(*) FROM iam.entities;")
    if (($rls -join ',') -ne "0,$actor,2,0") { throw 'RLS atau pembersihan konteks transaksi gagal.' }
    # Sejak IAM v4 (004_rbac_management.sql), iam_runtime menulis penugasan di bawah RLS ketat
    # (pemilik tabel teman_admin sehingga iam_runtime tidak pernah membypass RLS),
    # dan tetap tidak memiliki hak DELETE destruktif pada entitas atau akun.
    $destructiveAllowed = Query "SELECT has_table_privilege('iam_runtime','iam.entities','DELETE') OR has_table_privilege('iam_runtime','iam.accounts','DELETE');"
    if ($destructiveAllowed -ne 'f') { throw 'Role runtime memiliki hak DELETE destruktif pada entitas atau akun.' }
    $assignmentsRls = Query "SELECT c.relrowsecurity AND EXISTS (SELECT 1 FROM pg_policies p WHERE p.schemaname='iam' AND p.tablename='assignments' AND p.policyname='assignments_admin_insert') FROM pg_class c WHERE c.oid='iam.assignments'::regclass;"
    if ($assignmentsRls -ne 't') { throw 'Kebijakan RLS penugasan tidak aktif pada iam.assignments.' }

    Provision @{revokeAssignments=@($verifier)}
    Assert-Status (Api "/entities/$tenantB/access?action=submission:data:verify" GET $cookie) 403 'Pencabutan peran pada sesi aktif'
    Assert-Status (Api '/logout' POST $cookie $null 'https://cross-origin.example') 403 'CSRF logout'
    Assert-Status (Api '/logout' POST $cookie) 204 'Logout sah'
    Assert-Status (Api '/session' GET $cookie) 401 'Token lama ditolak'
    Query "UPDATE iam.sessions SET expires_at=now()-interval '1 second' WHERE account_id=(SELECT id FROM iam.accounts WHERE email='$unitMail');" | Out-Null
    Assert-Status (Api '/session' GET $unitCookie) 401 'Sesi kedaluwarsa'
    Write-Output 'PASS login, MFA, cookie, CSRF, isolasi entitas dan unit, RLS, pencabutan izin, logout, dan kedaluwarsa sesi.'
} finally {
    Query "BEGIN; DELETE FROM iam.accounts WHERE email IN ('$ownerMail','$unitMail'); DELETE FROM iam.units WHERE id IN ('$unitA1','$unitA2','$unitB'); DELETE FROM iam.entities WHERE id IN ('$tenantA','$tenantB','$tenantHidden'); COMMIT;" | Out-Null
}
