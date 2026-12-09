param([switch]$Verify, [switch]$RunContinuously)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression
$outbox = 'C:\Users\Administrator\muse-dispatch\outbox'
$launches = 'C:\Users\Administrator\zz-tasks'
$snapshot = Join-Path $PSScriptRoot 'snapshot.zip'
$pending = Join-Path $PSScriptRoot 'snapshot.pending'
$tasklist = Join-Path $env:SystemRoot 'System32\tasklist.exe'

function Get-BeijingTime {
    [DateTime]::UtcNow.AddHours(8).ToString('yyyy-MM-dd HH:mm:ss')
}

function Get-ProcessRows([switch]$IncludeIdle) {
    $lines = @(& $tasklist /FO CSV /NH)
    if ($LASTEXITCODE -ne 0 -or $lines.Count -eq 0) { throw 'tasklist failed' }
    foreach ($line in $lines) {
        if ($line -notmatch '^"([^"]+)","([0-9]+)",') { throw 'Unexpected tasklist row' }
        $processId = [int]$Matches[2]
        if ($IncludeIdle -or $processId -gt 0) {
            @{ pid = $processId; name = $Matches[1] }
        }
    }
}

function Write-ZipJson($zip, [string]$name, $value) {
    $entry = $zip.CreateEntry($name).Open()
    try {
        $bytes = [Text.Encoding]::UTF8.GetBytes((ConvertTo-Json -InputObject $value -Compress))
        $entry.Write($bytes, 0, $bytes.Length)
    } finally { $entry.Dispose() }
}

function Get-TailCategory([byte[]]$tail) {
    if (-not $tail.Length) { return 'empty output' }
    $text = [Text.Encoding]::UTF8.GetString($tail)
    switch -Regex ($text) {
        '(?i)timed?\s*out|timeout' { return 'timeout mentioned' }
        '(?i)access denied|permission denied|unauthorized|forbidden' { return 'access denied mentioned' }
        '(?i)traceback|exception|fatal|\berror\b' { return 'error or exception mentioned' }
        '(?i)completed|finished|succeeded' { return 'completion mentioned' }
        default { return 'output present' }
    }
}

function Get-ArtifactSummary([string]$path) {
    try {
        $file = Get-Item -LiteralPath $path -ErrorAction Stop
        $source = [IO.File]::Open($file.FullName, 'Open', 'Read', ([IO.FileShare]::ReadWrite -bor [IO.FileShare]::Delete))
        try {
            $length = $source.Length
            $tailLength = [int][Math]::Min($length, 4096)
            $null = $source.Seek($length - $tailLength, 'Begin')
            $tail = [byte[]]::new($tailLength)
            $offset = 0
            while ($offset -lt $tailLength) {
                $read = $source.Read($tail, $offset, $tailLength - $offset)
                if ($read -eq 0) { throw 'Artifact changed while reading' }
                $offset += $read
            }
            $sha = [Security.Cryptography.SHA256]::Create()
            try { $digest = [BitConverter]::ToString($sha.ComputeHash($tail)).Replace('-', '').ToLowerInvariant() }
            finally { $sha.Dispose() }
        } finally { $source.Dispose() }
        @{ state = $(if ($length) { 'present' } else { 'empty' })
           bytes = $length
           modifiedEpoch = ([DateTimeOffset]$file.LastWriteTimeUtc).ToUnixTimeSeconds()
           tailSha256 = $digest
           tailBytes = $tailLength
           summary = Get-TailCategory $tail }
    } catch [System.Management.Automation.ItemNotFoundException] {
        @{ state = 'missing' }
    } catch {
        @{ state = 'unreadable' }
    }
}

function Copy-SourceFile($zip, $name, $path) {
    $source = [IO.File]::Open($path, 'Open', 'Read', ([IO.FileShare]::ReadWrite -bor [IO.FileShare]::Delete))
    try {
        $destination = $zip.CreateEntry($name).Open()
        try { $source.CopyTo($destination) } finally { $destination.Dispose() }
    } finally { $source.Dispose() }
}

