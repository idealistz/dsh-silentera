$desktop = [Environment]::GetFolderPath('Desktop')
$link = Join-Path $desktop 'DSH SilentEra.lnk'
$ws = New-Object -ComObject WScript.Shell
$sc = $ws.CreateShortcut($link)
$sc.TargetPath = 'F:\00.project\01-DSH-DEKTOP\.launch.cmd'
$sc.WorkingDirectory = 'F:\00.project\01-DSH-DEKTOP'
$sc.WindowStyle = 7
$sc.Description = 'DSH SilentEra - 双击启动，无需终端'
$sc.Save()
Write-Output ('SHORTCUT=' + $link)
Write-Output ('EXISTS=' + (Test-Path $link))