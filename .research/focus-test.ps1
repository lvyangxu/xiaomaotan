Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class XmtWin {
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int n);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern void SwitchToThisWindow(IntPtr h, bool alt);
}
"@
$names = @('Qoder CN IDE','Qoder CN','Qoder')
$p = $null
foreach ($name in $names) {
  $p = Get-Process -Name $name -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
  if ($p) { break }
}
if ($p) {
  $h = $p.MainWindowHandle
  if ([XmtWin]::IsIconic($h)) { [XmtWin]::ShowWindow($h, 9) | Out-Null }
  [XmtWin]::SetForegroundWindow($h) | Out-Null
  [XmtWin]::SwitchToThisWindow($h, $true)
  Write-Output ("focused: " + $p.ProcessName + " pid=" + $p.Id + " h=" + $h)
} else {
  Write-Output "no window found"
}
