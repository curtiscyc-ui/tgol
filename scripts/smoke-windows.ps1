[CmdletBinding()]
param(
 [Parameter(Mandatory=$true)][string]$PackageDirectory,
 [string]$Compiler="$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
)
$ErrorActionPreference='Stop'
if($env:OS -ne 'Windows_NT'){throw 'Windows is required.'}
$package=(Resolve-Path -LiteralPath $PackageDirectory).ProviderPath
$fixtures=Join-Path $PSScriptRoot 'smoke-fixtures'
$csc=(Resolve-Path -LiteralPath $Compiler).ProviderPath
$name='TGOLSmoke-'+[Guid]::NewGuid().ToString('N')
$stage=Join-Path ([IO.Path]::GetTempPath()) $name
$profile=Join-Path $stage 'TestData'
$dist=Join-Path $stage 'dist'
$exe=Join-Path $stage "$name.exe"
$reader=Join-Path $stage 'ReadSqlite.exe'
$db=Join-Path $profile 'workspace.sqlite'
$school=Join-Path $profile 'school.json'
if(Get-Process -Name 'Gr8r Studio' -ErrorAction SilentlyContinue){throw 'Close the legacy Gr8r Studio window before running a native smoke test.'}
New-Item -ItemType Directory -Path $profile,$dist|Out-Null
Copy-Item -LiteralPath (Join-Path $package 'the game of life.exe') -Destination $exe
foreach($dll in @('Microsoft.Web.WebView2.Core.dll','Microsoft.Web.WebView2.WinForms.dll','WebView2Loader.dll')){
 Copy-Item -LiteralPath (Join-Path $package $dll) -Destination $stage
}
Copy-Item -LiteralPath (Join-Path $fixtures 'index.html') -Destination (Join-Path $dist 'index.html')
& $csc /nologo /platform:x64 "/out:$reader" (Join-Path $fixtures 'ReadSqlite.cs')
if($LASTEXITCODE){throw 'Could not compile the read-only SQLite fixture.'}
$one='[["2026-12-16","10:00","11:00","Synthetic fixture"]]'; $enc=[Text.UTF8Encoding]::new($false)
[IO.File]::WriteAllText($school,$one,$enc)
$start=[Diagnostics.ProcessStartInfo]::new()
$start.FileName=$exe
$start.WorkingDirectory=$stage
$start.UseShellExecute=$false
$start.WindowStyle=[Diagnostics.ProcessWindowStyle]::Hidden
$start.EnvironmentVariables['GR8R_SANDBOX']='1'
$start.EnvironmentVariables['WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS']='--disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows'
$proc=[Diagnostics.Process]::Start($start)
function Assert-Trace([int[]]$expected) {
 $deadline=[DateTime]::UtcNow.AddSeconds(30)
 while([DateTime]::UtcNow -lt $deadline){
  if($proc.HasExited){throw "Native smoke process exited early with code $($proc.ExitCode)."}
  if(Test-Path -LiteralPath $db -PathType Leaf){
   $raw=& $reader $db
   if($raw){
    try{$payload=$raw|ConvertFrom-Json}catch{$payload=$null}
    if($payload -and $payload.data.ws.name -eq 'Synthetic workspace' -and (($payload.trace -join ',') -eq ($expected -join ','))){return}
   }
  }
  Start-Sleep -Milliseconds 150
 }
 throw "Timed out waiting for SQLite trace [$($expected -join ',')] in $stage."
}
try{
 Assert-Trace @(1)
 Remove-Item -LiteralPath $school
 Assert-Trace @(1,0)
 [IO.File]::WriteAllText($school,$one,$enc)
 Assert-Trace @(1,0,1)
 if(Test-Path -LiteralPath (Join-Path $profile 'startup.log')){throw 'Native startup created a private appointment log.'}
 Write-Output "PASS native bridge and SQLite writes; timetable load/delete/reappear; no startup log. Fixtures: $stage"
}finally{
 if(!$proc.HasExited){
  [void]$proc.CloseMainWindow()
  if(!$proc.WaitForExit(3000)){Stop-Process -InputObject $proc}
 }
 $proc.Dispose()
}
