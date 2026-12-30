# 주식 게임 환경설정. '환경설정.bat'을 더블클릭하면 실행됩니다.
# -Check: 아무것도 바꾸지 않고 상태만 확인합니다.
param([switch]$Check)
$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch {}
Set-Location -LiteralPath $PSScriptRoot
$MinNode = 18
$RuleName = 'Stock Party Game'
$problems = @()

function Show-Step($text) { Write-Host ''; Write-Host $text -ForegroundColor Cyan }
function Show-Good($text) { Write-Host "  [확인] $text" -ForegroundColor Green }
function Show-Bad($text) { Write-Host "  [주의] $text" -ForegroundColor Yellow }
function Confirm-Step($text) {
  if ($Check) { return $false }
  return ((Read-Host "  $text (Y/N)") -match '^\s*(y|yes|ㅛ|예|네)\s*$')
}

function Find-Node {
  $cmd = Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
  if (-not $cmd) { return $null }
  $v = & $cmd.Source -p 'process.versions.node'
  if ($LASTEXITCODE -ne 0 -or -not $v) { return $null }
  return [pscustomobject]@{ Path = $cmd.Source; Version = "$v"; Major = [int]("$v".Split('.')[0]) }
}

function Update-SessionPath {
  $env:Path = (@([Environment]::GetEnvironmentVariable('Path', 'Machine'), [Environment]::GetEnvironmentVariable('Path', 'User')) | Where-Object { $_ }) -join ';'
}

# 이 컴퓨터의 node.exe로 들어오는 연결을 지금 네트워크에서 받아들이는지 봅니다.
function Get-FirewallState($program) {
  $rules = @(Get-NetFirewallApplicationFilter -Program $program -ErrorAction SilentlyContinue | Get-NetFirewallRule -ErrorAction SilentlyContinue |
    Where-Object { "$($_.Direction)" -eq 'Inbound' -and "$($_.Enabled)" -eq 'True' })
  $now = @(Get-NetConnectionProfile -ErrorAction SilentlyContinue | ForEach-Object { if ("$($_.NetworkCategory)" -like 'Domain*') { 'Domain' } else { "$($_.NetworkCategory)" } } | Select-Object -Unique)
  $here = { param($r) $p = "$($r.Profile)"; if ($p -eq 'Any') { return $true }; foreach ($n in $now) { if ($p -notmatch $n) { return $false } }; return $true }
  $touch = { param($r) $p = "$($r.Profile)"; if ($p -eq 'Any') { return $true }; foreach ($n in $now) { if ($p -match $n) { return $true } }; return $false }
  if ($rules | Where-Object { "$($_.Action)" -eq 'Block' -and (& $touch $_) }) { return 'block' }
  if ($rules | Where-Object { "$($_.Action)" -eq 'Allow' -and (& $here $_) }) { return 'allow' }
  return 'none'
}

Write-Host '주식 게임 환경설정' -ForegroundColor White
if ($Check) { Write-Host '확인만 합니다. 아무것도 바꾸지 않습니다.' }

Show-Step '1/4 게임 파일'
$need = 'server.js', 'stop.js', 'reset.js', 'package.json', 'lib\engine.js', 'lib\market.js', 'lib\results.js', 'public\player.js', 'public\tutorial.js', 'public\board.js', 'public\admin.js', 'public\common.js', 'public\style.css', '게임시작.bat'
$missing = @($need | Where-Object { -not (Test-Path -LiteralPath (Join-Path $PSScriptRoot $_)) })
if ($missing.Count) {
  Show-Bad "없는 파일: $($missing -join ', ')"
  Write-Host '  ZIP 파일의 압축을 모두 푼 뒤, 푼 폴더에서 다시 실행해 주세요.'
  exit 1
}
Show-Good '필요한 파일이 모두 있습니다'

Show-Step '2/4 Node.js'
$node = Find-Node
if (-not $node -or $node.Major -lt $MinNode) {
  if ($node) { Show-Bad "Node.js $($node.Version)은 오래된 버전입니다. $MinNode 이상이 필요합니다." } else { Show-Bad 'Node.js가 설치되어 있지 않습니다.' }
  if (-not (Get-Command winget.exe -ErrorAction SilentlyContinue)) {
    Write-Host '  https://nodejs.org 에서 LTS 버전을 설치한 뒤 다시 실행해 주세요.'
    exit 1
  }
  if (Confirm-Step 'Windows 패키지 관리자로 Node.js LTS를 설치할까요?') {
    & winget.exe install --id OpenJS.NodeJS.LTS --exact --source winget
    Update-SessionPath
    $node = Find-Node
  }
  if (-not $node -or $node.Major -lt $MinNode) {
    Show-Bad 'Node.js를 준비하지 못했습니다.'
    Write-Host '  https://nodejs.org 에서 LTS 버전을 설치한 뒤 다시 실행해 주세요. 방금 설치했다면 이 창을 닫고 다시 실행해 보세요.'
    exit 1
  }
}
Show-Good "Node.js $($node.Version)"

