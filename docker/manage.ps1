# The `hired` command on Windows, started through hired.cmd. The twin of
# docker/hired, with the same words and the same backup files. install.ps1 puts
# it beside docker-compose.yml, and it works on that folder.
# Written for the PowerShell 5.1 that ships with Windows, in plain ASCII.
param([string]$Command = 'help', [Parameter(ValueFromRemainingArguments)][string[]]$Rest)

$Argument = "$Rest"

Set-Location $PSScriptRoot
$ProgressPreference = 'SilentlyContinue'
$raw = if ($env:HIRED_RAW) { $env:HIRED_RAW } else { 'https://raw.githubusercontent.com/shifulaboratories/Hired/main' }

function Stop-With([string]$message) { Write-Host $message -ForegroundColor Red; exit 1 }

# Every docker call that has to work goes through here.
function Invoke-Docker { docker @args; if ($LASTEXITCODE -ne 0) { Stop-With "That didn't work: docker $args" } }

function Get-Port {
  $line = Get-Content .env -ErrorAction SilentlyContinue | Where-Object { $_ -like 'PORT=*' } | Select-Object -Last 1
  if ($line) { $line.Substring(5) } else { '3000' }
}

function Set-EnvLine([string]$key, [string]$value) {
  $kept = @(Get-Content .env -ErrorAction SilentlyContinue | Where-Object { $_ -notlike "$key=*" })
  Set-Content .env -Value ($kept + "$key=$value") -Encoding ASCII
}

# Pull the published image, or build the same thing from source when there is none.
function Get-App {
  Invoke-Docker compose pull --quiet --ignore-buildable
  docker compose pull --quiet app 2> $null
  if ($LASTEXITCODE -eq 0) { return }
  Write-Host "The published image can't be downloaded here, so this builds Hired from source."
  Write-Host 'That takes a few minutes.'
  Invoke-Docker compose build --pull app
}

function Start-App {
  docker compose up -d --wait --wait-timeout 300
  if ($LASTEXITCODE -eq 0) { return }
  docker compose logs --tail 40 app
  Stop-With "Hired didn't come up. The log above says why."
}

# Reads the owner's details out of the log. It looks for the words and not the
# box around them, which Windows PowerShell decodes into something else.
function Get-SignIn {
  $log = docker compose logs --no-log-prefix app 2> $null
  $email = $log | Select-String '^\S+\s{3}Email\s+(\S+)' | Select-Object -Last 1
  $password = $log | Select-String '^\S+\s{3}Password\s+(\S+)' | Select-Object -Last 1
  if ($email -and $password) {
    @{ Email = $email.Matches[0].Groups[1].Value; Password = $password.Matches[0].Groups[1].Value }
  }
}

function Test-Unclaimed {
  # Through a file on standard input: 5.1 drops the quotes from an argument.
  $sql = 'SELECT count(*) FROM "User" WHERE role = ''SUPER_ADMIN'' AND "mustChangePassword"'
  $count = $sql | docker compose exec -T db psql -qtAX -U hired -d hired 2> $null
  "$count".Trim() -eq '1'
}

function Open-Url([string]$url) { if ($env:OS -eq 'Windows_NT') { Start-Process $url } }

# Open the app. While nobody has signed in yet, the link carries the first
# sign-in after the #, in the shape src/lib/sign-in-link.ts reads.
function Open-App($signIn) {
  $url = "http://localhost:$(Get-Port)"
  if (Test-Unclaimed) {
    if (-not $signIn) { $signIn = Get-SignIn }
    if ($signIn) {
      Write-Host ''
      Write-Host 'Hired is ready. Your browser is opening with the sign-in filled in.' -ForegroundColor Green
      Write-Host 'Press Sign in, then choose your own email and password.'
      Write-Host ''
      Write-Host "If nothing opened, go to $url and use:"
      Write-Host "  Email     $($signIn.Email)"
      Write-Host "  Password  $($signIn.Password)"
      Write-Host ''
      Open-Url "$url/login#signin:$($signIn.Email):$($signIn.Password)"
      return
    }
    Write-Host 'The first password is no longer in the log. Get a new one with: .\hired password'
  }
  Write-Host "Hired is at $url"
  Open-Url $url
}