function Publish-Snapshot {
    $stream = [IO.File]::Open($pending, 'Create', 'Write', 'None')
    try {
        $zip = New-Object IO.Compression.ZipArchive($stream, 'Create', $true)
        try {
            $outboxTime = Get-BeijingTime
            $summaries = @{}
            foreach ($file in Get-ChildItem -LiteralPath $outbox -File -Filter '*.status.txt') {
                Copy-SourceFile $zip "outbox/$($file.Name)" $file.FullName
                $task = $file.Name.Substring(0, $file.Name.Length - '.status.txt'.Length)
                $summaries["outbox/$task"] = @{
                    result = Get-ArtifactSummary (Join-Path $outbox "$task.result.txt")
                    error = Get-ArtifactSummary (Join-Path $outbox "$task.err.txt")
                }
            }
            $launchesTime = Get-BeijingTime
            foreach ($dir in Get-ChildItem -LiteralPath $launches -Directory) {
                $path = Join-Path $dir.FullName 'launch-info.txt'
                if (Test-Path -LiteralPath $path -PathType Leaf) {
                    Copy-SourceFile $zip "launches/$($dir.Name)/launch-info.txt" $path
                    $summaries["launches/$($dir.Name)"] = @{
                        result = Get-ArtifactSummary (Join-Path $dir.FullName 'result.txt')
                        error = Get-ArtifactSummary (Join-Path $dir.FullName 'stderr.txt')
                    }
                }
            }
            $processTime = Get-BeijingTime
            $sampledEpoch = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
            $rawProcesses = @(Get-ProcessRows -IncludeIdle)
            $processes = @($rawProcesses | Where-Object { $_.pid -gt 0 })
            Write-ZipJson $zip 'processes.json' @($processes | ForEach-Object { $_.pid })
            foreach ($row in $processes) {
                $row.sampledEpoch = $sampledEpoch
                if ($row.name -ieq 'codex.exe') {
                    try {
                        $process = Get-Process -Id $row.pid -ErrorAction Stop
                        if ($process.ProcessName -ieq 'codex') {
                            $row.startedEpoch = ([DateTimeOffset]$process.StartTime).ToUnixTimeSeconds()
                        }
                    } catch {
                        # The process can exit between tasklist and Get-Process.
                    }
                }
            }
            Write-ZipJson $zip 'process-details.json' $processes
            Write-ZipJson $zip 'task-artifacts.json' $summaries
        } finally { $zip.Dispose() }
    } finally { $stream.Dispose() }
    if ([IO.File]::Exists($snapshot)) {
        [IO.File]::Replace($pending, $snapshot, $nullString)
    } else {
        [IO.File]::Move($pending, $snapshot)
    }
    @{ outbox = $outboxTime; launches = $launchesTime; processes = $processTime; rawProcessCount = $rawProcesses.Count }
}

$nullString = [System.Management.Automation.Language.NullString]::Value

if ($RunContinuously) {
    $interval = [TimeSpan]::FromSeconds(30)
    while ($true) {
        $timer = [Diagnostics.Stopwatch]::StartNew()
        try {
            $null = Publish-Snapshot
        } catch {
            [IO.File]::AppendAllText((Join-Path $PSScriptRoot 'refresh-errors.log'), "$(Get-BeijingTime) $_$([Environment]::NewLine)")
        }
        $remaining = $interval - $timer.Elapsed
        if ($remaining.TotalMilliseconds -gt 0) {
            Start-Sleep -Milliseconds ([int]$remaining.TotalMilliseconds)
        }
    }
}

