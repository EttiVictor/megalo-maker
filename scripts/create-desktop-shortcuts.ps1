$ErrorActionPreference = "Stop"
$ProjectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$DesktopDir = [Environment]::GetFolderPath("Desktop")
$VideosDir = [Environment]::GetFolderPath("MyVideos")
$ExportsDir = if ($VideosDir) { Join-Path $VideosDir "Megalo Maker Exports" } else { Join-Path $ProjectRoot "exports" }
$StartScript = Join-Path $ProjectRoot "scripts\start-megalo-maker.ps1"
$WshShell = New-Object -ComObject WScript.Shell

# 1. 1-Click Megalo Maker Studio Launcher
$LauncherLnk = $WshShell.CreateShortcut((Join-Path $DesktopDir "Megalo Maker.lnk"))
$LauncherLnk.TargetPath = "powershell.exe"
$LauncherLnk.Arguments = "-NoProfile -ExecutionPolicy Bypass -File `"$StartScript`""
$LauncherLnk.WorkingDirectory = $ProjectRoot
$LauncherLnk.Description = "Launch Megalo Maker Local AI Video Studio"
$LauncherLnk.IconLocation = "shell32.dll,115"
$LauncherLnk.Save()

# 2. 1-Click Megalo Maker Exports Folder Shortcut
$ExportsLnk = $WshShell.CreateShortcut((Join-Path $DesktopDir "Megalo Maker Exports.lnk"))
$ExportsLnk.TargetPath = $ExportsDir
$ExportsLnk.Description = "Open Megalo Maker MP4 Exports Folder"
$ExportsLnk.IconLocation = "shell32.dll,128"
$ExportsLnk.Save()

# 3. Optional Megalo Maker Project Folder Shortcut
$ProjectLnk = $WshShell.CreateShortcut((Join-Path $DesktopDir "Megalo Maker Project.lnk"))
$ProjectLnk.TargetPath = $ProjectRoot
$ProjectLnk.Description = "Open Megalo Maker Project Directory"
$ProjectLnk.IconLocation = "shell32.dll,3"
$ProjectLnk.Save()

Write-Output "Created Desktop shortcuts in: $DesktopDir"
