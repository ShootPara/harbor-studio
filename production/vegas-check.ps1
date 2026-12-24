# Run in PowerShell 7.4+ on a test workstation with VEGAS Pro 19 activated.
param([Parameter(Mandatory=$true)][string]$Handoff, [string]$VerificationFolder)
$ErrorActionPreference = 'Stop'
$vegas = 'C:\Program Files\VEGAS\VEGAS Pro 19.0\vegas190.exe'
if (Get-Process -Name 'vegas190' -ErrorAction SilentlyContinue) {
    throw 'VEGAS is already running. No integration test started.'
}
$manifest = Get-Content -LiteralPath (Join-Path $Handoff 'manifest.json') -Raw | ConvertFrom-Json
if ($manifest.fps -ne 24 -or $manifest.width -ne 1920 -or $manifest.height -ne 1080 -or
    $manifest.frames -ne 240 -or ($manifest.shots.frames -join ',') -ne '96,72,72') {
    throw 'Use the Harbor Post reference VEGAS handoff.'
}
$folder = Join-Path $env:LOCALAPPDATA ('AnimationStudio\BuildTools\MediaCheck\integration-' + [guid]::NewGuid())
if ($VerificationFolder) {
    if (!(Split-Path $VerificationFolder -IsAbsolute) -or (Test-Path -LiteralPath $VerificationFolder)) { throw 'Choose an absolute path to a new test folder.' }
    $folder = $VerificationFolder
}
$null = New-Item -ItemType Directory -Path $folder
foreach ($file in 'picture.mp4','shot-001.mp4','shot-002.mp4','shot-003.mp4','mix.wav','dialogue.wav','music.wav','sfx.wav','manifest.json') {
    Copy-Item -LiteralPath (Join-Path $Handoff $file) -Destination $folder
}
$scriptPath = Join-Path $PSScriptRoot 'HarborVegasCheck.cs'
$null = New-Item -ItemType File -Path (Join-Path $folder 'harbor-test-only')
$process = Start-Process -FilePath $vegas -WindowStyle Hidden -PassThru -WorkingDirectory $folder -ArgumentList @(
    '/NOLOGO','/SCRIPT',('"' + $scriptPath + '"')
) -Environment @{HARBOR_VEGAS_DISPOSABLE=$folder}
Write-Output ("VEGAS process {0} in {1}" -f $process.Id,$folder)
if (!$process.WaitForExit(120000)) {
    throw 'The disposable test has not returned. Check that instance for startup or script prompts.'
}
$log = Get-Content -LiteralPath (Join-Path $folder 'check.txt')
$log
if (!$log[-1].StartsWith('PASS')) { throw 'See the integration log for details.' }
