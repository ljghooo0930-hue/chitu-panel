# Muse Dispatch per-task runner v2.5 (2026-12-03, Q29 tail: signal word + WTREE INVALID_REF).
# OPS NOTE (executor scripts): run-task.ps1 / watcher.ps1 / config.ps1 may ONLY be edited
# with UTF-8-explicit read/write (UTF-8 BOM preserved, CRLF preserved). Never write them
# back with the console default encoding - that corrupt-once accident already happened
# (2026-12-03, run-task.ps1 restored whole). No .bat swaps while tasks run.
# v2.5: WTREE signal words now include the warehouse word; a WTREE/WTREE2 value that is
# not a full 40-char commit SHA is blocked as WTREE_INVALID_REF (same level as WTREE_MISSING).
# v2.6 (2026-12-03, R2 jia): when the book header carries JW=<registry no>,
# the runner appends a registry-format START line (tab-separated: START,
# no, slot, ISO time, pid:<dispatch process id>) right after the agent
# process launches. Slot map: codex line = CO, wb line = WO. The classic
# START line is NOT changed; Tokyo jw verifies the pid on this machine
# over the reverse SSH channel.
# v2.7 (2026-12-04, boss order): task-book machine gate in the runner body -
# a book whose body (after the MODE= machine line) does not open with the
# standing first line, or that contains clone-the-whole-repo wording, is
# blocked as GATE BLOCKED before the agent ever launches.
# v2.8 (2026-12-04, calibration): banned-phrase scan widened with the storm
# book's verbatim phrasings; header directive lines are excluded from the
# body scan (they are dispatcher format, not body instructions).
# Muse Dispatch per-task runner v2.3 (2026-12-01, 取经第7趟路2托管 hooks).
# v2.3 fixes the exit-code capture: PowerShell Start-Process -PassThru NEVER
# populates .ExitCode unless -Wait is used (probe11: poll+WaitForExit+Refresh all
# returned NULL, even for `exit 3`; only -Wait and .NET Process::Start return it).
# This file now launches via [System.Diagnostics.Process]::Start with cmd.exe doing
# the file redirection (< task, > events, 2> err), so $proc.ExitCode is real.
# Writes outbox\<name>.status.txt (START/END/EXIT/SECONDS + signal lines, see below),
# outbox\<name>.result.txt (final agent message / WB result text),
# outbox\<name>.events.jsonl (raw --json / stream-json event stream, kept as evidence),
# outbox\<name>.err.txt; moves the task file into done\ when finished.
# Codex signals ALSO go to signals\codex-signals.jsonl (one JSON object per line,
# schema: ts, signal, source, task, session_id, detail) - written both by this file
# (stream: thread.started / turn.completed / turn.failed / error / exit) and by the
# managed hook script hooks\codex_signal.py (hook: SessionStart / PermissionRequest /
# Stop / SessionEnd). That JSONL file is the Codex signal table; the outbox status.txt
# lines are kept as-is for the patrol.
# Codex line: each task runs in its own workdir\<name>\ subfolder so parallel
# tasks never share a working directory. WorkBuddy line: same (2026-11-30 WB
# 5-parallel change) - each task gets its own workdir\<name>\ subfolder.
#
# Signal lines appended to the status file (the patrol reads this file; the old
# START/END/EXIT/SECONDS lines are unchanged, with HOLD records allowed before START):
#   SESSION <ts> <thread/session id>  session actually started (thread.started)
#   AUTH_WAIT <ts> <tool/detail>      approval/permission requested (hook PermissionRequest,
#                                     an approval event in the stream, or WB permission_denials)
#   DONE <ts> <detail>                turn finished ok (Codex turn.completed / WB result subtype=success)
#   ERROR <ts> <detail>               turn failed / stream error / no result event / non-zero exit
#   TIMEOUT <ts> <detail>             WB only: no result event within $WBTimeoutSeconds (run killed)
#   HOOK <ts> <event> <detail>        written by wb-hook-signal.ps1 (WB only, NOT here)
#   (Codex hooks no longer write HOOK lines: the managed hook script
#   hooks\codex_signal.py writes JSON lines to signals\codex-signals.jsonl instead.
#   codex-hook-signal.ps1 is superseded and unreferenced since 2026-12-01.)
# Two signal sources feed the status file: the --json / stream-json event stream parsed
# live by this file, and the CodeBuddy hooks (SessionStart, PermissionRequest,
# Stop, StopFailure, SessionEnd) that append HOOK lines directly. The Codex side feeds
# the signals JSONL table instead (this file + the managed hook script).
#
# WB completion rule (2026-12-01, probe wb-probe-signal-20261201): a run counts as done
# ONLY when the stream yields a result event with subtype=success and is_error=false.
# Wall-clock guard: no result event within $WBTimeoutSeconds -> TIMEOUT, process killed.
#
# v2.4 (2026-12-02 root-fix): executor-side worktree provisioning. A task book
# may carry header directives in its first 10 lines (stripped before the agent
# sees the book): WTREE=<ref> makes the executor create a worktree of the
# mother repo (muse-line-repo) at workdir\<name>\repo (repo-a when WTREE2 is
# also given), WTREE2=<ref> adds workdir\<name>\repo-b for gate A/B pairs on
# the SAME mother, WTBRANCH=<name> puts the first tree on that new branch
# instead of detached HEAD. The mother is a shallow clone used as a shared
# object store: a base ref not already present is fetched into the mother on
# demand (branch name or full SHA); if it still cannot be resolved the task
# stops with WTREE_FAIL - never a silent full clone. At END the executor
# removes each provisioned tree that is clean and fully pushed (or untouched)
# and flags WTREE_KEPT for dirty / unpushed trees instead of deleting work.
#
# No .bat is called any more: run-codex.bat / run-wb.bat cannot take --json / stream-json
# flags, and .bat files must never be swapped while a task runs (cmd re-reads by byte
# offset). This file invokes codex.cmd / codebuddy.cmd directly with the same environment
# the .bat files used to set. The .bat files stay untouched for manual use.
param(
    [Parameter(Mandatory=$true)][string]$Line,
    [Parameter(Mandatory=$true)][string]$TaskPath
)
$ErrorActionPreference = 'Continue'
$base       = 'C:\Users\Administrator\muse-dispatch'
$outbox     = Join-Path $base 'outbox'
$doneDir    = Join-Path $base 'done'
$logPath    = Join-Path $base 'logs\watcher.log'
$gateLogPath = Join-Path $base 'logs\gate-blocks.log'
$name       = [System.IO.Path]::GetFileNameWithoutExtension($TaskPath)
$statusPath = Join-Path $outbox "$name.status.txt"
$resultPath = Join-Path $outbox "$name.result.txt"
$errPath    = Join-Path $outbox "$name.err.txt"
$eventsPath = Join-Path $outbox "$name.events.jsonl"
$signalsDir  = Join-Path $base 'signals'
$signalsPath = Join-Path $signalsDir 'codex-signals.jsonl'
$motherRepo = Join-Path $base 'muse-line-repo-full'
$gitExe     = 'C:\Program Files\Git\cmd\git.exe'
$script:provisionedTrees = @()   # @{ Path; Ref; Sha } trees THIS run created
$script:jwNo = $null              # R2: registry no from book header directive JW=<no> (null = no JW line)
$WBTimeoutSeconds = 7200

