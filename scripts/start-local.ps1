param([switch]$SkipInstall, [switch]$SkipBuild, [int]$Port = 3000)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'use-project-cache.ps1')
$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$webRoot = Join-Path $projectRoot 'apps\web'
$runtimeDir = Join-Path $projectRoot 'runtime'
New-Item -ItemType Directory -Force -Path $runtimeDir | Out-Null
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw 'Install Node.js 24 and reopen the terminal.' }
if ([int]((& node --version).TrimStart('v').Split('.')[0]) -ne 24) { throw 'Use Node.js 24 for this build.' }
if (-not $env:FCCS_PUBLIC_ORIGIN) { $env:FCCS_PUBLIC_ORIGIN = "http://127.0.0.1:$Port" }
if (-not $env:FCCS_MODE) { $env:FCCS_MODE = 'demo' }
$probe = [Net.Sockets.TcpClient]::new()
try { $probe.Connect('127.0.0.1', $Port); throw "Port $Port is already in use. Stop the existing service or choose -Port 3100." }
catch [Net.Sockets.SocketException] { } finally { $probe.Dispose() }
Push-Location -LiteralPath $webRoot
try {
    if (-not $SkipInstall) { & npm.cmd ci; if ($LASTEXITCODE -ne 0) { throw 'Dependency install failed.' } }
    if (-not $SkipBuild) { & npm.cmd run build; if ($LASTEXITCODE -ne 0) { throw 'Production build failed.' } }
    if (-not (Test-Path -LiteralPath '.next\BUILD_ID')) { throw 'A successful production build is required.' }
} finally { Pop-Location }
$webProcess = Start-Process -FilePath 'node' -ArgumentList 'node_modules/next/dist/bin/next','start','--hostname','127.0.0.1','--port',"$Port" -WorkingDirectory $webRoot -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $runtimeDir 'web.log') -RedirectStandardError (Join-Path $runtimeDir 'web-error.log')
$processFile = Join-Path $runtimeDir 'local-processes.json'
$ownedProcesses = @()
if (Test-Path -LiteralPath $processFile) { $ownedProcesses = @(Get-Content -LiteralPath $processFile -Raw | ConvertFrom-Json) }
$ownedProcesses += @{ id = $webProcess.Id; startedTicks = $webProcess.StartTime.ToUniversalTime().Ticks }
$ownedProcesses | ConvertTo-Json | Set-Content -LiteralPath $processFile
Write-Host "Application starting at http://127.0.0.1:$Port. Logs: runtime\web.log. Stop with scripts\stop-local.ps1."
