Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
Set-Location 'F:\00.project\01-DSH-DEKTOP'
$exe = 'F:\00.project\01-DSH-DEKTOP\node_modules\electron\dist\electron.exe'
$log = 'F:\00.project\01-DSH-DEKTOP\.launch-out.txt'
$p = Start-Process -FilePath $exe -ArgumentList '.' -WorkingDirectory 'F:\00.project\01-DSH-DEKTOP' -RedirectStandardOutput $log -RedirectStandardError 'F:\00.project\01-DSH-DEKTOP\.launch-err.txt' -PassThru
Start-Sleep -Seconds 20
Write-Output ('PID=' + $p.Id + ' EXITED=' + $p.HasExited)
if ($p.HasExited) { Write-Output ('EXITCODE=' + $p.ExitCode) }