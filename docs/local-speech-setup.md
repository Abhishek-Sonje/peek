# Run Peek from source on Windows

Use Windows 11 x64 with a microphone and a dedicated Vulkan GPU. Install Node.js 24, PowerShell 7, and uv, then run these commands from the repository root in PowerShell 7:

```powershell
npm ci
uv sync --project speech --python (Get-Content .python-version -Raw).Trim() --managed-python --locked
uv pip install --python speech/.venv/Scripts/python.exe --only-binary :all: --require-hashes -r speech/windows-beta-requirements.txt
```

Download Silero VAD using the pinned asset record:

```powershell
$vad = (Get-Content tools/models.lock.json -Raw | ConvertFrom-Json).vad
$assets = New-Item -ItemType Directory -Path tools/speech-assets -Force
$file = Join-Path $assets.FullName $vad.name
curl.exe --fail --location --output "$file.partial" $vad.url
if ($LASTEXITCODE -ne 0 -or (Get-FileHash "$file.partial").Hash -ne $vad.sha256) {
    throw 'Silero VAD download failed or did not match the pinned checksum.'
}
Move-Item -LiteralPath "$file.partial" -Destination $file -Force
$vad | ConvertTo-Json | Set-Content (Join-Path $assets.FullName 'vad.lock.json') -Encoding ascii
```

Peek uses the Parakeet model downloaded by the beta in `%LOCALAPPDATA%\Peek Voice Pace\models`. For a source-only setup, download the pinned model and set its path in the same terminal:

```powershell
$model = (Get-Content tools/windows-beta-assets.json -Raw | ConvertFrom-Json).model
$models = New-Item -ItemType Directory -Path models -Force
$file = Join-Path $models.FullName $model.name
curl.exe --fail --location --output "$file.partial" $model.url
if ($LASTEXITCODE -ne 0 -or (Get-FileHash "$file.partial").Hash -ne $model.sha256) {
    throw 'Parakeet download failed or did not match the pinned checksum.'
}
Move-Item -LiteralPath "$file.partial" -Destination $file -Force
$env:PEEK_PARAKEET_MODEL = $file
```

Close any running beta instance, then run `npm start`. Open a script, choose **Present**, and press **F7** to start the mic.

The worker selects the dedicated Vulkan GPU with the most free graphics memory. Set `PEEK_VULKAN_DEVICE` to a unique substring of the Vulkan device name to override it. `PEEK_PYTHON` selects a different Python executable, `PEEK_TRANSCRIBE_PYTHONPATH` prepends a custom bindings directory to `PYTHONPATH`, and `PEEK_MIC_DEVICE` overrides the default microphone.