if ($Verify) {
    $snapshot = Join-Path $PSScriptRoot "verify-$PID.zip"
    $pending = Join-Path $PSScriptRoot "verify-$PID.pending"
}
$times = Publish-Snapshot
if ($Verify) {
    $processTime = Get-BeijingTime
    $sourceProcessIds = @(Get-ProcessRows -IncludeIdle | ForEach-Object { $_.pid })
    $processCount = $sourceProcessIds.Count
    $positiveCount = @($sourceProcessIds | Where-Object { $_ -gt 0 }).Count
    $outboxTime = Get-BeijingTime
    $outboxCount = @(Get-ChildItem -LiteralPath $outbox -File -Filter '*.status.txt').Count
    $launchesTime = Get-BeijingTime
    $launchesCount = @(Get-ChildItem -LiteralPath $launches -Directory | Where-Object {
        Test-Path -LiteralPath (Join-Path $_.FullName 'launch-info.txt') -PathType Leaf
    }).Count

    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $zip = [IO.Compression.ZipFile]::OpenRead($snapshot)
    try {
        $statusFiles = @($zip.Entries | Where-Object FullName -Match '^outbox/[^/]+\.status\.txt$')
        $launchFiles = @($zip.Entries | Where-Object FullName -Match '^launches/[^/]+/launch-info\.txt$')
        $counts = @{ START = 0; invoke = 0; started = 0; ended = 0 }
        $different = 0
        foreach ($file in ($statusFiles + $launchFiles)) {
            if ($file.FullName.StartsWith('outbox/')) {
                $sourcePath = Join-Path $outbox $file.Name
            } else {
                $sourcePath = Join-Path $launches ($file.FullName.Substring('launches/'.Length))
            }
            $sha = [Security.Cryptography.SHA256]::Create()
            $source = [IO.File]::Open($sourcePath, 'Open', 'Read', ([IO.FileShare]::ReadWrite -bor [IO.FileShare]::Delete))
            $copy = $file.Open()
            try {
                if ([Convert]::ToBase64String($sha.ComputeHash($source)) -ne [Convert]::ToBase64String($sha.ComputeHash($copy))) { $different++ }
            } finally { $source.Dispose(); $copy.Dispose(); $sha.Dispose() }

            $reader = New-Object IO.StreamReader($file.Open())
            try {
                while ($null -ne ($line = $reader.ReadLine())) {
                    if ($file.FullName.StartsWith('outbox/')) {
                        if ($line -cmatch '^START \d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}') { $counts.START++ }
                    } else {
                        if ($line.StartsWith('invoke ')) { $counts.invoke++ }
                        if ($line -cmatch '^codex-started .*\d{4}-\d{2}-\d{2}.*\bpid=[1-9][0-9]*\b') { $counts.started++ }
                        if ($line.StartsWith('codex-ended ')) { $counts.ended++ }
                    }
                }
            } finally { $reader.Dispose() }
        }
        $reader = New-Object IO.StreamReader($zip.GetEntry('processes.json').Open())
        try { $json = $reader.ReadToEnd() } finally { $reader.Dispose() }
        if ($json -notmatch '^\[[1-9][0-9]*(,[1-9][0-9]*)*\]$') { throw 'Invalid PID array' }
        $exportProcessCount = $json.Trim('[',']').Split(',').Count
        foreach ($entryName in @('process-details.json', 'task-artifacts.json')) {
            $reader = New-Object IO.StreamReader($zip.GetEntry($entryName).Open())
            try { $value = ConvertFrom-Json -InputObject $reader.ReadToEnd() } finally { $reader.Dispose() }
            if ($entryName -eq 'process-details.json' -and
                (@($value).Count -ne $exportProcessCount -or @($value | Where-Object { -not $_.name }).Count)) {
                throw 'Named process records do not match PID count'
            }
        }
        "outbox source=$outboxCount at $outboxTime export=$($statusFiles.Count) sampled $($times.outbox)"
        "launches source=$launchesCount at $launchesTime export=$($launchFiles.Count) sampled $($times.launches)"
        "processes source=$processCount positive=$positiveCount at $processTime export=$exportProcessCount sampled $($times.processes) same-sample-raw=$($times.rawProcessCount)"
        "START=$($counts.START) invoke=$($counts.invoke) codex-started=$($counts.started) codex-ended=$($counts.ended) SHA256 mismatches=$different"
        "snapshot verified at $(Get-BeijingTime)"
    } finally { $zip.Dispose(); [IO.File]::Delete($snapshot) }
}
