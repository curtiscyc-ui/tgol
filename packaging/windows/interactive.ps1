# Run after test.ps1 on the same disposable Windows runner.
#Requires -Version 7.2
param([Parameter(Mandatory)][string]$PortableZip, [Parameter(Mandatory)][string]$Setup)
$ErrorActionPreference = 'Stop'
if (!$IsWindows -or $env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:GR8R_SANDBOX) {
    throw 'Interactive QA requires a disposable GitHub-hosted Windows runner.'
}
$Setup = (Resolve-Path -LiteralPath $Setup).ProviderPath
$PortableZip = (Resolve-Path -LiteralPath $PortableZip).ProviderPath
$folder = Join-Path $env:LOCALAPPDATA 'Programs\TGOL'
$exe = 'the game of life.exe'
$shortcut = Join-Path ([Environment]::GetFolderPath('Programs')) 'TGOL.lnk'
$registration = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\TGOL.Desktop_is1'
if ((Test-Path -LiteralPath $folder) -or (Test-Path -LiteralPath $shortcut) -or
    (Test-Path -LiteralPath $registration) -or (Get-Process -Name 'the game of life','Gr8r Studio' -ErrorAction SilentlyContinue)) {
    throw 'Unexpected installed or running copy of TGOL.'
}
if ((Get-Content -LiteralPath "$PortableZip.sha256" -Raw).Trim() -ne "$((Get-FileHash -LiteralPath $PortableZip).Hash)  $(Split-Path -Leaf $PortableZip)" -or
    (Get-Content -LiteralPath "$Setup.sha256" -Raw).Trim() -ne "$((Get-FileHash -LiteralPath $Setup).Hash)  TGOL-Setup.exe") {
    throw 'Input hashes do not match.'
}
$zip = [IO.Compression.ZipFile]::OpenRead($PortableZip)
try { $expected = (Get-FileHash -InputStream $zip.GetEntry($exe).Open()).Hash } finally { $zip.Dispose() }

Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class WizardProbe {
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern IntPtr FindWindow(string cls, string name);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder text, int size);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern IntPtr SendMessageTimeout(IntPtr h, uint msg, IntPtr size, StringBuilder text, uint flags, uint timeout, out IntPtr result);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsWindowEnabled(IntPtr h);
    [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint msg, IntPtr wp, IntPtr lp);
    delegate bool Visitor(IntPtr h, IntPtr param);
    [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr h, Visitor callback, IntPtr param);
    public static bool Click(string caption) {
        var form = FindWindow("TWizardForm", null);
        var text = new StringBuilder(128);
        if (form == IntPtr.Zero || GetWindowText(form, text, 128) == 0 || !text.ToString().StartsWith("Setup - TGOL")) return false;
        bool clicked = false;
        EnumChildWindows(form, (h, p) => {
            if (!IsWindowVisible(h) || !IsWindowEnabled(h)) return true;
            IntPtr result;
            text.Clear();
            SendMessageTimeout(h, 13, (IntPtr)128, text, 2, 500, out result); // WM_GETTEXT
            if (text.ToString().Replace("&", "") == caption)
                clicked = PostMessage(h, 0x00F5, IntPtr.Zero, IntPtr.Zero); // BM_CLICK
            return !clicked;
        }, IntPtr.Zero);
        return clicked;
    }
}
'@

# This check needs the actual interactive wizard on the runner's desktop.
$wizard = Start-Process -FilePath $Setup -ArgumentList '/SP-','/NORESTART' -WindowStyle Normal -PassThru
foreach ($caption in 'Install','Finish') {
    $deadline = [DateTime]::UtcNow.AddSeconds(45)
    while (![WizardProbe]::Click($caption)) {
        if ($wizard.HasExited -or [DateTime]::UtcNow -gt $deadline) { throw "Could not activate $caption." }
        Start-Sleep -Milliseconds 200
    }
    Write-Host "PASS activated $caption in TGOL Setup."
}
if (!$wizard.WaitForExit(30000) -or $wizard.ExitCode) { throw 'Interactive Setup did not finish successfully.' }
$deadline = [DateTime]::UtcNow.AddSeconds(30)
do {
    Start-Sleep -Milliseconds 300
    $app = Get-Process -Name 'the game of life' -ErrorAction SilentlyContinue
    if ([DateTime]::UtcNow -gt $deadline) { throw 'Finish did not open TGOL.' }
} until ($app -and $app.MainWindowHandle -and $app.MainWindowTitle -eq 'the game of life')
if ($app.Path -ne "$folder\$exe" -or (Get-FileHash -LiteralPath $app.Path).Hash -ne $expected) {
    throw 'Finish launched the wrong application.'
}
Write-Host 'PASS Finish opened a TGOL window from the exact Beta 5 executable.'
[void]$app.CloseMainWindow()
if (!$app.WaitForExit(10000)) { throw 'TGOL did not close.' }
$uninstall = Start-Process -FilePath "$folder\unins000.exe" -ArgumentList '/VERYSILENT','/SUPPRESSMSGBOXES','/NORESTART' -WindowStyle Hidden -Wait -PassThru
if ($uninstall.ExitCode) { throw 'Interactive test cleanup failed.' }
