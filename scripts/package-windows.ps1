[CmdletBinding()]
param(
 [Parameter(Mandatory=$true)][string]$OutputDirectory,
 [Parameter(Mandatory=$true)][string]$WebView2SdkDirectory,
 [string]$RepoRoot = (Split-Path -Parent $PSScriptRoot),
 [string]$NativeSourceDirectory,
 [switch]$SharingFixture,
 [string]$Compiler = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
)
$ErrorActionPreference='Stop'
if($env:OS -ne 'Windows_NT'){throw 'Windows is required.'}
$repo=(Resolve-Path -LiteralPath $RepoRoot).ProviderPath
if($env:VITE_TGOL_SHARED_SERVICE_URL){throw 'This beta packager does not accept a managed sharing service.'}
foreach($dotenv in @('.env','.env.local','.env.production','.env.production.local')){
 if(Test-Path -LiteralPath (Join-Path $repo $dotenv)){throw "Release build requires a clean environment without $dotenv"}
}
$flavor=if($SharingFixture){'personal-with-optional-shared-projects'}else{'personal-only'}
$sdk=(Resolve-Path -LiteralPath $WebView2SdkDirectory).ProviderPath
if(!$NativeSourceDirectory){$NativeSourceDirectory=Join-Path $repo 'native/windows'}
$native=(Resolve-Path -LiteralPath $NativeSourceDirectory).ProviderPath
$csc=(Resolve-Path -LiteralPath $Compiler).ProviderPath
$out=$ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutputDirectory)
$parent=Split-Path -Parent $out
if((Test-Path -LiteralPath $out) -or !(Test-Path -LiteralPath $parent -PathType Container)){throw 'Choose a new output directory whose parent already exists.'}
if($out.Equals($repo,[StringComparison]::OrdinalIgnoreCase) -or $out.StartsWith($repo.TrimEnd('\')+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'Choose an output outside the checkout.'}
$sdkVersion='1.0.4370.26'
$locked=[ordered]@{
 'lib\net462\Microsoft.Web.WebView2.Core.dll'='43319ABB99F77A74CC7E05C987E8E3DC9029BFD95BB2BBB9EEF61C4976998313'
 'lib\net462\Microsoft.Web.WebView2.WinForms.dll'='AD7FA76950F997368C17E8CC83CBAA2E75F8F9B4E66AD793CED7DB82CB66CAEC'
 'runtimes\win-x64\native\WebView2Loader.dll'='37996D81F0F3A13E93549F74F722FCE25D70B00E93E4A470C34B75D7231BFD1D'
}
foreach($rel in $locked.Keys){
 if((Get-FileHash -LiteralPath (Join-Path $sdk $rel) -Algorithm SHA256).Hash -ne $locked[$rel]){throw "Incorrect WebView2 $sdkVersion x64 input: $rel"}
}
$inputs=[ordered]@{'Studio.cs'=(Join-Path $native 'Studio.cs'); 'LocalStore.cs'=(Join-Path $native 'LocalStore.cs'); 'TGOL.ico'=(Join-Path $native 'TGOL.ico'); 'package-lock.json'=(Join-Path $repo 'package-lock.json'); 'Upstream-LICENSE.txt'=(Join-Path $repo 'Upstream-LICENSE.txt')}
$inputHashes=@($inputs.Keys | ForEach-Object {[ordered]@{path=$_;sha256=(Get-FileHash -LiteralPath $inputs[$_] -Algorithm SHA256).Hash}})
$upstreamLicenseCommit='b432d9e660c9e2431d7189985fc0c64df5616ea1'
$upstreamLicenseHash='0B5C4BE6653427FE4BDD50FC6F2B42E15439047D4D4F0AD441B1D51F02DAE790'
if(($inputHashes | Where-Object path -eq 'Upstream-LICENSE.txt').sha256 -ne $upstreamLicenseHash){
 throw 'Upstream license notice does not match the pinned Gr8r Studio license.'
}
function Get-WebSourceIdentity {
 $paths=[Collections.Generic.List[string]]::new()
 foreach($folder in @('src','public')){
  $dir=Get-Item -LiteralPath (Join-Path $repo $folder) -Force
  if(!$dir.PSIsContainer -or ($dir.Attributes -band [IO.FileAttributes]::ReparsePoint)){throw "Invalid web input directory: $folder"}
  foreach($item in Get-ChildItem -LiteralPath $dir.FullName -Force -Recurse){
   if($item.Attributes -band [IO.FileAttributes]::ReparsePoint){throw "Web build inputs cannot include links: $folder"}
   if(!$item.PSIsContainer){$paths.Add($item.FullName.Substring($repo.Length+1).Replace('\','/'))}
  }
 }
 foreach($rel in @('index.html','vite.config.js','package.json','package-lock.json','.nvmrc')){$paths.Add($rel)}
 $paths.Sort([StringComparer]::Ordinal)
 $lines=@($paths | ForEach-Object {
  $item=Get-Item -LiteralPath (Join-Path $repo $_) -Force
  if($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)){throw "Invalid web input: $_"}
  $_+' '+(Get-FileHash -LiteralPath $item.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
 })
 $lf=[string][char]10
 $bytes=[Text.Encoding]::UTF8.GetBytes(($lines -join $lf)+$lf)
 $digest=[Security.Cryptography.SHA256]::Create()
 try { $hex=[BitConverter]::ToString($digest.ComputeHash($bytes)).Replace('-','') }
 finally { $digest.Dispose() }
 return [ordered]@{sha256=$hex;fileCount=$paths.Count;method='SHA-256 of UTF-8 LF-terminated lines: ordinal relative/path, space, lowercase per-file SHA-256'}
}
foreach($rel in @('src/core/shared-workspace.js','src/pages/shared-projects.js','server/local-server.mjs')){
 if(!(Test-Path -LiteralPath (Join-Path $repo $rel) -PathType Leaf)){throw "Windows shared-project source missing: $rel"}
}
$baseRevision=$null
$git=Get-Command git -ErrorAction SilentlyContinue
if($git -and (Test-Path -LiteralPath (Join-Path $repo '.git'))){
 $baseRevision=(& $git.Source -C $repo rev-parse --verify HEAD)
 if($LASTEXITCODE){throw 'Could not establish source revision.'}
}
$webSource=Get-WebSourceIdentity
$nodeLock=Get-Content -Raw -LiteralPath $inputs['package-lock.json']|ConvertFrom-Json -AsHashtable
$version=(Get-Content -Raw -LiteralPath (Join-Path $repo 'package.json')|ConvertFrom-Json).version
if(!$version -or $version -ne $nodeLock.version -or $version -ne $nodeLock.packages[''].version){throw 'Package and lockfile versions disagree.'}
$lucideDir=Join-Path $repo 'node_modules\lucide'
$lucidePackage=Get-Content -Raw -LiteralPath (Join-Path $lucideDir 'package.json')|ConvertFrom-Json
$lucideLicense=Get-Item -LiteralPath (Join-Path $lucideDir 'LICENSE') -ErrorAction Stop
if($lucidePackage.name -ne 'lucide' -or !$nodeLock.packages.'node_modules/lucide'.version -or
   $lucidePackage.version -ne $nodeLock.packages.'node_modules/lucide'.version -or $lucideLicense.PSIsContainer -or
   $lucideLicense.Length -lt 100 -or $lucideLicense.Length -gt 1048576 -or
   [String]::IsNullOrWhiteSpace([IO.File]::ReadAllText($lucideLicense.FullName))){
 throw 'Installed Lucide version/license does not match the locked build. Run npm ci; no files were published.'
}
$stage=Join-Path $parent ('.tgol-build-'+[Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $stage|Out-Null
try{
 foreach($rel in $locked.Keys){Copy-Item -LiteralPath (Join-Path $sdk $rel) -Destination $stage}
 foreach($notice in @('LICENSE.txt','NOTICE.txt')){Copy-Item -LiteralPath (Join-Path $sdk $notice) -Destination (Join-Path $stage ('WebView2-'+$notice))}
 Copy-Item -LiteralPath $lucideLicense.FullName -Destination (Join-Path $stage 'Lucide-LICENSE.txt')
 Copy-Item -LiteralPath $inputs['Upstream-LICENSE.txt'] -Destination (Join-Path $stage 'Upstream-LICENSE.txt')
 $npm=(Get-Command npm.cmd -CommandType Application|Select-Object -First 1).Source
 $node=(Get-Command node.exe -CommandType Application|Select-Object -First 1).Source
 $nodeVersion=(& $node --version).Trim()
 $npmVersion=(& $npm --version).Trim()
 $previousSharing=$env:VITE_TGOL_ENABLE_SHARING
 $env:VITE_TGOL_ENABLE_SHARING=if($SharingFixture){'true'}else{'false'}
 Push-Location -LiteralPath $repo
 try{
  # The runner avoids writing a temporary Vite config bundle into node_modules.
  & $npm run build -- --configLoader runner --outDir (Join-Path $stage 'dist')
  if($LASTEXITCODE -ne 0){throw 'Frontend build failed.'}
 }finally{
  Pop-Location
  $env:VITE_TGOL_ENABLE_SHARING=$previousSharing
 }
 $dist=Join-Path $stage 'dist'
 $index=Join-Path $dist 'index.html'
 if(!(Test-Path -LiteralPath $index -PathType Leaf)){throw 'Missing build entry point.'}
 $html=Get-Content -Raw -LiteralPath $index
 $links=@([regex]::Matches($html,'(?:src|href)="/(assets/[^"]+)"')|ForEach-Object {$_.Groups[1].Value})
 if(!$links.Count){throw 'Built entry point contains no assets.'}
 foreach($rel in $links){if(!(Test-Path -LiteralPath (Join-Path $dist $rel) -PathType Leaf)){throw "Missing build asset: $rel"}}
 $exe=Join-Path $stage 'the game of life.exe'
 $argsCsc=@('/nologo','/target:winexe','/platform:x64','/optimize+',"/out:$exe",('/win32icon:'+$inputs['TGOL.ico']),
  '/reference:System.Drawing.dll','/reference:System.Windows.Forms.dll','/reference:System.Web.Extensions.dll',
  ('/reference:'+(Join-Path $stage 'Microsoft.Web.WebView2.Core.dll')),('/reference:'+(Join-Path $stage 'Microsoft.Web.WebView2.WinForms.dll')),
  $inputs['Studio.cs'],$inputs['LocalStore.cs'])
 & $csc @argsCsc
 if($LASTEXITCODE -ne 0 -or !(Test-Path -LiteralPath $exe -PathType Leaf)){throw 'Native build failed.'}
 if((Get-WebSourceIdentity).sha256 -ne $webSource.sha256){throw 'Web sources changed during the build. Retry with a stable snapshot.'}
 foreach($input in $inputHashes){
  if((Get-FileHash -LiteralPath $inputs[$input.path] -Algorithm SHA256).Hash -ne $input.sha256){throw "Native input changed during build: $($input.path)"}
 }
 $files=@(Get-ChildItem -LiteralPath $stage -File -Recurse|Sort-Object FullName|ForEach-Object {
  [ordered]@{path=$_.FullName.Substring($stage.Length+1).Replace('\','/');bytes=$_.Length;sha256=(Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash}
 })
 $manifest=[ordered]@{schemaVersion=1;app='the game of life';platform='windows-x64';version=$version;flavor=$flavor;sourceBaseRevision=$baseRevision;node=$nodeVersion;npm=$npmVersion;webView2Sdk=$sdkVersion;
  compilerSha256=(Get-FileHash -LiteralPath $csc -Algorithm SHA256).Hash;inputs=$inputHashes;
  webSource=$webSource;lucideVersion=$lucidePackage.version;upstreamLicenseCommit=$upstreamLicenseCommit;files=$files}
 $manifest|ConvertTo-Json -Depth 6|Set-Content -LiteralPath (Join-Path $stage 'manifest.json') -Encoding UTF8
 if(Test-Path -LiteralPath $out){throw 'Output path appeared during build. Refusing to overwrite it.'}
 [IO.Directory]::Move($stage,$out)
 Write-Output "Built $out"
}catch{throw "$($_.Exception.Message) Incomplete isolated output retained at $stage."}
