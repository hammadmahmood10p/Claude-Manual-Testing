# QA Workbench setup for Windows. Run it with setup.cmd (double-click) from the workspace folder.
# Safe to run again at any time (after an update, or to re-check): it only adds what is missing and never
# touches your credentials (.env), your stories or your profile once they exist.
#
#   setup.cmd                       interactive
#   setup.cmd -Name "Sarah Mitchell" -NoShortcut -Yes    no questions (used for testing)
param(
  [string]$Name = '',
  [switch]$NoShortcut,
  [switch]$Yes
)

$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
$App = Join-Path $Root 'qa-workbench'
$problems = New-Object System.Collections.Generic.List[string]

function Step($text) { Write-Host ''; Write-Host "== $text" -ForegroundColor Yellow }
function Ok($text) { Write-Host "   [OK] $text" -ForegroundColor Green }
function Warn($text) { Write-Host "   [!!] $text" -ForegroundColor DarkYellow; $script:problems.Add($text) }
function Info($text) { Write-Host "        $text" }
function Ask($question) {
  if ($Yes) { return $true }
  $a = Read-Host "   $question (Y/N)"
  return $a -match '^(y|yes)$'
}
function WriteUtf8($path, $text) { [System.IO.File]::WriteAllText($path, $text, (New-Object System.Text.UTF8Encoding $false)) }

Write-Host ''
Write-Host 'QA Workbench setup' -ForegroundColor Yellow
Write-Host "Workspace: $Root"

# 1. Node.js -------------------------------------------------------------------------------------------
Step 'Node.js (version 20 or newer)'
$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) {
  Warn 'Node.js is not installed.'
  Info 'Install the LTS version from https://nodejs.org (keep all default options), then close this window and run setup.cmd again.'
  Read-Host '   Press Enter to close'
  exit 1
}
$nodeVersion = (& node -v).Trim()
$major = [int]($nodeVersion.TrimStart('v').Split('.')[0])
if ($major -lt 20) {
  Warn "Node.js $nodeVersion is too old."
  Info 'Install the current LTS from https://nodejs.org, then run setup.cmd again.'
  Read-Host '   Press Enter to close'
  exit 1
}
Ok "Node.js $nodeVersion"

# 2. Google Chrome ---------------------------------------------------------------------------------------
Step 'Google Chrome'
$chromePaths = @(
  (Join-Path $env:ProgramFiles 'Google\Chrome\Application\chrome.exe'),
  (Join-Path ${env:ProgramFiles(x86)} 'Google\Chrome\Application\chrome.exe'),
  (Join-Path $env:LOCALAPPDATA 'Google\Chrome\Application\chrome.exe')
)
$chrome = $chromePaths | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
if ($chrome) { Ok "Chrome found ($chrome)" } else { Warn 'Google Chrome is not installed. Install it from https://www.google.com/chrome and run setup.cmd again.' }

# 3. Claude Code -----------------------------------------------------------------------------------------
Step 'Claude Code (the engine; uses your own Claude login)'
$claude = Join-Path $env:USERPROFILE '.local\bin\claude.exe'
if (-not (Test-Path $claude)) {
  $onPath = Get-Command claude -ErrorAction SilentlyContinue
  if ($onPath) { $claude = $onPath.Source }
}
if (-not (Test-Path $claude)) {
  Warn 'Claude Code is not installed.'
  if (Ask 'Install Claude Code now with the official installer from claude.ai?') {
    Invoke-RestMethod https://claude.ai/install.ps1 | Invoke-Expression
    $claude = Join-Path $env:USERPROFILE '.local\bin\claude.exe'
  } else {
    Info 'Install it later in PowerShell with:  irm https://claude.ai/install.ps1 | iex'
  }
}
if (Test-Path $claude) {
  Ok "Claude Code installed ($claude)"
  $auth = $null
  try { $auth = (& $claude auth status 2>$null | Out-String) | ConvertFrom-Json } catch { }
  if ($auth -and $auth.loggedIn) {
    Ok "Signed in as $($auth.email)"
  } else {
    Warn 'Claude Code is not signed in.'
    Info 'Open a new PowerShell window, type  claude  and press Enter, then type  /login  and sign in with your Claude account.'
    Info 'Choose your Claude subscription (Team / Enterprise / Pro / Max), not an API key.'
  }
}
if ($env:ANTHROPIC_API_KEY) {
  Warn 'The ANTHROPIC_API_KEY environment variable is set on this PC. The app ignores it and always uses your Claude login, but VS Code may not; remove it unless you need it.'
}

