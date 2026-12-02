param([int]$Port = 3000, [switch]$SkipInstall, [switch]$SkipBuild)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'use-project-cache.ps1')
$projectRoot = Split-Path -Parent $PSScriptRoot
$webRoot = Join-Path $projectRoot 'apps\web'
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw 'Install Node.js 24 LTS, reopen this terminal, then run this script again.' }
$major = [int]((& node --version).TrimStart('v').Split('.')[0])
if ($major -ne 24) { throw 'This build is tested on Node.js 24. Select Node.js 24 before starting.' }
if (-not $env:FCCS_PUBLIC_ORIGIN) { $env:FCCS_PUBLIC_ORIGIN = "http://127.0.0.1:$Port" }
if (-not $env:FCCS_MODE) { $env:FCCS_MODE = 'demo' }
Set-Location -LiteralPath $webRoot
if (-not $SkipInstall) { & npm.cmd ci; if ($LASTEXITCODE -ne 0) { throw 'npm ci failed. Check network access and the npm output.' } }
if (-not $SkipBuild) { & npm.cmd run build; if ($LASTEXITCODE -ne 0) { throw 'Build failed. Read the first error above.' } }
Write-Host "Open http://127.0.0.1:$Port in your browser. Press Ctrl+C in this terminal to stop."
Write-Host 'Demo mode is for synthetic data. See HOSTINGER_GUIDE.md for production settings.'
& npm.cmd start -- --hostname 127.0.0.1 --port $Port
