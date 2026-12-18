$desktop = [Environment]::GetFolderPath('Desktop')
$link = Join-Path $desktop 'DSH SilentEra.lnk'
$ws = New-Object -ComObject WScript.Shell
$sc = $ws.CreateShortcut($link)
$sc.TargetPath = 'F:\00.project\01-DSH-DEKTOP\.launch.cmd'
$sc.WorkingDirectory = 'F:\00.project\01-DSH-DEKTOP'
$sc.WindowStyle = 7
$sc.Description = 'DSH SilentEra'
$sc.Save()
$startup = [Environment]::GetFolderPath('Startup')
$startupLink = Join-Path $startup 'DSH SilentEra.lnk'
Copy-Item -LiteralPath $link -Destination $startupLink -Force
Write-Output ('DESKTOP=' + $link)
Write-Output ('STARTUP=' + $startupLink)