$startup = [Environment]::GetFolderPath('Startup')
$desktopLnk = Join-Path ([Environment]::GetFolderPath('Desktop')) 'DSH SilentEra.lnk'
$target = Join-Path $startup 'DSH SilentEra.lnk'
if (-not (Test-Path -LiteralPath $desktopLnk)) { Write-Output 'NO_DESKTOP_LNK'; exit 1 }
Copy-Item -LiteralPath $desktopLnk -Destination $target -Force
Write-Output ('STARTUP=' + $target)
Write-Output ('EXISTS=' + (Test-Path -LiteralPath $target))