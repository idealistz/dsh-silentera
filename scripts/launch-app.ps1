Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
Remove-Item Env:ELECTRON_NO_ATTACH_CONSOLE -ErrorAction SilentlyContinue
$lnk = Join-Path ([Environment]::GetFolderPath('Desktop')) 'DSH SilentEra.lnk'
if (-not (Test-Path -LiteralPath $lnk)) { Write-Output 'NO_LNK'; exit 1 }
$shell = New-Object -ComObject Shell.Application
$shell.ShellExecute($lnk, '', (Split-Path $lnk), 'open', 1)
Start-Sleep -Seconds 25
$procs = Get-Process -Name electron -ErrorAction SilentlyContinue
Write-Output ('ELECTRON_PROCS=' + (@($procs).Count))
$log = Join-Path 'F:\00.project\01-DSH-DEKTOP' '.launch-out.txt'
if (Test-Path -LiteralPath $log) { Write-Output '--- log tail ---'; Get-Content -LiteralPath $log -Tail 10 } else { Write-Output 'NO_LOG' }