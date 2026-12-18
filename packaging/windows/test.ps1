#Requires -Version 7.2
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$PortableZip,
    [Parameter(Mandatory)][string]$Setup,
    [Parameter(Mandatory)][string]$PreviousZip,
    [Parameter(Mandatory)][string]$PreviousSetup,
    [string]$Compiler = "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe"
)
$ErrorActionPreference = 'Stop'
if (!$IsWindows -or $env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or
    !$env:RUNNER_TEMP -or $env:GR8R_SANDBOX) {
    throw 'Requires a disposable GitHub-hosted Windows runner and its empty default profile.'
}
$Setup = (Resolve-Path -LiteralPath $Setup).ProviderPath
$PortableZip = (Resolve-Path -LiteralPath $PortableZip).ProviderPath
$PreviousZip = (Resolve-Path -LiteralPath $PreviousZip).ProviderPath
$PreviousSetup = (Resolve-Path -LiteralPath $PreviousSetup).ProviderPath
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
if ((Get-FileHash -LiteralPath $PreviousZip).Hash -ne 'a94bdadd59e90672ede8bbc2dfab74d2130223c0e57132f89fbd36cbe0e9e4ab' -or
    (Get-FileHash -LiteralPath $PreviousSetup).Hash -ne '645d92e6a2240a32be6cc0b1065d06a3cf5ce5f151936e14ce7e11565d7acc6f') {
    throw 'Expected the original Beta 4 Windows portable and Setup packages.'
}
if ((Get-Content -LiteralPath "$PortableZip.sha256" -Raw).Trim() -ne "$((Get-FileHash -LiteralPath $PortableZip).Hash)  $(Split-Path -Leaf $PortableZip)") {
    throw 'Unexpected Windows portable ZIP.'
}
if ((Get-Content -LiteralPath "$Setup.sha256" -Raw).Trim() -ne "$((Get-FileHash -LiteralPath $Setup).Hash)  TGOL-Setup.exe") {
    throw 'Setup checksum mismatch.'
}
$stage = (New-Item -ItemType Directory -Path "$env:RUNNER_TEMP\tgol-$([guid]::NewGuid())").FullName
$previous = Join-Path $stage 'previous'
Expand-Archive -LiteralPath $PreviousZip -DestinationPath $previous
$portable = Join-Path $stage 'portable'
Expand-Archive -LiteralPath $PortableZip -DestinationPath $portable

