$ErrorActionPreference = "Stop"
$ProjectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$DefaultVideosDir = [Environment]::GetFolderPath("MyVideos")
$ExportDir = if ($env:MEGALO_EXPORT_DIR) {
    $env:MEGALO_EXPORT_DIR
} elseif ($DefaultVideosDir) {
    Join-Path $DefaultVideosDir "Megalo Maker Exports"
} else {
    Join-Path $ProjectRoot "exports"
}
$WebPort = if ($env:MEGALO_PORT) { [int]$env:MEGALO_PORT } else { 3420 }
$WorkerPort = if ($env:MEGALO_WORKER_PORT) { [int]$env:MEGALO_WORKER_PORT } else { 8420 }
$env:Path = [System.Environment]::GetEnvironmentVariable("Path","Machine") + ";" + [System.Environment]::GetEnvironmentVariable("Path","User")

New-Item -ItemType Directory -Force -Path $ExportDir | Out-Null

Write-Host "Starting Megalo Maker Studio..." -ForegroundColor Cyan

# 1. Start Local Media Worker on 127.0.0.1:8420 if not already listening
$workerListening = Get-NetTCPConnection -LocalPort $WorkerPort -State Listen -ErrorAction SilentlyContinue
if (-not $workerListening) {
    Write-Host "-> Launching Local Media Worker (127.0.0.1:$WorkerPort)..." -ForegroundColor Green
    Start-Process -FilePath "$ProjectRoot\python-worker\.venv\Scripts\python.exe" `
        -ArgumentList "server.py" `
        -WorkingDirectory "$ProjectRoot\python-worker" `
        -WindowStyle Minimized
}

# 2. Start Megalo Maker Web App on 127.0.0.1:3420 if not already listening
$webListening = Get-NetTCPConnection -LocalPort $WebPort -State Listen -ErrorAction SilentlyContinue
if (-not $webListening) {
    Write-Host "-> Launching Megalo Maker Web Studio (127.0.0.1:$WebPort)..." -ForegroundColor Green
    $nextBuildId = "$ProjectRoot\.next\BUILD_ID"
    $npmCmd = if (Test-Path $nextBuildId) { "run start" } else { "run dev" }
    Start-Process -FilePath "cmd.exe" `
        -ArgumentList "/c npm $npmCmd" `
        -WorkingDirectory $ProjectRoot `
        -WindowStyle Minimized
}

# 3. Wait for readiness then open browser automatically
for ($i = 0; $i -lt 30; $i++) {
    try {
        $resp = Invoke-WebRequest -Uri "http://127.0.0.1:$WebPort" -UseBasicParsing -TimeoutSec 2
        if ($resp.StatusCode -eq 200) {
            break
        }
    } catch {
        Start-Sleep -Seconds 1
    }
}

Start-Process "http://127.0.0.1:$WebPort"
Write-Host "Megalo Maker is live at http://127.0.0.1:$WebPort" -ForegroundColor Cyan
