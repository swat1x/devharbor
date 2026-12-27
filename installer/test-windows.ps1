$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true') {throw 'Use an isolated GitHub Actions runner'}
$dir = Join-Path $env:RUNNER_TEMP 'DevHarbor install test'
$setup = (Resolve-Path -LiteralPath 'build\artifacts\DevHarbor-Setup.exe').Path
if (Test-Path -LiteralPath $dir) {throw 'Expected a clean install directory'}
$options = @('/VERYSILENT','/SUPPRESSMSGBOXES','/NORESTART','/LANG=english',('/DIR="' + $dir + '"'))
$previous = Join-Path $env:RUNNER_TEMP 'DevHarbor-release-1.0.1.exe'
Invoke-WebRequest -Uri 'https://github.com/swat1x/devharbor/releases/download/v1.0.1/DevHarbor-Setup.exe' -OutFile $previous
if ((Get-FileHash -LiteralPath $previous).Hash -ne '2952671933bb8941c9456816a3d76152725fe07657da6869436d5b1210ba2211') {throw 'Unexpected baseline installer'}
$legacy = Start-Process -FilePath $previous -ArgumentList $options -WindowStyle Hidden -Wait -PassThru
if ($legacy.ExitCode -ne 0 -or !(Test-Path -LiteralPath (Join-Path $dir 'resources\app\main.mjs'))) {throw 'Legacy installation failed'}
$profileDir = Join-Path $env:APPDATA 'DevHarbor'
$config = Join-Path $profileDir 'projects.json'
if (Test-Path -LiteralPath $config) {throw 'Expected isolated runner profile'}
New-Item -ItemType Directory -Force -Path $profileDir | Out-Null
$fixture = '{"projects":[],"interval":10,"language":"ru","mcp":true,"closeToTray":true}'
Set-Content -LiteralPath $config -Value $fixture -NoNewline -Encoding utf8
$keep = Join-Path $dir 'locales\keep-user-file.txt'
Set-Content -LiteralPath $keep -Value 'preserve' -NoNewline
$before = (Get-ChildItem -LiteralPath $dir -File -Recurse -Force | Measure-Object Length -Sum).Sum
$installed = Start-Process -FilePath $setup -ArgumentList $options -WindowStyle Hidden -Wait -PassThru
if ($installed.ExitCode -ne 0) {throw 'Installer returned a failure code'}
$after = (Get-ChildItem -LiteralPath $dir -File -Recurse -Force | Measure-Object Length -Sum).Sum
Write-Output "Installed size in bytes including uninstaller, before=$before after=$after"
if ($after -gt 25000000 -or $after -gt ($before / 10)) {throw 'Unexpected Windows upgrade footprint'}
$entry = Get-ItemProperty -LiteralPath 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\dev.devharbor.desktop_is1'
$version = (Get-Content -LiteralPath 'package.json' -Raw | ConvertFrom-Json).version
$reported = [int64]$entry.EstimatedSize * 1024
Write-Output "Windows Installed apps entry: v$($entry.DisplayVersion), $reported bytes"
if ($entry.DisplayVersion -ne $version -or $reported -le 0 -or $reported -gt 25000000) {throw 'Stale version or size in Windows Installed apps'}
if ((Get-Content -LiteralPath $keep -Raw) -ne 'preserve' -or (Get-Content -LiteralPath $config -Raw) -ne $fixture) {throw 'Upgrade changed user data'}
foreach ($file in @('libEGL.dll','icudtl.dat','locales\ru.pak','resources\app\main.mjs','resources\app\dist\app.js','LICENSES.chromium.html')) {
  if (Test-Path -LiteralPath (Join-Path $dir $file)) {throw "Leftover runtime file $file"}
}
Write-Output "Installed Windows bytes, v1.0.1 to new build, $before to $after" >> $env:GITHUB_STEP_SUMMARY
$exe = Join-Path $dir 'DevHarbor.exe'
$shortcut = Join-Path ([Environment]::GetFolderPath('Programs')) 'DevHarbor.lnk'
if (!(Test-Path -LiteralPath $shortcut)) {throw 'Missing Start Menu shortcut'}
node installer/smoke.mjs $exe
if ($LASTEXITCODE) {throw 'Installed application failed to start'}
$uninstaller = (Get-ChildItem -LiteralPath $dir -Filter 'unins*.exe' | Select-Object -First 1).FullName
$removed = Start-Process -FilePath $uninstaller -ArgumentList @('/VERYSILENT','/SUPPRESSMSGBOXES','/NORESTART') -WindowStyle Hidden -Wait -PassThru
if ($removed.ExitCode -ne 0 -or (Test-Path -LiteralPath $exe) -or (Test-Path -LiteralPath $shortcut)) {throw 'Uninstall failed'}
if (!(Test-Path -LiteralPath (Join-Path $env:APPDATA 'DevHarbor\projects.json'))) {throw 'Uninstall removed the project profile'}
Write-Output 'Installed, launched, verified MCP, removed application and retained the project profile.'
$clean = Start-Process -FilePath $setup -ArgumentList $options -WindowStyle Hidden -Wait -PassThru
if ($clean.ExitCode -ne 0 -or !(Test-Path -LiteralPath $exe)) {throw 'Clean installation failed'}
$size = (Get-ChildItem -LiteralPath $dir -File -Recurse -Force | Measure-Object Length -Sum).Sum
if ($size -gt 25000000) {throw 'Unexpected fresh install size'}
Write-Output "Clean installation bytes (includes uninstaller and preserved user file): $size"
