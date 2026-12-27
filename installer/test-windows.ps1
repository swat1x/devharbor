$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true') {throw 'Use an isolated GitHub Actions runner'}
$dir = Join-Path $env:RUNNER_TEMP 'DevHarbor install test'
$setup = (Resolve-Path -LiteralPath 'build\artifacts\DevHarbor-Setup.exe').Path
if (Test-Path -LiteralPath $dir) {throw 'Expected a clean install directory'}
$options = @('/VERYSILENT','/SUPPRESSMSGBOXES','/NORESTART','/LANG=english',('/DIR="' + $dir + '"'))
$installed = Start-Process -FilePath $setup -ArgumentList $options -WindowStyle Hidden -Wait -PassThru
if ($installed.ExitCode -ne 0) {throw 'Installer returned a failure code'}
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
