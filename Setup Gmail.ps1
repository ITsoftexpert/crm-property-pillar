$ErrorActionPreference = 'Stop'
$credential = $null
$payload = $null
$process = $null
try {
    Set-Location -LiteralPath $PSScriptRoot
    if ($env:CRM_ORIGIN -or $env:NODE_ENV -eq 'production' -or $env:CRM_EMAIL_FILE) {
        throw 'This wizard configures the default local private file. An explicit hosted or CRM_EMAIL_FILE override is active; it has been left unchanged.'
    }
    $privateDirectory = Join-Path $PSScriptRoot '.private\startup-email'
    New-Item -ItemType Directory -Path $privateDirectory -Force | Out-Null
    if ((Get-Item -LiteralPath $privateDirectory).Attributes -band [System.IO.FileAttributes]::ReparsePoint) { throw 'Private settings directory must not be a reparse point.' }
    foreach ($name in @('email.json', 'email.json.key')) {
        $candidate = Join-Path $privateDirectory $name
        if ((Test-Path -LiteralPath $candidate) -and ((Get-Item -LiteralPath $candidate).Attributes -band [System.IO.FileAttributes]::ReparsePoint)) { throw 'Private settings must be regular local files.' }
    }
    $identity = [System.Security.Principal.WindowsIdentity]::GetCurrent()
    $permissions = New-Object System.Security.AccessControl.DirectorySecurity
    $permissions.SetAccessRuleProtection($true, $false)
    $permissions.SetOwner($identity.User)
    $rule = [System.Security.AccessControl.FileSystemAccessRule]::new($identity.User, [System.Security.AccessControl.FileSystemRights]::FullControl, [System.Security.AccessControl.InheritanceFlags]'ContainerInherit,ObjectInherit', [System.Security.AccessControl.PropagationFlags]::None, [System.Security.AccessControl.AccessControlType]::Allow)
    $permissions.AddAccessRule($rule)
    Set-Acl -LiteralPath $privateDirectory -AclObject $permissions
    $credential = Get-Credential -UserName 'yourname@gmail.com' -Message 'Pillar local Gmail signup sender: enter your Gmail address and Google App Password. No test email will be sent.'
    if ($null -eq $credential) { Write-Host 'Cancelled. No settings were changed.'; exit 0 }
    $payload = @{ address = $credential.UserName; appPassword = $credential.GetNetworkCredential().Password } | ConvertTo-Json -Compress
    $start = New-Object System.Diagnostics.ProcessStartInfo
    $start.FileName = (Get-Command node.exe -ErrorAction Stop).Source
    $start.Arguments = '"' + (Join-Path $PSScriptRoot 'configure-platform-email.mjs') + '"'
    $start.WorkingDirectory = $PSScriptRoot
    $start.UseShellExecute = $false
    $start.CreateNoWindow = $true
    $start.RedirectStandardInput = $true
    $start.RedirectStandardOutput = $true
    $start.RedirectStandardError = $true
    $process = New-Object System.Diagnostics.Process
    $process.StartInfo = $start
    [void]$process.Start()
    $process.StandardInput.WriteLine($payload)
    $process.StandardInput.Close()
    $output = $process.StandardOutput.ReadToEnd()
    $ignoredError = $process.StandardError.ReadToEnd()
    $process.WaitForExit()
    if ($process.ExitCode -ne 0) { throw 'Gmail settings were not saved. Check your Gmail address, Google App Password and private file/key permissions.' }
    $result = $output | ConvertFrom-Json
    if (-not $result.ok) { throw 'Could not confirm saving Gmail settings.' }
    Write-Host ('Saved encrypted Gmail settings: ' + $result.file)
    Write-Host 'No email was sent. Stop the running local Pillar app, then start it with npm.cmd start.'
    if (-not $result.hasWhatsApp) { Write-Host 'WhatsApp OTP settings are not in this startup file. Complete them in Super Admin > Signup Delivery before enabling registration.' }
    if ($result.dashboardOverrides) { Write-Host 'Saved dashboard settings take priority. An explicitly disabled dashboard connection remains disabled; this wizard does not enable it.' }
} catch {
    Write-Host 'Setup could not complete. Check local startup overrides, Windows file permissions and your Gmail credentials. Existing accounts and dashboard settings were not changed.'
    exit 1
} finally {
    $credential = $null
    $payload = $null
    if ($null -ne $process) { $process.Dispose() }
}
