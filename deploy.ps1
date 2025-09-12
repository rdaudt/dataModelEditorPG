<#
.SYNOPSIS
  Deploys the Vite build (dist/) to a Hugging Face Static Space.

.PARAMETER Space
  The space in `OWNER/SPACE_NAME` form, e.g. `rdaudt/dataModelEditor`.

.PARAMETER Token
  Hugging Face access token (write scope). If omitted, reads from $env:HF_TOKEN or prompts.

.PARAMETER Branch
  Target branch to push to (default: main).

.PARAMETER WorkDir
  Local clone path for the Space repo (default: ./.hf-space).

.PARAMETER ForcePush
  If set, push with --force-with-lease (useful if remote advanced or local clone diverged).

.NOTES
  - This script temporarily injects the token into the remote URL for pushing, then resets it to a safe URL.
  - Ensure your Vite base is set to './' for static hosting.
#>

param(
  [Parameter(Mandatory=$true)]
  [string]$Space,

  [string]$Token,

  [string]$Branch = 'main',

  [string]$WorkDir = (Join-Path -Path $PSScriptRoot -ChildPath '.hf-space'),

  [switch]$SkipBuild,

  [switch]$ForcePush
)

# Use a forgiving mode to avoid formatting/property issues in some environments
$ErrorActionPreference = 'Stop'

function Write-Info($msg) { Write-Host "[deploy] $msg" -ForegroundColor Cyan }
function Write-Warn($msg) { Write-Host "[deploy] $msg" -ForegroundColor Yellow }

# 1) Resolve token
if (-not $Token -or [string]::IsNullOrWhiteSpace($Token)) {
  if ($env:HF_TOKEN) { $Token = $env:HF_TOKEN }
}
if (-not $Token -or [string]::IsNullOrWhiteSpace($Token)) {
  $sec = Read-Host -AsSecureString -Prompt 'Enter Hugging Face write token (will not be stored)'
  $Token = [Runtime.InteropServices.Marshal]::PtrToStringAuto(
    [Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)
  )
}
if (-not $Token -or [string]::IsNullOrWhiteSpace($Token)) {
  throw 'No token provided. Set -Token or $env:HF_TOKEN.'
}

# 2) Validate paths and build
if (-not $SkipBuild) { Write-Info 'Building Vite app (npm run build)...' }
if (-not (Test-Path (Join-Path $PSScriptRoot 'package.json'))) {
  throw 'package.json not found. Run this script from the project root.'
}

if (-not $SkipBuild) {
  pushd $PSScriptRoot | Out-Null
  try {
    if ($IsWindows) {
      # Use cmd.exe to bypass PowerShell's npm.ps1 shim
      Write-Info 'Invoking build via cmd.exe: npm run build'
      & cmd.exe /d /s /c "npm run build"
      if ($LASTEXITCODE -ne 0) { throw "npm build failed with exit code $LASTEXITCODE" }
    } else {
      & npm run build
      if ($LASTEXITCODE -ne 0) { throw "npm build failed with exit code $LASTEXITCODE" }
    }
  } finally {
    popd | Out-Null
  }
} else {
  Write-Info 'Skipping build step (per -SkipBuild)'
}

$dist = Join-Path $PSScriptRoot 'dist'
if (-not (Test-Path $dist)) {
  throw "Build output not found at '$dist'"
}

# 3) Prepare local clone
$owner, $spaceName = $Space.Split('/')
if (-not $owner -or -not $spaceName) {
  throw "Invalid -Space '$Space'. Use 'OWNER/SPACE_NAME'."
}

$safeRepoUrl = "https://huggingface.co/spaces/$Space"
$authRepoUrl = "https://${owner}:${Token}@huggingface.co/spaces/$Space"

if (-not (Test-Path $WorkDir)) {
  Write-Info "Cloning Space repo to '$WorkDir'..."
  git clone $safeRepoUrl $WorkDir
} else {
  Write-Info "Reusing existing clone at '$WorkDir'"
}

