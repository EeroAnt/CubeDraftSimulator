<#
.SYNOPSIS
  Runs the Flask integration tests against a throwaway PostgreSQL container.

.DESCRIPTION
  Everything runs in Docker; only Docker Desktop is needed on the machine.

  1. Starts a disposable Postgres container on a private Docker network.
  2. Runs pytest in a Python container (same image as Flask_Dockerfile) with the
     repository mounted. The Flask requirements are installed inside that
     container on each run; a named volume caches the downloads.
  3. Removes the Postgres container and the network.

  The tests create their own database on the throwaway Postgres, load schema.sql
  plus a small made-up seed cube, and drop the database when done. Nothing
  connects to the real database.

  To use a Python you already set up instead (for example a virtualenv with the
  requirements installed), pass -PythonExe with the path to its python.exe.

.EXAMPLE
  .\run_flask_tests.ps1
.EXAMPLE
  .\run_flask_tests.ps1 -PytestArgs '-k routes -x'
.EXAMPLE
  .\run_flask_tests.ps1 -KeepDb
#>
param(
  [int]$Port = 55432,
  [string]$Image = "postgres:18-alpine",
  [string]$PythonImage = "python:3.10-slim",
  [string]$PythonExe = "",
  [switch]$KeepDb = $false,
  [string]$PytestArgs = ""
)

$containerName = "cubedraft-flask-testdb"
$networkName = "cubedraft-flask-testnet"
$pipCacheVolume = "cubedraft-flask-pip-cache"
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
  docker network inspect $networkName 2>$null | Out-Null
  if ($LASTEXITCODE -eq 0) {
    docker network rm $networkName | Out-Null
  }
}

$started = $false
$exitCode = 1
$repoRoot = $PSScriptRoot
try {
  docker network inspect $networkName 2>$null | Out-Null
  if ($LASTEXITCODE -ne 0) {
    docker network create $networkName | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "docker network create failed. Is Docker Desktop running?" }
  }

  if ((Get-TestDbState) -ne "running") {
    if ((Get-TestDbState) -ne "missing") { docker rm -f $containerName | Out-Null }
    Write-Host "Starting throwaway Postgres ($Image) on port $Port..."
    docker run -d --name $containerName --network $networkName -e "POSTGRES_PASSWORD=$dbPassword" -p "127.0.0.1:${Port}:5432" $Image | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "docker run failed. Is Docker Desktop running?" }
    $started = $true
  } else {
    Write-Host "Reusing running container $containerName."
    # Make sure it is on the test network; this fails harmlessly if it already is.
    docker network connect $networkName $containerName 2>$null | Out-Null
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

  if ($PythonExe) {
    Write-Host "Running tests with $PythonExe..."
    $env:TEST_DB_HOST = "127.0.0.1"
    $env:TEST_DB_PORT = "$Port"
    $env:TEST_DB_USER = "postgres"
    $env:TEST_DB_PASSWORD = $dbPassword
    $env:TEST_DB_SSLMODE = "disable"
    $env:PYTEST_ADDOPTS = $PytestArgs
    Push-Location (Join-Path $repoRoot "Flask_server")
    try {
      & $PythonExe -m pytest Tests
      $exitCode = $LASTEXITCODE
    } finally {
      Pop-Location
    }
  } else {
    Write-Host "Running tests in $PythonImage (installs Flask requirements inside the container)..."
    # TEST_DB_ALLOW_REMOTE: the database host is the throwaway container's name on
    # the private test network, not localhost.
    docker run --rm `
      --network $networkName `
      -v "${repoRoot}:/repo" `
      -v "${pipCacheVolume}:/root/.cache/pip" `
      -w /repo/Flask_server `
      -e "TEST_DB_HOST=$containerName" `
      -e "TEST_DB_PORT=5432" `
      -e "TEST_DB_USER=postgres" `
      -e "TEST_DB_PASSWORD=$dbPassword" `
      -e "TEST_DB_SSLMODE=disable" `
      -e "TEST_DB_ALLOW_REMOTE=1" `
      -e "PYTEST_ADDOPTS=$PytestArgs" `
      -e "PYTHONDONTWRITEBYTECODE=1" `
      -e "PIP_ROOT_USER_ACTION=ignore" `
      -e "PIP_DISABLE_PIP_VERSION_CHECK=1" `
      $PythonImage `
      sh -c "pip install --quiet -r requirements.txt && python -m pytest -p no:cacheprovider Tests"
    $exitCode = $LASTEXITCODE
  }
}
finally {
  if ($started -and -not $KeepDb) {
    Write-Host "Removing throwaway Postgres container..."
    Remove-TestDb
  } elseif ($KeepDb) {
    Write-Host "Leaving $containerName running (-KeepDb), reachable on 127.0.0.1:$Port. Remove it with: docker rm -f $containerName; docker network rm $networkName"
  }
}
exit $exitCode
