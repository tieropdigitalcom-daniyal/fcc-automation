# Keep local installs and temporary build files on the project's drive.
# These settings affect this PowerShell session and its child processes only.
$fccsCacheRoot = Join-Path (Split-Path -Parent $PSScriptRoot) 'runtime'
$env:npm_config_cache = Join-Path $fccsCacheRoot 'npm-cache'
$env:TEMP = Join-Path $fccsCacheRoot 'tmp'
$env:TMP = $env:TEMP
New-Item -ItemType Directory -Force -Path $env:npm_config_cache, $env:TEMP | Out-Null
