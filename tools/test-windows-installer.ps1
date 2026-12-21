param(
    [Parameter(Mandatory)]
    [string]$Installer
)

$ErrorActionPreference = 'Stop'
if ($env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or -not $env:RUNNER_TEMP) {
    throw 'Run this installer lifecycle check on a disposable GitHub-hosted Windows runner.'
}

$installerPath = (Get-Item -LiteralPath $Installer).FullName
$installDirectory = Join-Path $env:RUNNER_TEMP 'Peek Installer Smoke'
$app = Join-Path $installDirectory 'Peek.exe'
$uninstaller = Join-Path $installDirectory 'Uninstall Peek.exe'
$profile = Join-Path $env:APPDATA 'Peek Live Reader - Voice Pace'
$models = Join-Path $env:LOCALAPPDATA 'Peek Voice Pace/models'
$fixtures = [ordered]@{}
$fixtures[(Join-Path $profile 'scripts.json')] = '{"fixture":"scripts"}'
$fixtures[(Join-Path $profile 'settings.json')] = '{"fixture":"settings"}'
$fixtures[(Join-Path $models 'model-preservation.fixture')] = 'model directory retention fixture'

if ((Test-Path -LiteralPath $installDirectory) -or
    (Test-Path -LiteralPath $profile) -or (Test-Path -LiteralPath $models)) {
    throw 'The installer lifecycle check needs an unused install path and app profile.'
}

function Invoke-Silent([string]$Program, [string]$Arguments) {
    $process = Start-Process -FilePath $Program -ArgumentList $Arguments -Wait -PassThru
    if ($process.ExitCode -ne 0) {
        throw "$(Split-Path -Leaf $Program) exited with code $($process.ExitCode)."
    }
}

function Assert-Installed {
    foreach ($file in @($app, $uninstaller, (Join-Path $installDirectory 'resources/app.asar'))) {
        if (-not (Test-Path -LiteralPath $file -PathType Leaf)) {
            throw "Installed file missing: $file"
        }
    }
}

function Assert-Retained {
    foreach ($file in $fixtures.Keys) {
        if ((Get-Content -LiteralPath $file -Raw) -cne $fixtures[$file]) {
            throw "Installer changed the contents of $file."
        }
    }
}

$installArguments = "/S /D=$installDirectory"
Invoke-Silent $installerPath $installArguments
Assert-Installed
Write-Output 'Fresh per-user installation passed.'

New-Item -Path $profile, $models -ItemType Directory -Force | Out-Null
foreach ($file in $fixtures.Keys) {
    Set-Content -LiteralPath $file -Value $fixtures[$file] -NoNewline
}

Invoke-Silent $uninstaller '/S'
if (Test-Path -LiteralPath $app) { throw 'Uninstall left Peek.exe in place.' }
Assert-Retained
Write-Output 'Uninstall removed Peek and retained scripts, settings and the model-directory fixture.'

Invoke-Silent $installerPath $installArguments
Assert-Installed
Assert-Retained
Write-Output 'Reinstall preserved all three fixtures.'
