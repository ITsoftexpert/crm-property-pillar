$ErrorActionPreference = 'Stop'
$oldGoogleFile = $env:CRM_GOOGLE_FILE
$oldPort = $env:PORT
try {
    Set-Location -LiteralPath $PSScriptRoot
    if ($env:CRM_ORIGIN -or $env:NODE_ENV -eq 'production' -or $env:CRM_ENV -in @('staging', 'production')) {
        throw 'This launcher is for the existing local Pillar test app only. Hosted/staging settings were left unchanged; use your existing launcher for that runtime.'
    }
    if ($env:PORT -and $env:PORT -ne '57120') {
        throw 'Another PORT is configured. It was left unchanged. This Google test launcher requires local port 57120.'
    }
    if (-not (Test-Path -LiteralPath (Join-Path $PSScriptRoot '.private\pilot.sqlite') -PathType Leaf)) {
        throw 'The existing .private\pilot.sqlite database is missing from this checkout. Restore the original local data before using this launcher; no new database was created.'
    }
    $node = Get-Command node.exe -ErrorAction SilentlyContinue
    if (-not $node) { throw 'Node.js is not available. Use the existing Pillar Node.js installation (24.13 or later).' }
    $settingsPath = $env:CRM_GOOGLE_FILE
    if (-not $settingsPath) {
        if (-not $env:LOCALAPPDATA) { throw 'Windows LOCALAPPDATA is unavailable. Sign in as the Windows user who runs Pillar.' }
        $settingsDirectory = Join-Path $env:LOCALAPPDATA 'PillarCRM\GoogleSignIn'
        New-Item -ItemType Directory -Path $settingsDirectory -Force | Out-Null
        if ((Get-Item -LiteralPath $settingsDirectory).Attributes -band [System.IO.FileAttributes]::ReparsePoint) {
            throw 'The Google Sign-In private settings directory must be a regular local directory.'
        }
        # Only this dedicated settings directory is secured. Existing launchers,
        # other Pillar settings, database and integration keys are not changed.
        $identity = [System.Security.Principal.WindowsIdentity]::GetCurrent()
        $existingPermissions = Get-Acl -LiteralPath $settingsDirectory
        $otherAccess = $existingPermissions.GetAccessRules($true, $true, [System.Security.Principal.SecurityIdentifier]) | Where-Object {
            $_.AccessControlType -eq [System.Security.AccessControl.AccessControlType]::Allow -and $_.IdentityReference -ne $identity.User
        }
        if (-not $existingPermissions.AreAccessRulesProtected -or $otherAccess) {
            $permissions = New-Object System.Security.AccessControl.DirectorySecurity
            $permissions.SetAccessRuleProtection($true, $false)
            $rule = [System.Security.AccessControl.FileSystemAccessRule]::new($identity.User, [System.Security.AccessControl.FileSystemRights]::FullControl, [System.Security.AccessControl.InheritanceFlags]'ContainerInherit,ObjectInherit', [System.Security.AccessControl.PropagationFlags]::None, [System.Security.AccessControl.AccessControlType]::Allow)
            $permissions.AddAccessRule($rule)
            Set-Acl -LiteralPath $settingsDirectory -AclObject $permissions
        }
        $settingsPath = Join-Path $settingsDirectory 'google.json'
    }
    $settingsPath = [System.IO.Path]::GetFullPath($settingsPath)
    $checkout = $PSScriptRoot.TrimEnd('\') + '\'
    $private = (Join-Path $PSScriptRoot '.private').TrimEnd('\') + '\'
    if ($settingsPath.StartsWith($checkout, [System.StringComparison]::OrdinalIgnoreCase) -and
        -not $settingsPath.StartsWith($private, [System.StringComparison]::OrdinalIgnoreCase)) {
        throw 'Google credentials must be outside the checkout, or in the existing .private settings directory. The configured file was left unchanged.'
    }
    if (-not (Test-Path -LiteralPath $settingsPath)) {
        # Respect an explicit existing launch override rather than creating or
        # replacing a settings file at a possibly unintended location.
        if ($oldGoogleFile) { throw 'The existing CRM_GOOGLE_FILE override points to a missing file. Restore that private file or use a terminal without this override; no file was replaced.' }
        $template = "{`r`n  `"clientId`": `"YOUR_CLIENT_ID.apps.googleusercontent.com`",`r`n  `"clientSecret`": `"YOUR_CLIENT_SECRET`"`r`n}`r`n"
        [System.IO.File]::WriteAllText($settingsPath, $template, [System.Text.UTF8Encoding]::new($false))
        Write-Host 'First-time Google Sign-In setup. A private settings file is opening in Notepad.'
        Write-Host ('Private file: ' + $settingsPath)
        Write-Host 'Enter the Google Web application Client ID and Client Secret privately, save, then close Notepad. Do not share this file or paste its contents into chat.'
        Write-Host 'Authorized redirect URI: http://127.0.0.1:57120/oauth/google'
        Write-Host 'Then open Start Pillar Google.cmd again. This first run has not started or stopped Pillar.'
        Start-Process -FilePath notepad.exe -ArgumentList @('"' + $settingsPath + '"') | Out-Null
        exit 0
    }
    if ((Get-Item -LiteralPath $settingsPath).Attributes -band [System.IO.FileAttributes]::ReparsePoint) {
        throw 'The private Google settings file must be a regular local file.'
    }
    # This validator emits only a fixed readiness/error message, never JSON or
    # either credential. It does not start the backend or contact Google.
    try {
        $ErrorActionPreference = 'Continue'
        $validation = & $node.Source (Join-Path $PSScriptRoot 'google-signin.js') --check $settingsPath 2>&1
        $validationExit = $LASTEXITCODE
    } finally {
        $ErrorActionPreference = 'Stop'
    }
    if ($validationExit -ne 0) {
        Write-Host 'Google Sign-In settings are missing or invalid. Check clientId and clientSecret in the private file; JSON must use double quotes. No secret has been printed.'
        Start-Process -FilePath notepad.exe -ArgumentList @('"' + $settingsPath + '"') | Out-Null
        exit 1
    }
    $busy = [System.Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners() | Where-Object Port -eq 57120
    if ($busy) {
        throw 'Port 57120 is already in use. Stop the existing Pillar process from its terminal with Ctrl+C, or use Windows Task Manager if it runs in the background, then reopen Start Pillar Google.cmd. No process was stopped automatically.'
    }
    $env:CRM_GOOGLE_FILE = $settingsPath
    $env:PORT = '57120'
    Write-Host ([string]$validation)
    Write-Host 'Starting this checkout at http://127.0.0.1:57120 with its existing database and other startup settings.'
    Write-Host 'Stop this backend with Ctrl+C in this window. Reopen Start Pillar Google.cmd to restart. Keep using 127.0.0.1 (not localhost) for Google Sign-In.'
    & $node.Source (Join-Path $PSScriptRoot 'server.js')
    if ($LASTEXITCODE -ne 0) { throw 'Pillar could not start. Review the startup message above. No existing process, account or database was replaced.' }
} catch {
    # Do not echo exception objects: a native parser could include private data.
    if ($_.Exception.Message -match '^(This launcher|Another PORT|The existing \.private|Node\.js is not|Windows LOCALAPPDATA|The Google Sign-In private|Google credentials must|The existing CRM_GOOGLE_FILE|The private Google settings|Port 57120|Pillar could not start)') {
        Write-Host $_.Exception.Message
    } else {
        Write-Host 'Google Sign-In startup could not complete. Check the private Google settings file, its Windows permissions and the local Node.js installation. Existing data and other launch settings were left unchanged.'
    }
    exit 1
} finally {
    $env:CRM_GOOGLE_FILE = $oldGoogleFile
    $env:PORT = $oldPort
}
