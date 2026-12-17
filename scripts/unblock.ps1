$targets = @(
  'F:\00.project\01-DSH-DEKTOP\node_modules\electron\dist\electron.exe',
  'F:\00.project\01-DSH-DEKTOP\.launch.cmd'
)
foreach ($t in $targets) {
  if (Test-Path -LiteralPath $t) {
    Unblock-File -LiteralPath $t
    $streams = (Get-Item -LiteralPath $t -Stream * | Select-Object -ExpandProperty Stream) -join ','
    Write-Output ('OK ' + $t + ' streams=' + $streams)
  } else { Write-Output ('MISSING ' + $t) }
}
Write-Output ('SAC=' + (Get-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Control\CI\Policy' -Name VerifiedAndTrusted -ErrorAction SilentlyContinue).VerifiedAndTrusted)