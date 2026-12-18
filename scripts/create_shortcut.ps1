# 在桌面创建「划痕检测选型助手」快捷方式，直接打开本仓库的 index.html（离线可用）。
# 用法：powershell -ExecutionPolicy Bypass -File scripts\create_shortcut.ps1
$ErrorActionPreference = 'Stop'

$root   = Split-Path -Parent $PSScriptRoot
$target = Join-Path $root 'index.html'
if (-not (Test-Path $target)) { throw "找不到 $target" }

$desktop = [Environment]::GetFolderPath('Desktop')
$name    = '划痕检测选型助手'
$lnk     = Join-Path $desktop ($name + '.lnk')

$browser = @(
  (Join-Path ${env:ProgramFiles}     'Google\Chrome\Application\chrome.exe'),
  (Join-Path ${env:ProgramFiles(x86)} 'Google\Chrome\Application\chrome.exe'),
  (Join-Path ${env:ProgramFiles(x86)} 'Microsoft\Edge\Application\msedge.exe'),
  (Join-Path ${env:ProgramFiles}     'Microsoft\Edge\Application\msedge.exe')
) | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1

$shell = New-Object -ComObject WScript.Shell
$sc = $shell.CreateShortcut($lnk)
$sc.TargetPath       = $target
$sc.WorkingDirectory = $root
$sc.Description      = '划痕检测光学选型助手 · 海康 / 大华双品牌'
if ($browser) { $sc.IconLocation = "$browser,0" }
$sc.Save()

Write-Host "已创建桌面快捷方式: $lnk" -ForegroundColor Green
