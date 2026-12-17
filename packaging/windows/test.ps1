#Requires -Version 7.2
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$PortableZip,
    [Parameter(Mandatory)][string]$Setup,
    [string]$Compiler = "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe"
)
$ErrorActionPreference = 'Stop'
if (!$IsWindows -or $env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or
    !$env:RUNNER_TEMP -or $env:GR8R_SANDBOX) {
    throw 'Requires a disposable GitHub-hosted Windows runner and its empty default profile.'
}
$Setup = (Resolve-Path -LiteralPath $Setup).ProviderPath
$PortableZip = (Resolve-Path -LiteralPath $PortableZip).ProviderPath
$program = Join-Path $env:LOCALAPPDATA 'Programs\TGOL'
$workspace = Join-Path $env:LOCALAPPDATA 'Gr8r Studio'
$shortcut = Join-Path ([Environment]::GetFolderPath('Programs')) 'TGOL.lnk'
$registration = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\TGOL.Desktop_is1'
$exe = 'the game of life.exe'
foreach ($path in @($program, $workspace, $shortcut, $registration)) {
    if (Test-Path -LiteralPath $path) { throw "Refusing to test over an existing profile or installation ($path)." }
}
if (Get-Process -Name 'the game of life','Gr8r Studio' -ErrorAction SilentlyContinue) {
    throw 'Refusing to test with an existing TGOL process.'
}
if ((Get-FileHash -LiteralPath $PortableZip).Hash -ne 'a94bdadd59e90672ede8bbc2dfab74d2130223c0e57132f89fbd36cbe0e9e4ab') {
    throw 'Unexpected Windows portable ZIP.'
}
if ((Get-Content -LiteralPath "$Setup.sha256" -Raw).Trim() -ne "$((Get-FileHash -LiteralPath $Setup).Hash)  TGOL-Setup.exe") {
    throw 'Setup checksum mismatch.'
}
$stage = (New-Item -ItemType Directory -Path "$env:RUNNER_TEMP\tgol-$([guid]::NewGuid())").FullName
$portable = Join-Path $stage 'portable'
Expand-Archive -LiteralPath $PortableZip -DestinationPath $portable

function Invoke-Installer([string]$File, [string]$Phase, [switch]$ExpectFailure) {
    $log = Join-Path $stage "$Phase.log"
    $arguments = '/VERYSILENT','/SUPPRESSMSGBOXES','/NORESTART','/SP-',('/LOG="' + $log + '"')
    $p = Start-Process -FilePath $File -ArgumentList $arguments -WindowStyle Hidden -Wait -PassThru
    if (($p.ExitCode -eq 0) -eq [bool]$ExpectFailure) {
        if (Test-Path -LiteralPath $log) { Get-Content -LiteralPath $log -Tail 40 }
        throw "$Phase returned unexpected exit code $($p.ExitCode)."
    }
    if (!(Test-Path -LiteralPath $log)) { throw "Missing $Phase log." }
    Select-String -LiteralPath $log -SimpleMatch 'TGOL: WebView2' | ForEach-Object { Write-Host $_.Line }
}

function Assert-Uninstalled {
    for ($i = 0; $i -lt 100; $i++) {
        $left = @($registration, $shortcut, $program) | Where-Object { Test-Path -LiteralPath $_ }
        if (!$left) { return }
        Start-Sleep -Milliseconds 200
    }
    throw "Unexpected installation leftovers: $left"
}

function Install-AndCheck([string]$Phase) {
    Invoke-Installer $Setup $Phase
    $entry = Get-ItemProperty -LiteralPath $registration
    if ($entry.DisplayVersion -ne '0.1.0-beta.4' -or $entry.UninstallString.Trim('"') -ne "$program\unins000.exe") {
        throw 'Wrong version or uninstall registration.'
    }
    foreach ($file in Get-ChildItem -LiteralPath $portable -File -Recurse) {
        $dest = Join-Path $program ([IO.Path]::GetRelativePath($portable, $file.FullName))
        if ((Get-FileHash -LiteralPath $file.FullName).Hash -ne (Get-FileHash -LiteralPath $dest).Hash) {
            throw "Installed file mismatch: $dest"
        }
    }
    $link = (New-Object -ComObject WScript.Shell).CreateShortcut($shortcut)
    if ($link.TargetPath -ne "$program\$exe" -or $link.WorkingDirectory -ne $program -or $link.Arguments) {
        throw 'Bad Start menu shortcut.'
    }
    Write-Host "PASS $Phase verified registration, Start menu target and all installed payload hashes."
}