function Log($msg) {
    try { Add-Content -Path $logPath -Value ('{0} [run-task] {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $msg) -Encoding UTF8 } catch {}
}
$ledgerHook = 'D:\chitu-panel-dev\chitu-ledger-service\common-ledger-monitor.ps1'
if (Test-Path -LiteralPath $ledgerHook) {
    try { . $ledgerHook } catch { Log "common ledger hook failed: $($_.Exception.Message)" }
}
$receiptTicket = $name
$receiptFailure = $null
function Write-PlatformReceipt($kind, $note, $ref) {
    try {
        $device = if ($env:CHITU_RECEIPT_DEVICE) { $env:CHITU_RECEIPT_DEVICE } else { $env:COMPUTERNAME }
        $seat = if ($Line -eq 'codex') { 'CO' } else { 'WO' }
        # The platform note is one line, including when the exception is multiline.
        $note = ($note -replace '[\r\n\x0b\x0c\x1c-\x1e\x85\u2028\u2029]+', ' ').Trim()
        $receiptScript = Join-Path $PSScriptRoot 'receipts-kit\supervisor\receipt.ps1'
        $receiptArgs = @{ Ticket = $receiptTicket; Kind = $kind; Device = $device; Seat = $seat; Note = $note }
        if ($ref) { $receiptArgs.ResultRef = $ref }
        $seq = & $receiptScript @receiptArgs
        Log "platform receipt ticket=$receiptTicket kind=$kind exit=$LASTEXITCODE seq=$seq"
    } catch { Log "platform receipt ticket=$receiptTicket kind=$kind failed: $($_.Exception.Message)" }
}
function NowStamp { (Get-Date).ToString('yyyy-MM-dd HH:mm:ss') }
function Status($msg) {
    # Hook scripts append to this same file concurrently; retry briefly on collision.
    for ($i = 0; $i -lt 5; $i++) {
        try { Add-Content -Path $statusPath -Value $msg -Encoding UTF8 -ErrorAction Stop; return } catch { Start-Sleep -Milliseconds 100 }
    }
    Log "status write failed: $msg"
}
function Write-JwStart($procId) {
    # R2 (2026-12-03): registry-format START line for Tokyo jw, appended in
    # addition to the classic START line (which is never touched). Only
    # written when the book header carried JW=<no>.
    if (-not $script:jwNo) { return }
    $slot = if ($Line -eq 'codex') { 'CO' } else { 'WO' }
    Status ("START`t$($script:jwNo)`t$slot`t$((Get-Date).ToString('o'))`tpid:$procId")
}
function Write-Signal($signal, $source, $detail, $sessionId) {
    # One JSON line into the Codex signal table (signals\codex-signals.jsonl).
    # Same schema as hooks\codex_signal.py. Retry briefly: the hook script appends
    # to this same file concurrently.
    try {
        $rec = [ordered]@{
            ts = (NowStamp); signal = $signal; source = $source; task = $name
            session_id = $sessionId; detail = $detail
        }
        $line = ($rec | ConvertTo-Json -Compress)
        for ($i = 0; $i -lt 5; $i++) {
            try {
                [System.IO.File]::AppendAllText($signalsPath, $line + "`n", (New-Object System.Text.UTF8Encoding($false)))
                return
            } catch { Start-Sleep -Milliseconds 100 }
        }
        Log "signal write failed: $line"
    } catch { Log "signal build failed: $($_.Exception.Message)" }
}
function New-TailState {
    return @{ Offset = 0; Leftover = ''; Decoder = [System.Text.Encoding]::UTF8.GetDecoder() }
}
function Read-NewLines($path, $st) {
    $lines = @()
    if (-not (Test-Path $path)) { return $lines }
    try {
        $fs = [System.IO.File]::Open($path, 'Open', 'Read', 'ReadWrite')
        try {
            if ($fs.Length -lt $st.Offset) { $st.Offset = 0; $st.Leftover = '' }
            $fs.Seek($st.Offset, [System.IO.SeekOrigin]::Begin) | Out-Null
            $n = $fs.Length - $st.Offset
            if ($n -le 0) { return $lines }
            $bytes = New-Object byte[] $n
            $read = $fs.Read($bytes, 0, $n)
            $st.Offset += $read
            $chars = New-Object char[] ($read * 2 + 16)
            $cc = $st.Decoder.GetChars($bytes, 0, $read, $chars, 0, $false)
            $text = $st.Leftover
            if ($cc -gt 0) { $text += (-join $chars[0..($cc - 1)]) }
            $parts = $text -split "`n"
            $st.Leftover = $parts[$parts.Count - 1]
            for ($i = 0; $i -lt $parts.Count - 1; $i++) { $lines += $parts[$i].TrimEnd("`r") }
        } finally { $fs.Close(); $fs.Dispose() }
    } catch { Log "tail read failed: $($_.Exception.Message)" }
    return $lines
}
function Get-ErrText($ev) {
    if ($null -ne $ev.error) {
        if ($null -ne $ev.error.message) { return '' + $ev.error.message }
        return '' + $ev.error
    }
    if ($null -ne $ev.message) { return '' + $ev.message }
    return ''
}
function Start-DispatchProcess($arguments) {
    # Launch via .NET, NOT Start-Process: Start-Process -PassThru never populates
    # .ExitCode without -Wait (probe11), while .NET Process::Start + WaitForExit
    # returns the real code. cmd.exe does the file redirection (< task, > events,
    # 2> err), so no .NET stream pumping is needed. $arguments is the text after
    # cmd /c, wrapped as "/c ""<inner>""" (cmd strips the outer pair).
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = 'cmd.exe'
    $psi.Arguments = $arguments
    $psi.UseShellExecute = $false
    $psi.CreateNoWindow = $false
    # 2026-12-07 popup fix (boss order): do NOT CreateNoWindow here. The watcher
    # starts run-task.ps1 with -WindowStyle Hidden, so this process owns a hidden
    # console. CreateNoWindow=$true left cmd/codex console-less, and every console
    # grandchild Codex spawned (node helpers, cmd /c tools) then allocated a NEW
    # VISIBLE console window on the interactive desktop. With $false the whole
    # task tree inherits the one hidden console and nothing pops up.
    $psi.WindowStyle = [System.Diagnostics.ProcessWindowStyle]::Hidden
    return [System.Diagnostics.Process]::Start($psi)
}

$codexState = @{ SessionSeen = $false; DoneSeen = $false; ErrorSeen = $false; LastMessage = ''; ErrorText = ''; SessionId = $null }
function Process-CodexEvent($line) {
    if ([string]::IsNullOrWhiteSpace($line)) { return }
    try { $ev = $line | ConvertFrom-Json -ErrorAction Stop } catch { return }
    $t = '' + $ev.type
    $ts = NowStamp
    switch -Wildcard ($t) {
        'thread.started' {
            if (-not $codexState.SessionSeen) {
                $codexState.SessionSeen = $true; $codexState.SessionId = '' + $ev.thread_id
                Status "SESSION $ts $($ev.thread_id)"
                Write-Signal 'started' 'stream:thread.started' '' $codexState.SessionId
            }
        }
        'turn.completed' {
            $det = ''
            if ($null -ne $ev.usage) { $det = " in=$($ev.usage.input_tokens) out=$($ev.usage.output_tokens)" }
            $codexState.DoneSeen = $true
            Status "DONE $ts turn.completed$det"
            Write-Signal 'done' 'stream:turn.completed' $det.Trim() $codexState.SessionId
        }
        'turn.failed' {
            $m = Get-ErrText $ev; $codexState.ErrorSeen = $true; $codexState.ErrorText = $m
            Status "ERROR $ts turn.failed $m"
            Write-Signal 'error' 'stream:turn.failed' $m $codexState.SessionId
        }
        'error' {
            $m = Get-ErrText $ev; $codexState.ErrorSeen = $true; $codexState.ErrorText = $m
            Status "ERROR $ts error $m"
            Write-Signal 'error' 'stream:error' $m $codexState.SessionId
        }
        'item.completed' {
            $it = $ev.item
            if ($null -ne $it -and ('' + $it.type) -eq 'agent_message') { $codexState.LastMessage = '' + $it.text }
        }
        '*approval*' {
            Status "AUTH_WAIT $ts $t"
            Write-Signal 'auth_wait' "stream:$t" '' $codexState.SessionId
        }
    }
}

$wbState = @{ ResultSeen = $false; ResultOk = $false; ResultText = ''; ErrorSeen = $false }
function Process-WBEvent($line) {
    if ([string]::IsNullOrWhiteSpace($line)) { return }
    try { $ev = $line | ConvertFrom-Json -ErrorAction Stop } catch { return }
    $t = '' + $ev.type
    $ts = NowStamp
    if ($t -eq 'result') {
        $wbState.ResultSeen = $true
        $ok = ((-not $ev.is_error) -and (('' + $ev.subtype) -eq 'success'))
        $wbState.ResultOk = $ok
        $wbState.ResultText = '' + $ev.result
        if ($ok) {
            Status "DONE $ts result success turns=$($ev.num_turns) ms=$($ev.duration_ms)"
        } else {
            $wbState.ErrorSeen = $true
            Status "ERROR $ts result subtype=$($ev.subtype) is_error=$($ev.is_error)"
        }
        $denials = $ev.permission_denials
        if ($null -ne $denials -and @($denials).Count -gt 0) {
            Status "AUTH_WAIT $ts permission_denials=$(@($denials) | ConvertTo-Json -Compress)"
        }
    }
    elseif ($t -like '*permission*') { Status "AUTH_WAIT $ts $t" }
}

# --- v2.4 worktree provisioning ---------------------------------------------
function Invoke-MotherGit($argList) {
    $o = & $gitExe -C $motherRepo @argList 2>&1
    return @{ Out = (($o | ForEach-Object { '' + $_ }) -join "`n"); Code = $LASTEXITCODE }
}
function Resolve-MotherRef($ref) {
    foreach ($cand in @($ref, "origin/$ref")) {
        $r = Invoke-MotherGit @('rev-parse', '--verify', "$cand^{commit}")
        if ($r.Code -eq 0) { return $r.Out.Trim() }
    }
    Log "wtree: ref '$ref' not in mother; fetching from origin"
    $f = Invoke-MotherGit @('fetch', '--no-tags', 'origin', $ref)
    Log "wtree: fetch '$ref' exit=$($f.Code)"
    foreach ($cand in @($ref, "origin/$ref")) {
        $r = Invoke-MotherGit @('rev-parse', '--verify', "$cand^{commit}")
        if ($r.Code -eq 0) { return $r.Out.Trim() }
    }
    return $null
}
function Add-ProvisionedTree($path, $ref, $branch) {
    $sha = Resolve-MotherRef $ref
    if (-not $sha) { return $null }
    if (Test-Path $path) {
        Invoke-MotherGit @('worktree', 'remove', '--force', $path) | Out-Null
        if (Test-Path $path) { Log "wtree: stale path could not be cleared: $path"; return $null }
    }
    if ($branch) {
        $r = Invoke-MotherGit @('worktree', 'add', '-b', $branch, $path, $sha)
    } else {
        $r = Invoke-MotherGit @('worktree', 'add', '--detach', $path, $sha)
    }
    if ($r.Code -ne 0 -or -not (Test-Path $path)) { Log "wtree: add failed path=$path ref=$ref sha=$sha out=$($r.Out)"; return $null }
    $script:provisionedTrees += @{ Path = $path; Ref = $ref; Sha = $sha }
    return $sha
}
function Provision-Trees($taskDir, $wt1, $wt2, $wtBranch) {
    # Serialized across parallel run-task processes: fetch + worktree add
    # into the shared mother must not interleave.
    $mtx = New-Object System.Threading.Mutex($false, 'Global\MuseDispatchProvision')
    $got = $false
    try { $got = $mtx.WaitOne(180000) } catch [System.Threading.AbandonedMutexException] { $got = $true }
    if (-not $got) { throw 'wtree: provision mutex timeout' }
    try {
        $made = @()
        if ($wt2) {
            $shaA = Add-ProvisionedTree (Join-Path $taskDir 'repo-a') $wt1 $wtBranch
            if (-not $shaA) { throw "wtree: cannot provision repo-a at ref '$wt1'" }
            $made += "repo-a=$shaA"
            $shaB = Add-ProvisionedTree (Join-Path $taskDir 'repo-b') $wt2 $null
            if (-not $shaB) { throw "wtree: cannot provision repo-b at ref '$wt2'" }
            $made += "repo-b=$shaB"
        } else {
            $shaA = Add-ProvisionedTree (Join-Path $taskDir 'repo') $wt1 $wtBranch
            if (-not $shaA) { throw "wtree: cannot provision repo at ref '$wt1'" }
            $made += "repo=$shaA"
        }
        return ($made -join ' ')
    } finally {
        if ($got) { try { $mtx.ReleaseMutex() } catch {} }
        $mtx.Dispose()
    }
}
function Remove-ProvisionedTrees {
    foreach ($t in $script:provisionedTrees) {
        $wt = $t.Path
        try {
            if (-not (Test-Path $wt)) { continue }
            $headOut = & $gitExe -C $wt rev-parse HEAD 2>$null
            $head = ('' + $headOut).Trim()
            $porc = & $gitExe -C $wt status --porcelain 2>$null
            $dirty = (@($porc | Where-Object { ('' + $_).Trim() -ne '' }).Count -gt 0)
            $contained = $false
            if ($head) {
                if ($head -eq $t.Sha) { $contained = $true }
                else {
                    $c = & $gitExe -C $motherRepo branch -r --contains $head 2>$null
                    if (@($c | Where-Object { ('' + $_).Trim() -ne '' }).Count -gt 0) { $contained = $true }
                }
            }
            if (-not $dirty -and $contained) {
                $r = Invoke-MotherGit @('worktree', 'remove', $wt)
                if ($r.Code -eq 0 -and -not (Test-Path $wt)) {
                    Status ('WTREE_REMOVED ' + (NowStamp) + " $wt")
                    Log "wtree removed: $wt"
                } else {
                    Status ('WTREE_KEPT ' + (NowStamp) + " $wt reason=remove-failed")
                    Log "wtree remove failed: $wt out=$($r.Out)"
                }
            } else {
                $why = if ($dirty) { 'dirty' } else { 'unpushed-commits' }
                Status ('WTREE_KEPT ' + (NowStamp) + " $wt reason=$why")
                Log "wtree kept ($why): $wt"
            }
        } catch { Log "wtree cleanup failed for $wt : $($_.Exception.Message)" }
    }
    try { Invoke-MotherGit @('worktree', 'prune') | Out-Null } catch {}
}

$tmpTask  = $null
$exitCode = -1
$start    = Get-Date
$timedOut = $false
try {
    # Keep HOLD records even when a task name is reused, while resetting run status.
    $holdLines = @(Get-Content -LiteralPath $statusPath -ErrorAction SilentlyContinue |
                   Where-Object { $_ -match '^HOLD_(START|RELEASED) ' })
    $startStamp = $start.ToString('o')
    if ($holdLines.Count -gt 0 -and $holdLines[-1] -match '^HOLD_START (\S+) ') {
        $heldSince = [datetimeoffset]::ParseExact($Matches[1], 'o', [Globalization.CultureInfo]::InvariantCulture)
        $seconds = [math]::Max(0.0, [math]::Round((([datetimeoffset]$start) - $heldSince).TotalSeconds, 3))
        $holdLines += "HOLD_RELEASED $startStamp seconds=$($seconds.ToString([Globalization.CultureInfo]::InvariantCulture))"
    }
    Set-Content -LiteralPath $statusPath -Value ($holdLines + ('START ' + $start.ToString('yyyy-MM-dd HH:mm:ss'))) -Encoding UTF8
    if (Get-Command Send-CommonLedgerEvent -ErrorAction SilentlyContinue) {
        Send-CommonLedgerEvent $name ([datetimeoffset]$start) 'START' 'Monitor started processing task'
    }
    $effTask = $TaskPath
    $tail = New-TailState
    # v2.4: header directives (first 10 lines) parsed for BOTH lines.
    $taskDir = Join-Path $base ("workdir\$name")
    try {
        $rawBook = [System.IO.File]::ReadAllText($TaskPath, [System.Text.Encoding]::UTF8)
        $bookLines = $rawBook -split "`r?`n"
        foreach ($headerLine in ($bookLines | Select-Object -First 10)) {
            if ($headerLine.Trim() -match '^JW=(\d+)$') { $receiptTicket = $Matches[1] }
        }
    } finally {
        Write-PlatformReceipt 'start' 'Monitor claimed task'
    }
    # v2.7 (2026-12-04, boss order): task-book machine gate. Runs before any
    # other header handling: after skipping the first-line MODE= machine
    # line, the body's first sentence must be exactly the standing first
    # line and the body must not contain clone-the-whole-repo wording.
    # A blocked book never launches the agent: the status file gets a
    # GATE BLOCKED line, the finally block writes END/EXIT 1, and the
    # block is appended to logs\gate-blocks.log. Compliant books pass
    # through unchanged.
    # v2.8 calibration (storm evidence): one make-up book opened with the
    # standing first line yet ordered a full clone in the body (clone the
    # mother in the workdir, then take the branch back from the GitHub
    # remote). The scan therefore also bans those phrasings and the clone
    # word itself anywhere in the body instructions. A bare git fetch
    # origin is NOT banned: fetching a branch tip into a mother-repo
    # worktree is the sanctioned path. Ambiguous combos block, with the
    # reason naming the exact phrase that hit.
    # Header directive lines (the runner's own machine format in the
    # first 10 lines: WTREE=/WTREE2=/WTBRANCH=/MODE=/JW= and the clone-
    # reason directive) are not body instructions and are excluded from
    # the scan; everything else counts as body.
    $gateBodyLines = @()
    for ($gi = 0; $gi -lt $bookLines.Count; $gi++) {
        $gln = $bookLines[$gi]
        if ($gi -eq 0 -and $gln.Trim() -match '^MODE=') { continue }
        if ($gi -lt 10 -and $gln.Trim() -match '^(?:(?:WTREE|WTREE2|WTBRANCH|MODE|JW)=|克隆理由：)') { continue }
        $gateBodyLines += $gln
    }
    $gateFirst = ''
    foreach ($gl in $gateBodyLines) { if ($gl.Trim() -ne '') { $gateFirst = $gl.Trim(); break } }
    $gateReason = $null
    if (-not $gateFirst.StartsWith('非必要不拉整棵树。')) {
        $gateReason = '正文第一句不是「非必要不拉整棵树。」'
    } else {
        $gateBodyText = ($gateBodyLines -join "`n")
        foreach ($bad in @('从 GitHub 远端取回', '从 GitHub 取回分支再检出', '取回这条分支', '克隆母本', '整仓克隆', '从GitHub拉', '克隆')) {
            if ($gateBodyText.Contains($bad)) { $gateReason = '含禁用写法：' + $bad; break }
        }
        if (-not $gateReason -and $gateBodyText.IndexOf('git clone', [System.StringComparison]::OrdinalIgnoreCase) -ge 0) {
            $gateReason = '含禁用写法：git clone'
        }
    }
    if ($gateReason) {
        $receiptFailure = 'GATE BLOCKED ' + $gateReason
        Status ('GATE BLOCKED ' + $gateReason)
        try { Add-Content -Path $gateLogPath -Value ('{0} {1} GATE BLOCKED {2}' -f (NowStamp), [System.IO.Path]::GetFileName($TaskPath), $gateReason) -Encoding UTF8 } catch {}
        [System.IO.File]::WriteAllText($resultPath, 'GATE BLOCKED ' + $gateReason, (New-Object System.Text.UTF8Encoding($false)))
        $exitCode = 1
        return
    }
    $wt1 = $null; $wt2 = $null; $wtBranch = $null; $modeWrite = $false
    $cloneReason = $null
    $headN = [Math]::Min(10, $bookLines.Count)
    $signalLines = [string[]]$bookLines.Clone()
    for ($i = 0; $i -lt $headN; $i++) {
        $ln = $bookLines[$i].Trim()
        if ($ln -match '^(?:(?:WTREE|WTREE2|WTBRANCH|MODE|JW)=|克隆理由：)') { $signalLines[$i] = '' }
        if ($ln -match '^WTREE=(.+)$') { $wt1 = $Matches[1].Trim() }
        elseif ($ln -match '^JW=(\d+)$') { $script:jwNo = $Matches[1] }
        elseif ($ln -match '^WTREE2=(.+)$') { $wt2 = $Matches[1].Trim() }
        elseif ($ln -match '^WTBRANCH=(.+)$') { $wtBranch = $Matches[1].Trim() }
        elseif ($i -lt 8 -and $ln -eq 'MODE=workspace-write') { $modeWrite = $true }
        elseif ($ln -match '^克隆理由：\s*(\S.*)$') { $cloneReason = $Matches[1] }
    }
    foreach ($pair in @(@('WTREE', $wt1), @('WTREE2', $wt2))) {
        if ($pair[1] -and $pair[1] -notmatch '^[0-9a-fA-F]{40}$') {
            $receiptFailure = 'WTREE_INVALID_REF ' + $pair[0] + '=' + $pair[1]
            Status ('WTREE_INVALID_REF ' + (NowStamp) + ' ' + $pair[0] + '=' + $pair[1])
            [System.IO.File]::WriteAllText($resultPath, 'WTREE value is not a full 40-char commit SHA; blocked as WTREE_INVALID_REF')
            return
        }
    }
    if (-not $wt1) {
        if ($cloneReason) {
            Status ('CLONE_EXEMPT ' + (NowStamp))
        } elseif ($modeWrite) {
            $signals = @([regex]::Matches(($signalLines -join "`n"), '基点|分支|检出|克隆|仓库|提交号|git |worktree', 'IgnoreCase') |
                         ForEach-Object { $_.Value.Trim() } | Select-Object -Unique)
            if ($signals.Count -gt 0) {
                $receiptFailure = 'WTREE_MISSING signals=' + ($signals -join ',')
                Status ('WTREE_MISSING ' + (NowStamp) + ' signals=' + ($signals -join ','))
                [System.IO.File]::WriteAllText($resultPath, '任务书缺 WTREE 行且无克隆理由，按纪委口径拦下')
                return
            }
        }
    }
    New-Item -ItemType Directory -Force -Path $taskDir | Out-Null
    $effBody = $null
    if ($wt1) {
        $wtSummary = $null
        try { $wtSummary = Provision-Trees $taskDir $wt1 $wt2 $wtBranch }
        catch {
            Status ('WTREE_FAIL ' + (NowStamp) + ' ' + $_.Exception.Message)
            throw
        }
        Status ('WTREE ' + (NowStamp) + ' ' + $wtSummary)
        Log "wtree provisioned task=$name $wtSummary"
    }
    if ($wt1 -or $modeWrite) {
        # Feed the agent a copy of the book with directive lines stripped;
        # when trees were provisioned, an executor note goes on top so the
        # agent uses them instead of cloning.
        $kept = @()
        for ($i = 0; $i -lt $bookLines.Count; $i++) {
            $ln = $bookLines[$i]
            if (($i -lt $headN -and $ln.Trim() -match '^(WTREE|WTREE2|WTBRANCH|JW)=') -or ($i -lt 8 -and $ln.Trim() -eq 'MODE=workspace-write')) { continue }
            $kept += $ln
        }
        $bodyText = ($kept -join "`n")
        if ($wt1) {
            $pre = "[executor note] Repo worktree(s) for this task are ALREADY prepared by the dispatcher. Do NOT clone anything, do NOT fetch the mother repo:`n"
            if ($wt2) {
                $pre += "- main tree: $taskDir\repo-a`n- compare tree: $taskDir\repo-b`n"
            } else {
                $pre += "- tree: $taskDir\repo`n"
            }
            $pre += "Provisioned bases: $wtSummary. A tree starts detached at its base commit unless a branch was named in the book header; create your working branch inside the tree. Any clone / local-clone / fetch-the-mother steps in the book below are replaced by these trees. Before you finish, commit and push everything you want kept: at END the dispatcher auto-removes trees that are clean and fully pushed, and keeps (flagging WTREE_KEPT in the status file) any tree that is dirty or holds unpushed commits.`n`n"
            $bodyText = $pre + $bodyText
        }
        $effBody = Join-Path $taskDir '.task.txt'
        [System.IO.File]::WriteAllText($effBody, $bodyText, (New-Object System.Text.UTF8Encoding($false)))
    }
    if ($Line -eq 'codex') {
        $taskDir = Join-Path $base ("workdir\$name")
        New-Item -ItemType Directory -Force -Path $taskDir | Out-Null
        $sandbox = 'read-only'
        if ($modeWrite) {
            # 2026-11-27 boss-approved (plan A): local Windows sandbox is disabled, so workspace-write silently degrades to read-only. Map MODE=workspace-write to danger-full-access (proven recipe on this machine).
            $sandbox = 'danger-full-access'
        }
        if ($effBody) { $tmpTask = $effBody; $effTask = $tmpTask }
        # Same environment run-codex.bat used to set (CODEX_HOME + PortableGit on PATH),
        # plus the signals-table path / task name for the managed hook script.
        $env:CODEX_HOME = 'C:\Users\Administrator\.codex-muse'
        $env:MUSE_DISPATCH_STATUS_FILE = $statusPath
        $env:MUSE_DISPATCH_SIGNALS_FILE = $signalsPath
        $env:MUSE_DISPATCH_TASK_NAME = $name
        New-Item -ItemType Directory -Force -Path $signalsDir | Out-Null
        $env:PATH = 'C:\Program Files\Git\cmd;' + $env:PATH
        $codexCmd = 'C:\Users\Administrator\AppData\Roaming\npm\codex.cmd'
        Log "run line=$Line task=$name cmd=$codexCmd sandbox=$sandbox events=$eventsPath"
        $inner = '"' + $codexCmd + '" exec -C "' + $taskDir + '" -s ' + $sandbox + ' --skip-git-repo-check --json - < "' + $effTask + '" > "' + $eventsPath + '" 2> "' + $errPath + '"'
        $proc = Start-DispatchProcess ('/c "' + $inner + '"')
        Write-JwStart $proc.Id
        while (-not $proc.HasExited) {
            foreach ($ln in (Read-NewLines $eventsPath $tail)) { Process-CodexEvent $ln }
            Start-Sleep -Seconds 1
        }
        $proc.WaitForExit()
        $proc.Refresh()
        foreach ($ln in (Read-NewLines $eventsPath $tail)) { Process-CodexEvent $ln }
        $exitCode = $proc.ExitCode
        if ($null -eq $exitCode) { $exitCode = -1; Log "codex exit code unavailable after refresh" }
        if ($codexState.LastMessage) {
            [System.IO.File]::WriteAllText($resultPath, $codexState.LastMessage, (New-Object System.Text.UTF8Encoding($false)))
        } elseif ($codexState.ErrorText) {
            [System.IO.File]::WriteAllText($resultPath, 'NO_FINAL_MESSAGE error: ' + $codexState.ErrorText, (New-Object System.Text.UTF8Encoding($false)))
        } else {
            [System.IO.File]::WriteAllText($resultPath, 'NO_FINAL_MESSAGE (no agent message captured; see ' + $name + '.events.jsonl)', (New-Object System.Text.UTF8Encoding($false)))
        }
        if ($exitCode -ne 0 -and -not $codexState.ErrorSeen -and -not $codexState.DoneSeen) {
            Status ("ERROR " + (NowStamp) + " exit=$exitCode (no error event)")
            Write-Signal 'error' 'runner:exit' "exit=$exitCode (no error event)" $codexState.SessionId
        }
    } else {
        $taskDir = Join-Path $base ("workdir\$name")
        New-Item -ItemType Directory -Force -Path $taskDir | Out-Null
        # Same environment run-wb.bat used to set, plus the status-file path for hooks.
        $env:CODEBUDDY_SKIP_GIT_BASH_CHECK = '1'
        $env:CODEBUDDY_CODE_DISABLE_BACKGROUND_TASKS = '1'
        $env:DISABLE_AUTOUPDATER = '1'
        $env:MUSE_DISPATCH_STATUS_FILE = $statusPath
        $wbCmd = 'C:\Users\Administrator\AppData\Roaming\npm\codebuddy.cmd'
        $wbFile = $TaskPath
        if ($effBody) { $wbFile = $effBody; $tmpTask = $effBody }
        $wbPrompt = 'Read the file ' + $wbFile + ' completely, follow its instructions exactly, and give the final answer.'
        Log "run line=$Line task=$name cmd=$wbCmd events=$eventsPath timeout=${WBTimeoutSeconds}s"
        $inner = '"' + $wbCmd + '" -p "' + $wbPrompt + '" --output-format stream-json -y > "' + $eventsPath + '" 2> "' + $errPath + '"'
        $proc = Start-DispatchProcess ('/c "' + $inner + '"')
        Write-JwStart $proc.Id
        $deadline = $start.AddSeconds($WBTimeoutSeconds)
        while (-not $proc.HasExited) {
            foreach ($ln in (Read-NewLines $eventsPath $tail)) { Process-WBEvent $ln }
            if ((Get-Date) -gt $deadline) {
                $timedOut = $true
                Status ("TIMEOUT " + (NowStamp) + " no result event within ${WBTimeoutSeconds}s; killing pid $($proc.Id)")
                try { Start-Process -FilePath 'taskkill.exe' -ArgumentList @('/PID', $proc.Id, '/T', '/F') -WindowStyle Hidden -Wait } catch {}
                break
            }
            Start-Sleep -Seconds 1
        }
        $proc.WaitForExit(15000) | Out-Null
        $proc.Refresh()
        foreach ($ln in (Read-NewLines $eventsPath $tail)) { Process-WBEvent $ln }
        if ($proc.HasExited) { $exitCode = $proc.ExitCode } else { $exitCode = -2 }
        if ($null -eq $exitCode) { $exitCode = -1; Log "wb exit code unavailable after refresh" }
        if ($wbState.ResultSeen) {
            if ($wbState.ResultText) {
                [System.IO.File]::WriteAllText($resultPath, $wbState.ResultText, (New-Object System.Text.UTF8Encoding($false)))
            } else {
                [System.IO.File]::WriteAllText($resultPath, 'EMPTY_RESULT_TEXT (result event seen but empty; see ' + $name + '.events.jsonl)', (New-Object System.Text.UTF8Encoding($false)))
            }
        } else {
            [System.IO.File]::WriteAllText($resultPath, 'NO_RESULT_EVENT (no result event in stream; see ' + $name + '.events.jsonl)', (New-Object System.Text.UTF8Encoding($false)))
            if (-not $timedOut) {
                Status ("ERROR " + (NowStamp) + " no result event (exit=$exitCode)")
            }
        }
        if ($exitCode -ne 0 -and -not $wbState.ErrorSeen -and -not $timedOut -and $wbState.ResultSeen) {
            Status ("ERROR " + (NowStamp) + " exit=$exitCode (result event seen, see above)")
        }
    }
} catch {
    $receiptFailure = 'Exception: ' + $_.Exception.Message
    Status ('ERROR ' + $_.Exception.Message)
    Log "error line=$Line task=$name err=$($_.Exception.Message)"
} finally {
    $end = Get-Date
    Status ('END ' + $end.ToString('yyyy-MM-dd HH:mm:ss'))
    if (Get-Command Send-CommonLedgerEvent -ErrorAction SilentlyContinue) {
        $situation = if ($exitCode -eq 0) { 'Task runner completed successfully' } else { "Task runner exited with code $exitCode" }
        Send-CommonLedgerEvent $name ([datetimeoffset]$end) 'END' $situation
    }
    if ($timedOut) {
        $receiptFailure = "Timeout after $WBTimeoutSeconds seconds"
    } elseif (-not $receiptFailure -and $exitCode -ne 0) {
        $receiptFailure = "Task runner exited with code $exitCode"
        if ($codexState.ErrorText) { $receiptFailure += ': ' + $codexState.ErrorText }
    } elseif (-not $receiptFailure -and $Line -ne 'codex' -and -not $wbState.ResultOk) {
        $receiptFailure = 'WorkBuddy did not report a successful result'
    }
    if ($receiptFailure) {
        Write-PlatformReceipt 'stuck' $receiptFailure
    } else {
        Write-PlatformReceipt 'done' 'Task runner completed successfully' $resultPath
    }
    Status ("EXIT $exitCode")
    Status ('SECONDS ' + [math]::Round(($end - $start).TotalSeconds, 1))
    Log "done line=$Line task=$name exit=$exitCode secs=$([math]::Round(($end - $start).TotalSeconds, 1))"
    try {
        $dest = Join-Path $doneDir ([System.IO.Path]::GetFileName($TaskPath))
        if (Test-Path $dest) { $dest = $dest + '.' + (Get-Date -Format 'yyyyMMddHHmmss') }
        Move-Item -Path $TaskPath -Destination $dest -Force -ErrorAction SilentlyContinue
    } catch {}
    if ($tmpTask -and (Test-Path $tmpTask)) { Remove-Item $tmpTask -Force -ErrorAction SilentlyContinue }
    # v2.4: auto-remove this run's provisioned worktrees (clean + pushed only;
    # dirty / unpushed trees are kept and flagged WTREE_KEPT in the status file).
    if ($script:provisionedTrees.Count -gt 0) { Remove-ProvisionedTrees }
}
