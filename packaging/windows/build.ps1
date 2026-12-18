#Requires -Version 7.2
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$PortableZip,
    [Parameter(Mandatory)][string]$OutputDir,
    [string]$Compiler = "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe",
    [string]$Bootstrapper
)
$ErrorActionPreference = 'Stop'
if (!$IsWindows) { throw 'Build on Windows with Inno Setup 6.3+ and Python 3.12+.' }
$Compiler = (Resolve-Path -LiteralPath $Compiler).ProviderPath
$PortableZip = (Resolve-Path -LiteralPath $PortableZip).ProviderPath
if ((Get-Content -LiteralPath "$PortableZip.sha256" -Raw).Trim() -ne "$((Get-FileHash -LiteralPath $PortableZip).Hash)  $(Split-Path -Leaf $PortableZip)") {
    throw 'Portable ZIP checksum mismatch.'
}
$out = (New-Item -ItemType Directory -Force -Path $OutputDir).FullName
$stage = (New-Item -ItemType Directory -Path (Join-Path $out ([guid]::NewGuid().ToString('N')))).FullName
try {
    $payload = Join-Path $stage 'payload'
    Expand-Archive -LiteralPath $PortableZip -DestinationPath $payload
    python -B "$PSScriptRoot\..\..\scripts\verify_windows_package.py" $payload --flavor personal-only
    if ($LASTEXITCODE) { throw 'Portable payload verification failed.' }

    $manifest = Get-Content -LiteralPath "$payload\manifest.json" -Raw | ConvertFrom-Json
    if ($manifest.version -ne '0.1.0-beta.5' -or ($env:GITHUB_SHA -and $manifest.sourceBaseRevision -ne $env:GITHUB_SHA)) {
        throw 'The portable app does not match the expected version and source revision.'
    }

    if (!$Bootstrapper) {
        $Bootstrapper = Join-Path $stage 'MicrosoftEdgeWebview2Setup.exe'
        Invoke-WebRequest -Uri 'https://go.microsoft.com/fwlink/p/?LinkId=2124703' -OutFile $Bootstrapper -MaximumRetryCount 2
    }
    $Bootstrapper = (Resolve-Path -LiteralPath $Bootstrapper).ProviderPath
    $signature = Get-AuthenticodeSignature -LiteralPath $Bootstrapper
    if ($signature.Status -ne 'Valid' -or
        $signature.SignerCertificate.Subject -notmatch '(^|, )CN=Microsoft Corporation(,|$)' -or
        (Get-Item -LiteralPath $Bootstrapper).VersionInfo.OriginalFilename -ne 'MicrosoftEdgeUpdateSetup.exe') {
        throw 'Expected a valid Microsoft-signed WebView2 Evergreen bootstrapper.'
    }
    Write-Host "Verified Microsoft bootstrapper SHA-256 $((Get-FileHash -LiteralPath $Bootstrapper).Hash)"
    & $Compiler '/Q' "/DPayload=$payload" "/DBootstrapper=$Bootstrapper" "/O$stage" "$PSScriptRoot\setup.iss"
    if ($LASTEXITCODE) { throw "Inno Setup compiler failed with exit code $LASTEXITCODE." }
    $name = 'TGOL-Setup.exe'
    $digest = (Get-FileHash -LiteralPath "$stage\$name").Hash.ToLowerInvariant()
    Copy-Item -LiteralPath "$stage\$name" -Destination "$out\$name"
    Set-Content -LiteralPath "$out\$name.sha256" -Value "$digest  $name" -Encoding ascii
    Write-Host "$digest  $name"
} finally {
    if ((Split-Path -Parent $stage) -eq $out -and (Split-Path -Leaf $stage) -match '^[0-9a-f]{32}$') {
        Remove-Item -LiteralPath $stage -Recurse -Force
    }
}