pushd $WorkDir | Out-Null
try {
  # Ensure the local clone's origin points to the target Space before any fetch
  try {
    $currentRemote = (git remote get-url origin).Trim()
  } catch {
    $currentRemote = ''
  }
  if ([string]::IsNullOrWhiteSpace($currentRemote)) {
    Write-Info "Setting origin to $safeRepoUrl"
    git remote add origin $safeRepoUrl
  } elseif ($currentRemote -ne $safeRepoUrl) {
    Write-Info "Resetting origin remote to target Space..."
    git remote set-url origin $safeRepoUrl
  }

  # Ensure clean state on target branch
  $syncOk = $true
  & git fetch origin $Branch
  if ($LASTEXITCODE -ne 0) { $syncOk = $false }
  if ($syncOk) {
    & git checkout -B $Branch origin/$Branch
    if ($LASTEXITCODE -ne 0) { $syncOk = $false }
  }
  if ($syncOk) {
    & git reset --hard origin/$Branch
    if ($LASTEXITCODE -ne 0) { $syncOk = $false }
  }
  if (-not $syncOk) {
    Write-Warn "Remote sync/checkout failed (likely conflicts). Re-cloning Space repo..."
    popd | Out-Null
    try { Remove-Item -Recurse -Force -LiteralPath $WorkDir } catch { Write-Warn "Failed removing '$WorkDir' on first try: $_" }
    Write-Info "Cloning Space repo to '$WorkDir'..."
    git clone $safeRepoUrl $WorkDir
    pushd $WorkDir | Out-Null
    & git fetch origin $Branch
    & git checkout -B $Branch origin/$Branch 2>$null
    if ($LASTEXITCODE -ne 0) { & git checkout -B $Branch }
    & git reset --hard origin/$Branch 2>$null | Out-Null
  }

  # 4) Clean everything except .git
  Write-Info 'Clearing repo contents (except .git)...'
  Get-ChildItem -Force | Where-Object { $_.Name -ne '.git' } | ForEach-Object {
    Remove-Item -Recurse -Force -LiteralPath $_.FullName
  }

  # 5) Copy dist/* into repo root
  Write-Info 'Copying build artifacts...'
  Copy-Item -Path (Join-Path $dist '*') -Destination . -Recurse -Force

  # 5.1) Ensure README with Spaces config for static hosting (must be README.md, lowercase)
  $readmeLower = Join-Path (Get-Location) 'README.md'
  $readmeUpper = Join-Path (Get-Location) 'README.MD'
  if ((Test-Path $readmeUpper) -and -not (Test-Path $readmeLower)) {
    Write-Info 'Renaming README.MD -> README.md'
    Move-Item -Force -LiteralPath $readmeUpper -Destination $readmeLower
  }
  if (-not (Test-Path $readmeLower)) {
    $title = $spaceName
    $yaml = @"
---
title: $title
emoji: "🧩"
colorFrom: indigo
colorTo: blue
sdk: static
app_file: index.html
pinned: false
---
"@
    Set-Content -Path $readmeLower -Value $yaml -Encoding UTF8
    Write-Info 'Created README.md with static Space config.'
  }

  # 6) Commit changes if any
  git add -A
  $status = git status --porcelain
  if ([string]::IsNullOrWhiteSpace($status)) {
    Write-Info 'Nothing to commit (no changes)'
  } else {
    git commit -m ("Deploy $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')")
  }

  # 7) Push using tokened remote URL, then reset to safe URL
  Write-Info 'Pushing to Hugging Face Space...'
  git remote set-url origin $authRepoUrl
  if ($ForcePush) {
    Write-Warn 'Force-pushing with --force-with-lease (per -ForcePush)'
    git push --force-with-lease origin $Branch
  } else {
    git push origin $Branch
  }
  git remote set-url origin $safeRepoUrl
  if ($LASTEXITCODE -ne 0) {
    throw 'Push to Hugging Face Space failed (non fast-forward or other error).'
  }
  Write-Host "`nDeploy complete. Visit: https://huggingface.co/spaces/$Space`n" -ForegroundColor Green
} finally {
  popd | Out-Null
}