function Test-Workspace([string]$Launch, [string]$Mode) {
    # ShellExecute the actual .lnk on installed launches. Keep WebView2 debugging loopback-only.
    $socket = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 0)
    $socket.Start()
    $port = $socket.LocalEndpoint.Port
    $socket.Stop()
    $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = "--remote-debugging-address=127.0.0.1 --remote-debugging-port=$port --no-proxy-server --disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows"
    Start-Process -FilePath $Launch -WindowStyle Hidden
    try {
        python -B "$PSScriptRoot\workspace.py" $port $Mode
        if ($LASTEXITCODE) { throw "Workspace UI check failed: $Mode" }
        $process = Get-Process -Name 'the game of life'
        $expected = if ($Launch -eq $shortcut) { "$program\$exe" } else { "$portable\$exe" }
        if ($process.Count -ne 1 -or $process.Path -ne $expected) { throw 'Unexpected running application.' }
        Write-Host "PASS launch via $Launch"
    } finally {
        Remove-Item Env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS -ErrorAction SilentlyContinue
        foreach ($app in Get-Process -Name 'the game of life' -ErrorAction SilentlyContinue) {
            if ($app.Path -in @("$program\$exe", "$portable\$exe")) {
                [void]$app.CloseMainWindow()
                if (!$app.WaitForExit(5000)) { $app.Kill(); $app.WaitForExit() }
            }
        }
        # Let the shared WebView2 browser process release its profile before the next launch.
        Start-Sleep -Seconds 2
    }
}

# Simulate a missing runtime and a failed Microsoft download without touching EdgeUpdate.
# This extra installer is built in temporary storage only and must never be distributed.
$mock = Join-Path $stage 'MicrosoftEdgeWebview2Setup.exe'
Set-Content -LiteralPath "$stage\mock.cs" -Value @'
class Mock {
    static int Main(string[] args) {
        return args.Length == 2 && args[0] == "/silent" && args[1] == "/install" ? 73 : 74;
    }
}
'@
& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:winexe "/out:$mock" "$stage\mock.cs"
if ($LASTEXITCODE) { throw 'Could not build the prerequisite failure fixture.' }
& $Compiler '/Q' "/DPayload=$portable" "/DBootstrapper=$mock" '/DRuntimeKey=Software\TGOL\MissingRuntimeFixture' "/O$stage" "$PSScriptRoot\setup.iss"
if ($LASTEXITCODE) { throw 'Could not compile the prerequisite fixture.' }
Invoke-Installer "$stage\TGOL-Setup.exe" 'missing' -ExpectFailure
$log = Get-Content -LiteralPath "$stage\missing.log" -Raw
if (!$log.Contains('TGOL: WebView2 installer returned 73.') -or !$log.Contains('TGOL: WebView2 unavailable after setup.')) {
    throw 'Expected a bootstrapper invocation and a failed post-install runtime check.'
}
Assert-Uninstalled
Write-Host 'PASS simulated missing runtime / failed download leaves no installation.'

# First install also provisions WebView2 if this runner does not already have it.
Install-AndCheck 'fresh'
Invoke-Installer "$program\unins000.exe" 'clean-uninstall'
Assert-Uninstalled
if (Test-Path -LiteralPath $workspace) { throw 'Silent install or uninstall created a workspace.' }

Test-Workspace "$portable\$exe" 'create'
$db = Join-Path $workspace 'workspace.sqlite'
foreach ($phase in 'portable-to-setup','reinstall') {
    $before = (Get-FileHash -LiteralPath $db).Hash
    Install-AndCheck $phase
    if ((Get-FileHash -LiteralPath $db).Hash -ne $before) { throw "$phase modified workspace bytes." }
    Test-Workspace $shortcut 'read'
}
$before = (Get-FileHash -LiteralPath $db).Hash
Invoke-Installer "$program\unins000.exe" 'uninstall'
Assert-Uninstalled
if ((Get-FileHash -LiteralPath $db).Hash -ne $before) { throw 'Uninstall modified workspace bytes.' }
Test-Workspace "$portable\$exe" 'read'
Write-Host 'PASS portable task survived install, shortcut launches, reinstall, uninstall and return to portable.'