# 4. Packages --------------------------------------------------------------------------------------------
Step 'Installing packages (first time takes a few minutes)'
Push-Location $Root
try {
  & npm.cmd install --no-fund --no-audit --loglevel=error
  if ($LASTEXITCODE -ne 0) { throw 'npm install failed in the workspace folder' }
  Ok 'Workspace packages (reports, smoke checks)'
} finally { Pop-Location }
Push-Location $App
try {
  & npm.cmd install --no-fund --no-audit --loglevel=error
  if ($LASTEXITCODE -ne 0) { throw 'npm install failed in qa-workbench' }
  Ok 'QA Workbench packages'
  & npm.cmd run build --silent
  if ($LASTEXITCODE -ne 0) { throw 'Building the QA Workbench screens failed' }
  Ok 'QA Workbench screens built'
} finally { Pop-Location }
Push-Location $Root
try {
  & npx.cmd -y '@playwright/mcp@latest' --version *> $null
  if ($LASTEXITCODE -eq 0) { Ok 'Playwright browser tools downloaded' } else { Warn 'Could not download the Playwright browser tools (npx @playwright/mcp). Check your internet / proxy and run setup.cmd again.' }
} finally { Pop-Location }

# 5. Your profile ----------------------------------------------------------------------------------------
Step 'Your profile (user.json, this PC only)'
$userFile = Join-Path $Root 'user.json'
$user = $null
if (Test-Path $userFile) { try { $user = Get-Content $userFile -Raw | ConvertFrom-Json } catch { $user = $null } }
if ($user -and $user.name) {
  Ok "Reports will say: Tested by $($user.name)"
} else {
  if (-not $Name -and -not $Yes) { $Name = Read-Host '   Your full name as it should appear on reports (e.g. Sarah Mitchell)' }
  $obj = [ordered]@{ name = $Name.Trim(); browser = 'Google Chrome'; viewport = '1440x900' }
  WriteUtf8 $userFile (($obj | ConvertTo-Json) + "`n")
  if ($Name.Trim()) { Ok "Saved. Reports will say: Tested by $($Name.Trim())" } else { Warn 'No name saved yet. Add it later in the app under Profile & setup.' }
}

# 6. Credentials file ------------------------------------------------------------------------------------
Step 'Credentials file (.env, this PC only, never shared)'
$envFile = Join-Path $Root '.env'
if (Test-Path $envFile) {
  Ok '.env exists (left as it is)'
} elseif (Test-Path (Join-Path $Root '.env.example')) {
  Copy-Item (Join-Path $Root '.env.example') $envFile
  Ok '.env created from .env.example with empty values'
  Info 'Fill in the values in the app: Project > Settings > Credentials (values are never shown back).'
} else {
  WriteUtf8 $envFile "# Credentials: <PROJECT PREFIX><NAME>=value. Fill them in the app: Project > Settings > Credentials.`n"
  Ok '.env created (empty)'
}

# 7. Desktop shortcut ------------------------------------------------------------------------------------
if (-not $NoShortcut) {
  Step 'Desktop shortcut'
  if (Ask 'Create a "QA Workbench" shortcut on your desktop?') {
    $lnk = Join-Path ([Environment]::GetFolderPath('Desktop')) 'QA Workbench.lnk'
    $ws = New-Object -ComObject WScript.Shell
    $s = $ws.CreateShortcut($lnk)
    $s.TargetPath = Join-Path $App 'start.cmd'
    $s.WorkingDirectory = $App
    $s.WindowStyle = 7
    $s.Description = 'Start QA Workbench'
    if ($chrome) { $s.IconLocation = "$chrome,0" }
    $s.Save()
    Ok "Shortcut created: $lnk"
  }
}

# Summary ------------------------------------------------------------------------------------------------
Write-Host ''
if ($problems.Count -eq 0) {
  Write-Host 'All set.' -ForegroundColor Green
} else {
  Write-Host "Almost there. $($problems.Count) thing(s) to finish:" -ForegroundColor DarkYellow
  foreach ($p in $problems) { Write-Host "  - $p" }
}
Write-Host ''
Write-Host 'Next:'
Write-Host '  1. Start the app: double-click "QA Workbench" on the desktop (or qa-workbench\start.cmd).'
Write-Host '  2. In the app open "Profile & setup" and check that every setup check is green.'
Write-Host '  3. Open your project > Settings > Credentials and fill in the logins your lead gave you.'
Write-Host '  4. Run Project > Smoke checks once to confirm the logins work.'
Write-Host '  The full guide is in the app under Guides, and in docs\setup-guide.md.'
Write-Host ''
if (-not $Yes) { Read-Host 'Press Enter to close' | Out-Null }
