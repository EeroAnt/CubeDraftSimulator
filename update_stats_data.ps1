<#
.SYNOPSIS
    Regenerates CubeStats data.json and pushes it to a new branch for a PR into main.

.DESCRIPTION
    1. Checks that the working tree is clean.
    2. Updates main from GitHub (fast-forward only).
    3. Creates a date-stamped branch, e.g. data-update-20261217-1912.
    4. Runs the ETL (CubeStats/CubeStatsData/main.py).
    5. Commits and pushes data.json, if it changed, and prints a link for opening the PR.
    6. Returns to the branch you started on and deletes the local data branch.

    Stops at the first failing step. If something fails before the push, data.json
    is restored and the local data branch is removed, so main stays untouched.

.PARAMETER Python
    Python command to run the ETL with. Default: python3.

.EXAMPLE
    .\update_stats_data.ps1
    .\update_stats_data.ps1 -Python py
#>
param(
    [string]$Python = 'python3'
)

$ErrorActionPreference = 'Stop'

$repoRoot  = $PSScriptRoot
$dataDir   = Join-Path $repoRoot 'CubeStats\CubeStatsData'
$dataFile  = 'CubeStats/CubeStatsData/data.json'
$branch    = 'data-update-' + (Get-Date -Format 'yyyyMMdd-HHmm')
$compareUrl = "https://github.com/EeroAnt/CubeDraftSimulator/compare/main...$branch" + '?expand=1'

# Runs a block holding one native command and throws if it exits with a non-zero code.
# (PowerShell 5.1 does not stop on failing native commands by itself.) A script block
# is used so arguments such as -b, -m and -- reach git unchanged.
function Invoke-Checked {
    param([Parameter(Mandatory = $true)][scriptblock]$Block)
    & $Block
    if ($LASTEXITCODE -ne 0) {
        throw "'$($Block.ToString().Trim())' failed with exit code $LASTEXITCODE."
    }
}

Push-Location $repoRoot
$startBranch   = $null
$branchCreated = $false
$pushed        = $false
$failed        = $false

try {
    # --- Preconditions -------------------------------------------------------
    if (-not (Get-Command git -ErrorAction SilentlyContinue)) { throw 'git was not found on PATH.' }
    if (-not (Get-Command $Python -ErrorAction SilentlyContinue)) {
        throw "'$Python' was not found on PATH. Try: .\update_stats_data.ps1 -Python py"
    }

    $startBranch = (& git rev-parse --abbrev-ref HEAD).Trim()
    if ($LASTEXITCODE -ne 0) { throw 'This folder is not a git repository.' }

    $dirty = & git status --porcelain
    if ($dirty) {
        Write-Host 'You have uncommitted changes. Commit or stash them first:' -ForegroundColor Red
        $dirty | ForEach-Object { Write-Host "  $_" }
        throw 'Working tree is not clean.'
    }

    & git show-ref --verify --quiet "refs/heads/$branch"
    if ($LASTEXITCODE -eq 0) { throw "Branch '$branch' already exists locally. Wait a minute or delete it." }

    # --- Update main and branch off -----------------------------------------
    Write-Host 'Updating main from GitHub...' -ForegroundColor Cyan
    Invoke-Checked { git checkout main }
    Invoke-Checked { git pull --ff-only origin main }

    Invoke-Checked { git checkout -b $branch }
    $branchCreated = $true

    # --- Run the ETL ---------------------------------------------------------
    Write-Host 'Generating data.json (this can take a while)...' -ForegroundColor Cyan
    Push-Location $dataDir
    try {
        Invoke-Checked { & $Python main.py }
    }
    finally {
        Pop-Location
    }

    # --- Commit and push -----------------------------------------------------
    & git diff --quiet -- $dataFile
    if ($LASTEXITCODE -eq 0) {
        Write-Host 'data.json did not change. Nothing to commit.' -ForegroundColor Yellow
        return
    }

    $other = & git status --porcelain | Where-Object { $_ -notmatch [regex]::Escape($dataFile) }
    if ($other) {
        Write-Host 'Note: the ETL changed other files too. Only data.json is committed:' -ForegroundColor Yellow
        $other | ForEach-Object { Write-Host "  $_" }
    }

    Invoke-Checked { git add -- $dataFile }
    Invoke-Checked { git commit -m "Update CubeStats data ($(Get-Date -Format 'yyyy-MM-dd'))" }

    Write-Host "Pushing $branch to GitHub..." -ForegroundColor Cyan
    $pushOk = $false
    for ($attempt = 1; $attempt -le 3 -and -not $pushOk; $attempt++) {
        & git push -u origin $branch
        if ($LASTEXITCODE -eq 0) { $pushOk = $true }
        elseif ($attempt -lt 3) {
            Write-Host "Push failed, retrying in $($attempt * 5) s..." -ForegroundColor Yellow
            Start-Sleep -Seconds ($attempt * 5)
        }
    }
    if (-not $pushOk) {
        throw "Push failed. The commit is kept on local branch '$branch'; push it later with: git push -u origin $branch"
    }
    $pushed = $true

    Write-Host ''
    Write-Host 'Data pushed to GitHub. Open the PR here:' -ForegroundColor Green
    Write-Host "  $compareUrl"
}
catch {
    Write-Host ''
    Write-Host "FAILED: $($_.Exception.Message)" -ForegroundColor Red
    $failed = $true
}
finally {
    # Cleanup is best effort: don't let a git message on stderr stop it.
    $ErrorActionPreference = 'Continue'
    # Throw away a half-written or uncommitted data.json, then go back where we started.
    if ($branchCreated) {
        & git checkout -- $dataFile
    }
    if ($startBranch -and $startBranch -ne 'HEAD') {
        & git checkout $startBranch | Out-Null
    }
    # Delete the local branch if it was pushed or holds nothing new.
    # If the push failed, keep it so the commit isn't lost.
    if ($branchCreated) {
        $ahead = [int](& git rev-list --count "main..$branch")
        if ($pushed -or $ahead -eq 0) {
            & git branch -D $branch | Out-Null
        }
    }
    Pop-Location
}

if ($failed) { exit 1 }