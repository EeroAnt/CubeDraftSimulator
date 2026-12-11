<#
.SYNOPSIS
  Runs the Flask integration tests against a throwaway PostgreSQL container.

.DESCRIPTION
  Starts a disposable Postgres in Docker, runs pytest in Flask_server, and removes
  the container afterwards. The tests create their own database on it, load
  schema.sql plus a small made-up seed cube, and drop the database when done.
  Nothing connects to the real database.

  Needs Docker Desktop running and the Flask requirements installed for the
  Python you run it with (pip install -r Flask_server\requirements.txt).

.EXAMPLE
  .\run_flask_tests.ps1
.EXAMPLE
  .\run_flask_tests.ps1 -KeepDb -PytestArgs '-k','routes'
#>
param(
  [int]$Port = 55432,
  [string]$Image = "postgres:18-alpine",
  [string]$PythonExe = "python",
  [switch]$KeepDb = $false,
  [string[]]$PytestArgs = @()
)

$containerName = "cubedraft-flask-testdb"
# Placeholder password for a local, throwaway container only.
$dbPassword = "postgres"

# Returns "running", "stopped" or "missing". Uses docker inspect, which is exact,
# rather than parsing a docker ps name filter.
function Get-TestDbState {
  $state = docker inspect --format "{{.State.Running}}" $containerName 2>$null
  if ($LASTEXITCODE -ne 0) { return "missing" }
  if ("$state".Trim() -eq "true") { return "running" }
  return "stopped"
}

function Remove-TestDb {
  if ((Get-TestDbState) -ne "missing") {
    docker rm -f $containerName | Out-Null
  }
}

$started = $false
$exitCode = 1
Push-Location (Join-Path $PSScriptRoot "Flask_server")
try {
  if ((Get-TestDbState) -ne "running") {
    Remove-TestDb
    Write-Host "Starting throwaway Postgres ($Image) on port $Port..."
    docker run -d --name $containerName -e "POSTGRES_PASSWORD=$dbPassword" -p "127.0.0.1:${Port}:5432" $Image | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "docker run failed. Is Docker Desktop running?" }
    $started = $true
  } else {
    Write-Host "Reusing running container $containerName."
  }

  $ready = $false
  for ($i = 0; $i -lt 30; $i++) {
    if ((Get-TestDbState) -ne "running") {
      docker logs $containerName
      throw "Container $containerName is not running. See its log above."
    }
    docker exec $containerName pg_isready -U postgres -h 127.0.0.1 | Out-Null
    if ($LASTEXITCODE -eq 0) { $ready = $true; break }
    Start-Sleep -Seconds 1
  }
  if (-not $ready) { throw "Postgres did not become ready in 30 seconds." }

  $env:TEST_DB_HOST = "127.0.0.1"
  $env:TEST_DB_PORT = "$Port"
  $env:TEST_DB_USER = "postgres"
  $env:TEST_DB_PASSWORD = $dbPassword
  $env:TEST_DB_SSLMODE = "disable"

  & $PythonExe -m pytest Tests @PytestArgs
  $exitCode = $LASTEXITCODE
}
finally {
  Pop-Location
  if ($started -and -not $KeepDb) {
    Write-Host "Removing throwaway Postgres container..."
    Remove-TestDb
  } elseif ($KeepDb) {
    Write-Host "Leaving $containerName running (-KeepDb). Remove it with: docker rm -f $containerName"
  }
}
exit $exitCode
