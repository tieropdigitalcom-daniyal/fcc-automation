$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$hashScript = Join-Path $projectRoot 'apps\web\scripts\hash-password.mjs'
$users = @()
foreach ($role in @('preparer', 'approver')) {
    $userId = Read-Host "$role user ID (letters, digits, @ . _ -)"
    $displayName = Read-Host "$role display name"
    $securePassword = Read-Host "$role unique password (at least 14 characters)" -AsSecureString
    $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($securePassword)
    try {
        $plainPassword = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
        $passwordHash = $plainPassword | & node $hashScript
        if ($LASTEXITCODE -ne 0) { throw 'Password hash generation failed.' }
    } finally {
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
        $plainPassword = $null
    }
    $users += [ordered]@{ id = $userId; name = $displayName; role = $role; passwordHash = $passwordHash.Trim() }
}
Write-Host 'Copy the following JSON into the private FCCS_USERS_JSON environment variable in Hostinger:'
$users | ConvertTo-Json -Compress
Write-Host 'Generate a separate session secret with: node -e "console.log(require(''node:crypto'').randomBytes(48).toString(''hex''))"'
