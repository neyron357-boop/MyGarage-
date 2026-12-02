# MyGarage server on Windows: stopped and started again (after an update). The tunnel goes on running — the server
# keeps it, so the address the phones have stays the same (v0.41.1).
# v0.42.1: the launcher stays and starts the server again by itself — stopping the server is enough.
$ErrorActionPreference = 'Stop'
$server = Split-Path -Parent $PSScriptRoot
$main = Join-Path $server 'src\main.mjs'
$vbs = Join-Path ([Environment]::GetFolderPath('Startup')) 'MyGarage Server.vbs'
if (-not (Test-Path $vbs)) { Write-Error 'Autostart is not installed: run windows\install-autostart.ps1' }
# A launcher made before v0.42.1 does not stay: made again (install-autostart starts the server under it).
if (-not (Select-String -Path $vbs -Pattern 'Loop' -Quiet)) {
  & (Join-Path $PSScriptRoot 'install-autostart.ps1')
  exit $LASTEXITCODE
}

$before = Get-Date
Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -like "*$main*" } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -Confirm:$false }
# v1.30.1: the WhatsApp bridge goes with the server; its Chrome must too. On 02/12 the Chrome of 01/12 stayed, the new bridge
# opened a second one on the same session folder, WhatsApp Web said LOGOUT and the garage had to link again. The old bridge is
# given a few seconds to close it; what is left of it is ended — only what was running before this restart (the launcher
# starts the next server in 2 s, its bridge and browser are not touched); matched by the folder's Latin part (read as ANSI).
$old = { param($name, $like) Get-CimInstance Win32_Process -Filter "Name='$name'" | Where-Object { $_.CommandLine -like $like -and $_.CreationDate -lt $before } }
for ($i = 0; $i -lt 20; $i++) {
  if (-not (& $old 'node.exe' '*bridge.mjs*')) { break }
  Start-Sleep -Milliseconds 500
}
& $old 'chrome.exe' '*\whatsapp\session-garage*' | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -Confirm:$false -ErrorAction SilentlyContinue }
$launcher = Get-CimInstance Win32_Process -Filter "Name='wscript.exe'" | Where-Object { $_.CommandLine -like '*MyGarage Server.vbs*' }
if (-not $launcher) {
  Start-Sleep -Milliseconds 500
  Start-Process -FilePath 'wscript.exe' -ArgumentList "`"$vbs`""
}

Start-Sleep -Milliseconds 1500
for ($i = 0; $i -lt 90; $i++) {
  try {
    $r = Invoke-RestMethod -Uri 'http://127.0.0.1:8787/api/health' -TimeoutSec 2
    if ($r.ok) { Write-Output "MyGarage server is running again (v$($r.version)). Page: http://localhost:8788"; exit 0 }
  } catch { Start-Sleep -Milliseconds 500 }
}
Write-Error 'The server did not answer. See server.log in the service folder of the data folder.'
