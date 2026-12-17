$desktop = [Environment]::GetFolderPath('Desktop')
$link = Join-Path $desktop 'DSH SilentEra.lnk'
$ws = New-Object -ComObject WScript.Shell
$sc = $ws.CreateShortcut($link)
$sc.TargetPath = 'C:\Windows\System32\cmd.exe'
$sc.Arguments = '/c cd /d "F:\00.project\01-DSH-DEKTOP" && node_modules\electron\dist\electron.exe . >> F:\00.project\01-DSH-DEKTOP\.launch-out.txt 2>&1'
$sc.WorkingDirectory = 'F:\00.project\01-DSH-DEKTOP'
$sc.WindowStyle = 7
$sc.Description = 'DSH SilentEra'
$sc.Save()
Write-Output ('ARGS=' + $sc.Arguments)