# The dump is made and copied as a file. Windows PowerShell turns anything
# piped between two programs into text, which ruins a compressed one.
function Save-Backup {
  New-Item -ItemType Directory -Force backups | Out-Null
  $file = "backups/hired-$(Get-Date -Format 'yyyy-MM-dd-HHmmss').sql.gz"
  Invoke-Docker compose exec -T db bash -c 'set -o pipefail; pg_dump -U hired --clean --if-exists hired | gzip > /tmp/hired.sql.gz'
  Invoke-Docker compose cp db:/tmp/hired.sql.gz $file
  Invoke-Docker compose exec -T db rm -f /tmp/hired.sql.gz
  Write-Host "Backed up to $(Join-Path $PSScriptRoot $file)"
}

switch ($Command) {
  # What install.ps1 runs; not in the help because nobody needs it after.
  'install' { Get-App; Start-App; Open-App }
  'open' { Open-App }
  'start' { Start-App; Write-Host "Hired is running at http://localhost:$(Get-Port)" }
  'stop' { Invoke-Docker compose --profile tunnel stop }
  'status' { Invoke-Docker compose --profile tunnel ps }
  'logs' { docker compose logs --tail 100 -f app }
  'backup' { Save-Backup }
  'update' {
    Invoke-Docker compose up -d --wait db
    Save-Backup
    # A download that fails must not leave a half-written file behind.
    try {
      Invoke-WebRequest "$raw/docker-compose.yml" -OutFile docker-compose.yml.new -UseBasicParsing -ErrorAction Stop
      Invoke-WebRequest "$raw/docker/manage.ps1" -OutFile manage.ps1.new -UseBasicParsing -ErrorAction Stop
    } catch { Stop-With "The update didn't download. Nothing changed. $($_.Exception.Message)" }
    Move-Item -Force docker-compose.yml.new docker-compose.yml
    Get-App
    Start-App
    Move-Item -Force manage.ps1.new manage.ps1
    Write-Host 'Up to date.'
  }
  'restore' {
    if (-not $Argument -or -not (Test-Path $Argument)) { Stop-With 'Usage: .\hired restore backups\<file>.sql.gz' }
    $answer = Read-Host "This replaces everything in this instance with $Argument. Type yes to go on"
    if ($answer -ne 'yes') { Stop-With 'Nothing changed.' }
    Invoke-Docker compose up -d --wait
    Invoke-Docker compose cp $Argument db:/tmp/restore.sql.gz
    docker compose exec -T db gzip -t /tmp/restore.sql.gz
    if ($LASTEXITCODE -ne 0) { Stop-With "That isn't a backup this command made." }
    Write-Host 'Backing up what is here first.'
    Save-Backup
    Invoke-Docker compose stop app
    # One transaction: a file that fails halfway changes nothing.
    docker compose exec -T db bash -c 'set -o pipefail; gunzip -c /tmp/restore.sql.gz | psql -q -U hired -d hired -v ON_ERROR_STOP=1 --single-transaction > /dev/null'
    $failed = $LASTEXITCODE -ne 0
    docker compose exec -T db rm -f /tmp/restore.sql.gz
    Start-App
    if ($failed) { Stop-With 'The restore failed and nothing was changed.' }
    Write-Host 'Restored.'
  }
  'password' {
    Invoke-Docker compose up -d --wait db
    $env:RESET_OWNER_PASSWORD = '1'
    docker compose up -d --wait --force-recreate app
    $env:RESET_OWNER_PASSWORD = $null
    $signIn = Get-SignIn
    # Started again without the variable, or every restart would reset it.
    Invoke-Docker compose up -d --wait app
    Open-App $signIn
  }
  'tunnel' {
    $token = if ($Argument) { $Argument } else { Read-Host 'Paste the tunnel token from Cloudflare' }
    # The dashboard shows a whole command; the token is its last word.
    $token = ($token.Trim() -split '\s+')[-1]
    if ($token -notlike 'eyJ*') { Stop-With "That doesn't look like a tunnel token. It starts with eyJ." }
    Set-EnvLine 'TUNNEL_TOKEN' $token
    Set-EnvLine 'COMPOSE_PROFILES' 'tunnel'
    Invoke-Docker compose up -d
    Write-Host 'The tunnel is running. In Cloudflare, point its route at http://app:3000'
  }
  default {
    Write-Host @'
.\hired open       Open it in your browser
.\hired start      Start it, and wait until it answers
.\hired stop       Stop it. Your data stays.
.\hired status     What is running
.\hired logs       Follow the app's log
.\hired update     Back up, then move to the latest version
.\hired backup     Save the whole database to the backups folder
.\hired restore    Put a backup back: .\hired restore backups\<file>
.\hired password   Reset the owner's password and open the sign-in
.\hired tunnel     Serve it at your own https address through Cloudflare
'@
  }
}