# Find the top-level WinForms window even on a hidden, non-interactive CI desktop.
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class TGOLWindow {
    [DllImport("user32.dll", CharSet=CharSet.Unicode)]
    private static extern IntPtr FindWindow(string className, string windowName);
    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr window, out uint pid);
    public static bool BelongsTo(uint expected) {
        uint actual;
        var window = FindWindow(null, "the game of life");
        return window != IntPtr.Zero && GetWindowThreadProcessId(window, out actual) != 0 && actual == expected;
    }
    [DllImport("user32.dll", CharSet=CharSet.Unicode)]
    private static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string type, string name);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)]
    private static extern IntPtr SendMessageTimeout(IntPtr hwnd, uint msg, IntPtr size,
        System.Text.StringBuilder text, uint flags, uint timeout, out IntPtr result);
    public static string StartupError(uint expected) {
        uint actual;
        var dialog = FindWindow("#32770", "the game of life");
        if (dialog == IntPtr.Zero || GetWindowThreadProcessId(dialog, out actual) == 0 || actual != expected)
            return "no TGOL error dialog";
        var item = IntPtr.Zero;
        while ((item = FindWindowEx(dialog, item, "Static", null)) != IntPtr.Zero) {
            var text = new System.Text.StringBuilder(512);
            IntPtr result;
            SendMessageTimeout(item, 13, (IntPtr)text.Capacity, text, 2, 500, out result);
            if (text.Length > 0) return text.ToString();
        }
        return "TGOL error dialog with no text";
    }
}
'@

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
    if ($entry.DisplayVersion -ne '0.1.0-beta.5' -or $entry.UninstallString.Trim('"') -ne "$program\unins000.exe") {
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
    # WebView2 150+ ignores environment overrides on elevated test runners.
    # https://github.com/MicrosoftEdge/WebView2Feedback/issues/5645
    if ($env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:GITHUB_ACTIONS -ne 'true' -or
        $exe -ne 'the game of life.exe' -or $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS) {
        throw 'Requires a disposable hosted runner with no browser argument overrides.'
    }
    $arguments = "--remote-debugging-address=127.0.0.1 --remote-debugging-port=$port --disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows"
    $keyPath = 'SOFTWARE\Policies\Microsoft\Edge\WebView2\AdditionalBrowserArguments'
    $policy = [Microsoft.Win32.Registry]::LocalMachine.OpenSubKey($keyPath, $true)
    $createdKey = !$policy
    if ($createdKey) { $policy = [Microsoft.Win32.Registry]::LocalMachine.CreateSubKey($keyPath) }
    $written = $false
    try {
        if ($policy.GetValueNames() -contains $exe) { throw 'A TGOL WebView2 policy already exists.' }
        $policy.SetValue($exe, $arguments, [Microsoft.Win32.RegistryValueKind]::String)
        $written = $true
        $start = [Diagnostics.ProcessStartInfo]::new($Launch)
        $start.UseShellExecute = ($Launch -eq $shortcut)
        $start.WorkingDirectory = if ($start.UseShellExecute) { $program } else { Split-Path -Parent $Launch }
        $start.WindowStyle = [Diagnostics.ProcessWindowStyle]::Hidden
        $launched = [Diagnostics.Process]::Start($start)
        python -B "$PSScriptRoot\workspace.py" $port $Mode
        if ($LASTEXITCODE) {
            if ($launched -and $launched.HasExited) { Write-Host "Launch exited $($launched.ExitCode)" }
            Write-Host "SQLite library=$(Test-Path "$env:WINDIR\System32\winsqlite3.dll") database=$(Test-Path "$workspace\workspace.sqlite") profile=$(Test-Path "$workspace\Profile")"
            foreach ($app in Get-Process -Name 'the game of life' -ErrorAction SilentlyContinue) {
                Write-Host "Window=$([TGOLWindow]::BelongsTo($app.Id)) $([TGOLWindow]::StartupError($app.Id))"
                $children = @(Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe' AND ParentProcessId=$($app.Id)")
                Write-Host "WebView2 children=$($children.Count) requested DevTools port inherited=$([bool]($children.CommandLine -like "*--remote-debugging-port=$port*"))"
            }
            throw "Workspace UI check failed: $Mode"
        }
        $process = Get-Process -Name 'the game of life'
        $expected = if ($Launch -eq $shortcut) { "$program\$exe" } else { $Launch }
        if ($process.Count -ne 1 -or $process.Path -ne $expected) { throw 'Unexpected running application.' }
        if (![TGOLWindow]::BelongsTo($process.Id)) { throw 'TGOL did not open its own top-level window.' }
        Write-Host "PASS top-level TGOL window via $Launch"
    } finally {
        if ($written -and $policy.GetValue($exe) -eq $arguments) { $policy.DeleteValue($exe) }
        $removeKey = $createdKey -and !$policy.ValueCount -and !$policy.SubKeyCount
        $policy.Dispose()
        if ($removeKey) { [Microsoft.Win32.Registry]::LocalMachine.DeleteSubKey($keyPath, $false) }
        foreach ($app in Get-Process -Name 'the game of life' -ErrorAction SilentlyContinue) {
            if ($app.Path -in @("$program\$exe", "$portable\$exe", "$previous\$exe")) {
                [void]$app.CloseMainWindow()
                if (!$app.WaitForExit(5000)) { $app.Kill(); $app.WaitForExit() }
            }
        }
        # Let the shared WebView2 browser process release its profile before the next launch.
        Start-Sleep -Seconds 2
    }
}

# Simulate failure and recovery without touching EdgeUpdate. Only a pre-created
# fixture key is writable by this mock. An absent key represents a failed download.
# This extra installer is built in temporary storage only and must never be distributed.
$fixtureKey = 'HKCU:\Software\TGOL-MissingRuntimeFixture'
if (Test-Path -LiteralPath $fixtureKey) { throw 'Runtime fixture key already exists.' }
$mock = Join-Path $stage 'MicrosoftEdgeWebview2Setup.exe'
Set-Content -LiteralPath "$stage\mock.cs" -Value @'
class Mock {
    static int Main(string[] args) {
        if (args.Length != 2 || args[0] != "/silent" || args[1] != "/install") return 74;
        using (var key = Microsoft.Win32.Registry.CurrentUser.OpenSubKey(@"Software\TGOL-MissingRuntimeFixture", true)) {
            if (key == null) return 73;
            key.SetValue("pv", "1.2.3.4");
            return 0;
        }
    }
}
'@
& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:winexe "/out:$mock" "$stage\mock.cs"
if ($LASTEXITCODE) { throw 'Could not build the prerequisite failure fixture.' }
& $Compiler '/Q' "/DPayload=$portable" "/DBootstrapper=$mock" '/DRuntimeKey=Software\TGOL-MissingRuntimeFixture' "/O$stage" "$PSScriptRoot\setup.iss"
if ($LASTEXITCODE) { throw 'Could not compile the prerequisite fixture.' }
Invoke-Installer "$stage\TGOL-Setup.exe" 'missing' -ExpectFailure
$log = Get-Content -LiteralPath "$stage\missing.log" -Raw
if (!$log.Contains('TGOL: WebView2 installer returned 73.') -or !$log.Contains('TGOL: WebView2 unavailable after setup.')) {
    throw 'Expected a bootstrapper invocation and a failed post-install runtime check.'
}
Assert-Uninstalled
Write-Host 'PASS simulated missing runtime / failed download leaves no installation.'

New-Item -Path $fixtureKey | Out-Null
try {
    New-ItemProperty -LiteralPath $fixtureKey -Name pv -PropertyType String -Value '0.0.0.0' | Out-Null
    Invoke-Installer "$stage\TGOL-Setup.exe" 'recovery'
    $log = Get-Content -LiteralPath "$stage\recovery.log" -Raw
    if (!$log.Contains('TGOL: WebView2 installer returned 0.') -or
        (Get-ItemPropertyValue -LiteralPath $fixtureKey -Name pv) -ne '1.2.3.4' -or
        !(Test-Path -LiteralPath "$program\$exe")) {
        throw 'Expected Setup to accept a valid runtime after the mock installation.'
    }
    Invoke-Installer "$program\unins000.exe" 'recovery-uninstall'
    Assert-Uninstalled
    Write-Host 'PASS simulated zero-version runtime triggers installation and successful recheck.'
} finally {
    Remove-Item -LiteralPath $fixtureKey
}

# First install also provisions WebView2 if this runner does not already have it.
Install-AndCheck 'fresh'
Invoke-Installer "$program\unins000.exe" 'clean-uninstall'
Assert-Uninstalled
if (Test-Path -LiteralPath $workspace) { throw 'Silent install or uninstall created a workspace.' }

Test-Workspace "$previous\$exe" 'create'
Invoke-Installer $PreviousSetup 'beta4'
if ((Get-ItemProperty -LiteralPath $registration).DisplayVersion -ne '0.1.0-beta.4') {
    throw 'Previous version was not installed.'
}
Test-Workspace $shortcut 'read'
$db = Join-Path $workspace 'workspace.sqlite'
foreach ($phase in 'upgrade-from-beta4','reinstall') {
    $before = (Get-FileHash -LiteralPath $db).Hash
    Install-AndCheck $phase
    if ((Get-FileHash -LiteralPath $db).Hash -ne $before) { throw "$phase modified workspace bytes." }
    $mode = if ($phase -eq 'reinstall') { 'persisted' } else { 'exercise' }
    Test-Workspace $shortcut $mode
}
$before = (Get-FileHash -LiteralPath $db).Hash
Invoke-Installer "$program\unins000.exe" 'uninstall'
Assert-Uninstalled
if ((Get-FileHash -LiteralPath $db).Hash -ne $before) { throw 'Uninstall modified workspace bytes.' }
Test-Workspace "$portable\$exe" 'persisted'
Write-Host 'PASS Beta 4 portable task survived upgrade, shortcut launches, reinstall, uninstall and return to portable.'
