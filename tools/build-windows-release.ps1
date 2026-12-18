param(
    [string]$ArtifactDirectory = 'build/windows-candidate'
)

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
Push-Location (Join-Path $PSScriptRoot '..')
try {
    if (git status --porcelain) { throw 'Use a clean checkout to build the release candidate.' }
    $commit = (git rev-parse HEAD).Trim()
    $stage = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($ArtifactDirectory)
    if ((Test-Path -LiteralPath $stage) -and (Get-ChildItem -LiteralPath $stage -Force)) {
        throw "Use an empty staging directory: $stage"
    }
    New-Item -ItemType Directory -Path $stage -Force | Out-Null
    $log = Join-Path $stage 'build.log'

    function Invoke-Logged([scriptblock]$Command) {
        & $Command 2>&1 | Tee-Object -FilePath $log -Append
    }

    Invoke-Logged {
        "Source commit: $commit"
        "Windows: $([System.Environment]::OSVersion.Version) ($([System.Runtime.InteropServices.RuntimeInformation]::OSArchitecture))"
        "PowerShell: $($PSVersionTable.PSVersion)"
        "Node: $(node --version)"
        "npm: $(npm.cmd --version)"
        uv --version
        ffprobe -version | Select-Object -First 1
    }

    Invoke-Logged { npm.cmd ci }
    Invoke-Logged { npm.cmd run typecheck }
    Invoke-Logged { npm.cmd test -- --maxWorkers=1 }

    Remove-Item Env:CSC_LINK,Env:WIN_CSC_LINK -ErrorAction SilentlyContinue
    Invoke-Logged { npm.cmd run package:windows-beta }

    New-Item -ItemType Directory -Path tools/speech-assets -Force | Out-Null
    Copy-Item -LiteralPath build/windows-beta/assets/silero_vad.onnx,build/windows-beta/assets/vad.lock.json -Destination tools/speech-assets
    Invoke-Logged { & build/windows-beta/.venv/Scripts/python.exe -m pytest speech/tests -ra }

    $version = (Get-Content -LiteralPath package.json -Raw | ConvertFrom-Json).version
    $installer = Join-Path (Get-Location) "release/Peek-$version-Windows-x64-Setup.exe"
    $signature = (Get-AuthenticodeSignature -LiteralPath $installer).Status
    if ($signature -ne 'NotSigned') { throw "Unexpected installer signature status: $signature" }
    $verification = (Invoke-Logged { node tools/verify-windows-beta.mjs $installer } | Out-String) | ConvertFrom-Json
    $verification | Add-Member -NotePropertyName sourceCommit -NotePropertyValue $commit
    $verification | Add-Member -NotePropertyName authenticode -NotePropertyValue $signature.ToString()
    $verification | ConvertTo-Json | Tee-Object -FilePath (Join-Path $stage 'verification.json')
    "$($verification.sha256)  $($verification.artifact)" | Set-Content -LiteralPath (Join-Path $stage 'SHA256SUMS.txt') -Encoding ascii
    Copy-Item -LiteralPath $installer -Destination $stage
} finally {
    Pop-Location
}
