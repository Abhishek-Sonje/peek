[CmdletBinding()]
param([string]$ModelFile)

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
if (-not [Runtime.InteropServices.RuntimeInformation]::IsOSPlatform([Runtime.InteropServices.OSPlatform]::Windows) -or
    [Runtime.InteropServices.RuntimeInformation]::OSArchitecture -ne 'X64') {
    throw 'Build the Peek Windows beta on Windows x64.'
}

Push-Location (Join-Path $PSScriptRoot '..')
try {
    $stage = Join-Path (Get-Location) 'build/windows-beta'
    $assets = Join-Path $stage 'assets'
    New-Item -Path $assets -ItemType Directory -Force | Out-Null

    function Install-VerifiedAsset($Entry, [string]$Seed) {
        $destination = Join-Path $assets $Entry.name
        function Test-VerifiedFile([string]$Path) {
            (Test-Path -LiteralPath $Path -PathType Leaf) -and
            (Get-Item -LiteralPath $Path).Length -eq $Entry.bytes -and
            (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash -eq $Entry.sha256
        }
        if (Test-VerifiedFile $destination) { return }

        $temporary = "$destination.partial"
        try {
            if ($Seed) {
                Copy-Item -LiteralPath $Seed -Destination $temporary -Force
            } else {
                & curl.exe --fail --location --retry 2 --output $temporary $Entry.url
                if ($LASTEXITCODE -ne 0) { throw "Download failed for $($Entry.name)." }
            }
            if (-not (Test-VerifiedFile $temporary)) { throw "Verification failed for $($Entry.name)." }
            Move-Item -LiteralPath $temporary -Destination $destination -Force
        } finally {
            if (Test-Path -LiteralPath $temporary) { Remove-Item -LiteralPath $temporary -Force }
        }
    }

    $models = Get-Content tools/models.lock.json -Raw | ConvertFrom-Json
    $beta = Get-Content tools/windows-beta-assets.json -Raw | ConvertFrom-Json
    Install-VerifiedAsset $beta.model $ModelFile
    Install-VerifiedAsset $models.vad
    $models.vad | ConvertTo-Json | Set-Content (Join-Path $assets 'vad.lock.json') -Encoding ascii
    foreach ($notice in $beta.notices) { Install-VerifiedAsset $notice }

    $env:UV_PROJECT_ENVIRONMENT = Join-Path $stage '.venv'
    & uv sync --project speech --python 3.12 --managed-python --locked
    if ($LASTEXITCODE -ne 0) { throw 'Could not sync the beta speech environment.' }
    $python = Join-Path $env:UV_PROJECT_ENVIRONMENT 'Scripts/python.exe'
    & uv pip install --python $python --only-binary :all: --require-hashes -r speech/windows-beta-requirements.txt
    if ($LASTEXITCODE -ne 0) { throw 'Could not install the pinned transcribe.cpp wheels.' }
    & $python -m PyInstaller --noconfirm --distpath (Join-Path $stage 'runtime') --workpath (Join-Path $stage 'freeze') speech/windows-beta.spec
    if ($LASTEXITCODE -ne 0) { throw 'Could not freeze the speech runtime.' }

    & npm.cmd run build
    if ($LASTEXITCODE -ne 0) { throw 'Could not build the reader.' }
    $env:CSC_IDENTITY_AUTO_DISCOVERY = 'false'
    & npm.cmd exec -- electron-builder --config electron-builder.windows.yml --win nsis --x64 --publish never
    if ($LASTEXITCODE -ne 0) { throw 'Could not build the Windows installer.' }
} finally {
    Pop-Location
}
