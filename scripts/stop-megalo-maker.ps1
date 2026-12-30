$ErrorActionPreference = "SilentlyContinue"
foreach ($port in @(3420, 8420)) {
    $conns = Get-NetTCPConnection -LocalPort $port -State Listen
    foreach ($c in $conns) {
        Stop-Process -Id $c.OwningProcess -Force
    }
}
Write-Host "Megalo Maker services (ports 3420 & 8420) stopped cleanly." -ForegroundColor Yellow
