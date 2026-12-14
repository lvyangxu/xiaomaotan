# 在桌面创建「小毛毯」快捷方式；换机器或移动仓库后重跑一次即可。
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$launcher = Join-Path $root 'launch.vbs'
if (-not (Test-Path -LiteralPath $launcher)) { throw "找不到 $launcher" }
$icon = Join-Path $root 'assets\icon.ico'

$desktop = [Environment]::GetFolderPath('Desktop')
$target = Join-Path $desktop '小毛毯.lnk'

$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($target)
$shortcut.TargetPath = Join-Path $env:SystemRoot 'System32\wscript.exe'
$shortcut.Arguments = '//nologo "' + $launcher + '"'
$shortcut.WorkingDirectory = $root
$shortcut.Description = '启动小毛毯桌面猫'
if (Test-Path -LiteralPath $icon) { $shortcut.IconLocation = $icon + ',0' }
$shortcut.Save()

Write-Output $target