Show-Step '3/4 게임 시험'
$ErrorActionPreference = 'Continue'
$out = & $node.Path --test 2>&1 | ForEach-Object { "$_" }
$code = $LASTEXITCODE
$ErrorActionPreference = 'Stop'
$pass = ($out | Select-String -Pattern '^\S+ pass (\d+)' | Select-Object -Last 1)
if ($code -eq 0) {
  if ($pass) { Show-Good "시험 $($pass.Matches[0].Groups[1].Value)개를 모두 통과했습니다" } else { Show-Good '시험을 모두 통과했습니다' }
} else {
  Show-Bad '시험에 실패했습니다. 게임이 제대로 돌아가지 않을 수 있습니다.'
  $out | Where-Object { $_ -match '^\s*(✖|not ok|Error)' } | Select-Object -First 10 | ForEach-Object { Write-Host "    $_" }
  $problems += '게임 시험 실패'
}

Show-Step '4/4 휴대폰 접속 (Windows 방화벽)'
try { $state = Get-FirewallState $node.Path } catch { $state = 'unknown' }
if ($state -eq 'allow') { Show-Good '휴대폰이 접속할 수 있게 열려 있습니다' }
elseif ($state -eq 'unknown') { Show-Bad '방화벽 상태를 확인하지 못했습니다. 게임을 켤 때 방화벽 창이 뜨면 액세스 허용을 눌러 주세요.'; $problems += '방화벽 확인 못 함' }
else {
  if ($state -eq 'block') { Show-Bad '방화벽이 Node.js 접속을 막고 있어 휴대폰이 들어올 수 없습니다.' } else { Show-Bad '아직 휴대폰 접속이 허용되지 않았습니다.' }
  Write-Host '  허용하면 같은 와이파이의 기기만 게임 주소(3000~3010번 포트)로 들어올 수 있습니다.'
  if ($state -eq 'block') { Write-Host '  Node.js를 막아 둔 기존 방화벽 규칙은 끕니다.' }
  if (Confirm-Step '방화벽에서 허용할까요? 관리자 확인 창이 뜹니다.') {
    $q = $node.Path.Replace("'", "''")
    $job = @"
`$ErrorActionPreference = 'Stop'
try {
  Get-NetFirewallRule -DisplayName '$RuleName' -ErrorAction SilentlyContinue | Remove-NetFirewallRule
  Get-NetFirewallApplicationFilter -Program '$q' -ErrorAction SilentlyContinue | Get-NetFirewallRule | Where-Object { "`$(`$_.Direction)" -eq 'Inbound' -and "`$(`$_.Action)" -eq 'Block' } | Disable-NetFirewallRule
  New-NetFirewallRule -DisplayName '$RuleName' -Direction Inbound -Action Allow -Program '$q' -Protocol TCP -LocalPort 3000-3010 -RemoteAddress LocalSubnet -Profile Any | Out-Null
  exit 0
} catch { exit 1 }
"@
    $enc = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($job))
    try { Start-Process powershell.exe -Verb RunAs -Wait -WindowStyle Hidden -ArgumentList '-NoProfile', '-EncodedCommand', $enc } catch { Show-Bad '관리자 확인이 취소되었습니다.' }
    try { $state = Get-FirewallState $node.Path } catch { $state = 'unknown' }
  }
  if ($state -eq 'allow') { Show-Good '휴대폰 접속을 허용했습니다' } else { Show-Bad '게임을 켤 때 방화벽 창이 뜨면 액세스 허용을 눌러 주세요.'; $problems += '휴대폰 접속 허용 안 됨' }
}

Write-Host ''
if ($problems.Count) {
  Write-Host "확인할 것이 남았습니다: $($problems -join ', ')" -ForegroundColor Yellow
  exit 2
}
Write-Host '준비가 끝났습니다. 게임시작.bat을 더블클릭하면 게임이 켜집니다.' -ForegroundColor Green
exit 0
