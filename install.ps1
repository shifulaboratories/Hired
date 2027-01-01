# Install Hired on Windows. Paste into PowerShell:
#
#   irm https://hired.tools/install.ps1 | iex
#
# The Windows twin of install.sh. It makes a "hired" folder in your user
# folder, starts the app beside its own Postgres in Docker, and opens it in
# your browser with the first sign-in filled in. Running it again is safe: it
# keeps your data and settings, and picks up where a stopped install left off.
#
#   $env:HIRED_DIR   Somewhere other than the hired folder
#   $env:PORT        A port other than 3000
#
# Written for the PowerShell 5.1 that ships with Windows, and in plain ASCII
# because 5.1 reads anything else wrong. It never calls exit: run through iex,
# that would close the person's window along with the message in it.

function Install-Hired {
  $raw = if ($env:HIRED_RAW) { $env:HIRED_RAW } else { 'https://raw.githubusercontent.com/shifulaboratories/Hired/main' }
  $dir = if ($env:HIRED_DIR) { $env:HIRED_DIR } else { Join-Path $HOME 'hired' }
  # Windows PowerShell draws a progress bar that makes downloads crawl.
  $ProgressPreference = 'SilentlyContinue'
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

  function Test-Docker {
    $ErrorActionPreference = 'Continue'
    docker info *> $null
    $LASTEXITCODE -eq 0
  }

  function Test-Port([int]$port) {
    $client = New-Object Net.Sockets.TcpClient
    try { $client.Connect('127.0.0.1', $port); $true } catch { $false } finally { $client.Close() }
  }

  # A fresh Docker Desktop isn't on this window's PATH yet.
  function Add-DockerPath {
    $places = @("$env:ProgramFiles\Docker\Docker", "$env:LOCALAPPDATA\Programs\DockerDesktop")
    foreach ($place in $places) {
      $bin = "$place\resources\bin"
      if ((Test-Path $bin) -and ($env:PATH -notlike "*$bin*")) { $env:PATH += ";$bin" }
    }
    $places | ForEach-Object { "$_\Docker Desktop.exe" } | Where-Object { Test-Path $_ } | Select-Object -First 1
  }

  function Test-Wsl {
    $ErrorActionPreference = 'Continue'
    if (-not (Get-Command wsl.exe -ErrorAction SilentlyContinue)) { return $false }
    wsl.exe --version *> $null
    $LASTEXITCODE -eq 0
  }

  $desktop = if ($env:OS -eq 'Windows_NT') { Add-DockerPath }
  if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    if ($env:OS -ne 'Windows_NT') { throw 'This installer is for Windows. On a Mac or Linux use install.sh.' }
    Write-Host 'Hired needs one free helper app, Docker Desktop. It keeps Hired and its'
    Write-Host "database in a box of their own on this PC. It's free for personal use."
    $answer = Read-Host 'Install Docker Desktop? [Y/n]'
    if ($answer -and $answer -notmatch '^(y|yes)$') { throw "Nothing was installed. Paste the same line again when you're ready." }

    if (-not (Test-Wsl)) {
      Write-Host "First, the part of Windows that Docker runs on. Windows will ask for permission: say yes."
      Start-Process wsl.exe -ArgumentList '--install', '--no-distribution' -Verb RunAs -Wait
      Write-Host ''
      Write-Host 'Now restart your PC, open PowerShell again and paste the same line. It carries on from here.' -ForegroundColor Yellow
      return
    }

    $arch = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { 'arm64' } else { 'amd64' }
    $setup = Join-Path $env:TEMP 'DockerDesktopInstaller.exe'
    Write-Host 'Downloading Docker Desktop. It is a big file, so give it a few minutes.'
    Invoke-WebRequest "https://desktop.docker.com/win/main/$arch/Docker%20Desktop%20Installer.exe" -OutFile $setup -UseBasicParsing
    Write-Host 'Installing it.'
    Start-Process $setup -ArgumentList 'install', '--user', '--quiet' -Wait
    Remove-Item $setup -ErrorAction SilentlyContinue
    $desktop = Add-DockerPath
    if (-not $desktop) { throw "Docker Desktop didn't install. Get it from https://docs.docker.com/desktop/setup/install/windows-install/ and paste the same line again." }
  }

  if (-not (Test-Docker)) {
    if (-not $desktop) { throw "Docker is installed but isn't running. Start it and paste the same line again." }
    Start-Process $desktop
    Write-Host 'Waiting for Docker to start. If its window asks you to accept something, accept it. You can skip signing in.'
    $tries = 0
    while (-not (Test-Docker)) {
      $tries++
      if ($tries -ge 150) {
        throw "Docker hasn't started. Restart your PC, open Docker Desktop, wait until it says it is running, then paste the same line again."
      }
      Start-Sleep -Seconds 2
    }
  }

  New-Item -ItemType Directory -Force $dir | Out-Null
  $envFile = Join-Path $dir '.env'
  $compose = Join-Path $dir 'docker-compose.yml'
  if (-not (Test-Path $envFile) -and -not (Test-Path $compose)) {
    $port = 3000
    if ($env:PORT) { $port = [int]$env:PORT } else { while (Test-Port $port) { $port++ } }
    Set-Content -Path $envFile -Value "PORT=$port" -Encoding ASCII
  }

  foreach ($file in @(@('docker-compose.yml', 'docker-compose.yml'), @('docker/manage.ps1', 'manage.ps1'))) {
    $target = Join-Path $dir $file[1]
    Invoke-WebRequest "$raw/$($file[0])" -OutFile "$target.new" -UseBasicParsing
    Move-Item -Force "$target.new" $target
  }
  # Windows refuses to run a downloaded .ps1 by default; a .cmd may start one.
  Set-Content -Path (Join-Path $dir 'hired.cmd') -Encoding ASCII -Value '@powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0manage.ps1" %*'

  Write-Host 'Downloading Hired. The first time takes a few minutes.'
  $shell = (Get-Process -Id $PID).Path
  # From here .env decides, not whatever this window has set.
  $port = $env:PORT
  $env:PORT = $null
  try {
    & $shell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $dir 'manage.ps1') install
    $code = $LASTEXITCODE
  } finally { $env:PORT = $port }
  if ($code -ne 0) { throw 'Hired was not started. The lines above say why.' }
  Write-Host "Everything lives in $dir. For updates, backups and the rest: $(Join-Path $dir 'hired')"
}

try { Install-Hired } catch { Write-Host ''; Write-Host $_.Exception.Message -ForegroundColor Red }
