[CmdletBinding()]
param(
 [Parameter(Mandatory=$true)][string]$WebView2SdkDirectory,
 [string]$ScratchDirectory = ([IO.Path]::GetTempPath()),
 [string]$Python = 'python',
 [switch]$SharingFixture
)
$ErrorActionPreference = 'Stop'
if($env:OS -ne 'Windows_NT'){throw 'The Windows release gate requires Windows.'}
$repo = Split-Path -Parent $PSScriptRoot
$scratch = (Resolve-Path -LiteralPath $ScratchDirectory).ProviderPath
$out = Join-Path $scratch ('TGOL-Release-Gate-'+[Guid]::NewGuid().ToString('N'))
function Invoke-Fixture([string]$Script, [string[]]$Arguments){
 & $Python -B (Join-Path $PSScriptRoot $Script) @Arguments
 if($LASTEXITCODE -ne 0){throw "Release gate failed: $Script (exit $LASTEXITCODE)."}
}
& (Join-Path $PSScriptRoot 'package-windows.ps1') -RepoRoot $repo -WebView2SdkDirectory $WebView2SdkDirectory -OutputDirectory $out -SharingFixture:$SharingFixture
$flavor=if($SharingFixture){'personal-with-optional-shared-projects'}else{'personal-only'}
Invoke-Fixture 'verify_windows_package.py' @($out,'--flavor',$flavor)
$offlineArgs=@($out)
if($SharingFixture){$offlineArgs+='--sharing-fixture'}
Invoke-Fixture 'smoke-windows-offline.py' $offlineArgs
if($SharingFixture){
 Invoke-Fixture 'smoke-multiplayer.py' @('--root',$repo,'--dist',(Join-Path $out 'dist'),'--shared-browser')
 Invoke-Fixture 'smoke-shared-rebase.py' @('--dist',(Join-Path $out 'dist'))
 Invoke-Fixture 'smoke-backup-scope.py' @('--dist',(Join-Path $out 'dist'))
}
Invoke-Fixture 'smoke-project-keyboard.py' @('--dist',(Join-Path $out 'dist'))
Invoke-Fixture 'smoke-study-grades.py' @('--dist',(Join-Path $out 'dist'))
Invoke-Fixture 'smoke-windows-accessibility.py' @('--package',$out)
Invoke-Fixture 'smoke-local-attachments.py' @($out)
Write-Output "PASS Windows release gate ($flavor): package integrity, native offline persistence, keyboard, study and attachments. Package: $out"
