# 由 launch.vbs 隐藏调用。已在运行就把窗口唤回来，否则清掉继承的
# ELECTRON_RUN_AS_NODE（从 DSH 里启动时会带）再拉起 Electron。
$ErrorActionPreference = 'SilentlyContinue'
$root = $PSScriptRoot

$health = $null
try { $health = Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:47821/health' -TimeoutSec 1 } catch {}
if ($health -and $health.StatusCode -eq 200) {
  try {
    Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:47821/collapse' -Method Post `
      -ContentType 'application/json' -Body '{"collapsed":false}' -TimeoutSec 1 | Out-Null
  } catch {}
  exit 0
}

Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue

$electron = Join-Path $root 'node_modules\electron\dist\electron.exe'
if (-not (Test-Path -LiteralPath $electron)) {
  Add-Type -AssemblyName PresentationFramework
  [System.Windows.MessageBox]::Show('没有找到 electron，请先在 pet-app 目录运行 npm install。', '小毛毯') | Out-Null
  exit 1
}

Start-Process -FilePath $electron -ArgumentList '.' -WorkingDirectory $root
