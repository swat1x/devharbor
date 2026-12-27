# Run from the repository root after npm run package.
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
Set-Location -LiteralPath $root
$release = if ($env:DEVHARBOR_OUT) { $env:DEVHARBOR_OUT } else { 'release' }
$appDir = (Resolve-Path -LiteralPath (Join-Path $release 'DevHarbor-win32-x64')).Path
$version = (Get-Content -Raw -LiteralPath '.\package.json' | ConvertFrom-Json).version
if ($version -notmatch '^\d+\.\d+\.\d+$' -or !(Test-Path -LiteralPath "$appDir\DevHarbor.exe")) {
  throw 'Missing Windows x64 package or invalid version'
}
$out = (New-Item -ItemType Directory -Force -Path '.\build\artifacts').FullName
$tools = (New-Item -ItemType Directory -Force -Path '.\build\tools').FullName
$download = Join-Path $tools 'innosetup-7.1.1-x64.exe'
$expected = '8a5a6711c3766a6e5fb74f280ba0e3551e719ce94538d901fdbd1f8f9920b3f0'
$portable = Join-Path $tools 'inno-7.1.1'
$compiler = Join-Path $portable 'ISCC.exe'
if (!(Test-Path -LiteralPath $compiler)) {
  if (!(Test-Path -LiteralPath $download)) {
    Invoke-WebRequest -UseBasicParsing -Uri 'https://github.com/jrsoftware/issrc/releases/download/is-7_1_1/innosetup-7.1.1-x64.exe' -OutFile $download
  }
  if ((Get-FileHash -LiteralPath $download -Algorithm SHA256).Hash -ne $expected) {
    throw 'Inno Setup SHA256 mismatch'
  }
  $inno = Start-Process -FilePath $download -ArgumentList @('/PORTABLE=1','/CURRENTUSER','/VERYSILENT','/SUPPRESSMSGBOXES','/NORESTART','/NOICONS',('/DIR="' + $portable + '"')) -WindowStyle Hidden -Wait -PassThru
  if ($inno.ExitCode -ne 0) {throw "Unable to prepare the Inno Setup compiler ($($inno.ExitCode))"}
}
node installer/artwork.mjs
if ($LASTEXITCODE) {throw 'Failed to generate installer artwork'}
& $compiler '/Qp' "/O$out" "/DAppVersion=$version" "/DAppFolder=$appDir" 'installer\devharbor.iss'
if ($LASTEXITCODE) {throw 'Inno Setup failed'}
tar.exe -a -cf "$out\DevHarbor-Windows-x64.zip" -C $release 'DevHarbor-win32-x64'
if ($LASTEXITCODE) {throw 'Portable ZIP failed'}
Get-ChildItem -LiteralPath $out | Select-Object Name, Length
