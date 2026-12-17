$desktop = [Environment]::GetFolderPath('Desktop')
$link = Join-Path $desktop 'DSH SilentEra.lnk'
$ws = New-Object -ComObject WScript.Shell
$sc = $ws.CreateShortcut($link)
$sc.TargetPath = 'F:\00.project\01-DSH-DEKTOP\out\win-unpacked\DSH SilentEra.exe'
$sc.WorkingDirectory = 'F:\00.project\01-DSH-DEKTOP\out\win-unpacked'
$sc.WindowStyle = 1
$sc.Description = 'DSH SilentEra'
$sc.Save()
Write-Output ('TARGET=' + $sc.TargetPath)
Write-Output ('EXISTS=' + (Test-Path -LiteralPath $sc.TargetPath))