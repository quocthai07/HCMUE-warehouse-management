param([switch]$TestDatabase, [switch]$StopPostgres, [switch]$SkipBuild)
$ErrorActionPreference = 'Stop'
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..\.warehouse-local'))
$pg = Join-Path $root 'postgres\native\bin'
$data = Join-Path $root 'data'
$env:DOTNET_ROOT = Join-Path $root 'dotnet'
$env:PATH = "$env:DOTNET_ROOT;$env:PATH"
$env:NUGET_PACKAGES = Join-Path $root 'nuget'
$env:DOTNET_CLI_HOME = $root
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:DOTNET_NOLOGO = '1'
if (!(Test-Path "$pg\pg_ctl.exe") -or !(Test-Path "$env:DOTNET_ROOT\dotnet.exe")) {
    throw 'Missing local .NET 10 or PostgreSQL 17 binaries. See README.md.'
}
if ($StopPostgres) {
    & "$pg\pg_ctl.exe" -D $data -m smart -w stop
    exit $LASTEXITCODE
}
function Get-WarehouseSecret([string]$Name) {
    $path = Join-Path $root $Name
    if (!(Test-Path -LiteralPath $path)) {
        $bytes = New-Object byte[] 32
        $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
        $rng.GetBytes($bytes)
        $rng.Dispose()
        [IO.File]::WriteAllText($path, [Convert]::ToBase64String($bytes), [Text.Encoding]::ASCII)
    }
    return [IO.File]::ReadAllText($path).Trim()
}
$database = if ($TestDatabase) { 'hcmue_test' } else { 'hcmue_warehouse' }
$port = if ($TestDatabase) { 5169 } else { 5168 }
$listeners = [System.Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners()
if ($listeners.Port -contains $port) {
    Write-Host "Port $port is already in use. Check http://127.0.0.1:$port/openapi/v1.json before starting a second backend."
    exit 1
}
Push-Location $PSScriptRoot
try {
    if (!$SkipBuild) {
        if (!(Test-Path 'obj\project.assets.json')) {
            dotnet restore
            if ($LASTEXITCODE) { throw 'Backend restore failed.' }
        }
        dotnet build --no-restore
        if ($LASTEXITCODE) { throw 'Backend build failed.' }
    }
    if (!$SkipBuild -and !$TestDatabase -and (Test-Path '..\frontend\node_modules\.bin\vite.cmd') -and (Get-Command npm.cmd -ErrorAction SilentlyContinue)) {
        npm.cmd --prefix ..\frontend run build
        if ($LASTEXITCODE) { throw 'Frontend build failed.' }
    }
    $env:WAREHOUSE_PG_ADMIN = Get-WarehouseSecret 'pg-admin.key'
    if (!(Test-Path "$data\PG_VERSION")) {
        & "$pg\initdb.exe" -D $data -U postgres -E UTF8 --locale=C -A scram-sha-256 "--pwfile=$root\pg-admin.key"
        if ($LASTEXITCODE) { throw 'PostgreSQL initdb failed.' }
    }
    & "$pg\pg_ctl.exe" -D $data status > $null
    if ($LASTEXITCODE) {
        & "$pg\pg_ctl.exe" -D $data -l "$root\postgres.log" -o '-h 127.0.0.1 -p 55432' -w start
        if ($LASTEXITCODE) { throw 'PostgreSQL start failed.' }
    }
    $password = Get-WarehouseSecret "$database.db.key"
    $env:ConnectionStrings__Warehouse = "Host=127.0.0.1;Port=55432;Username=$database;Password=$password;Database=$database"
    $env:ASPNETCORE_ENVIRONMENT = 'Development'
    $env:ASPNETCORE_URLS = "http://127.0.0.1:$port"
    $dll = 'bin\Debug\net10.0\WarehouseManagement.dll'
    dotnet $dll --provision-local
    if ($LASTEXITCODE) { throw 'Could not provision the local database.' }
    $env:WAREHOUSE_PG_ADMIN = $null
    $env:Jwt__Key = Get-WarehouseSecret "$database.jwt.key"
    $env:Bootstrap__Password = Get-WarehouseSecret "$database.initial-password.txt"
    $env:Database__Migrate = 'true'
    if (Test-Path '..\frontend\dist\index.html') { Write-Host "Warehouse: http://127.0.0.1:$port/" }
    Write-Host "First login: quanly. Initial password file: $root\$database.initial-password.txt"
    dotnet $dll
} finally {
    $env:WAREHOUSE_PG_ADMIN = $null
    $env:ConnectionStrings__Warehouse = $null
    $env:Jwt__Key = $null
    $env:Bootstrap__Password = $null
    Pop-Location
}
