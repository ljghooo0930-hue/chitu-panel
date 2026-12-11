param(
    [switch]$Flush,
    [string]$Config = $env:CHITU_RECEIPT_CONFIG,
    [string]$Queue = $env:CHITU_RECEIPT_QUEUE,
    [string]$Ticket,
    [ValidateSet('start', 'progress', 'done', 'stuck')][string]$Kind,
    [string]$Device,
    [string]$Seat,
    [string]$Note,
    [string]$ResultRef
)

$ErrorActionPreference = 'Stop'
if (-not $Config) { $Config = Join-Path $PSScriptRoot 'submit.json' }
if (-not $Queue) { $Queue = Join-Path $env:LOCALAPPDATA 'ChituReceipts\supervisor.sqlite3' }

# Delegate validation, submission and the durable queue to the same core as the seat CLI.
# Windows PowerShell's native argument binder loses embedded quotes and empty arguments.
function Quote-ProcessArgument([string]$Value) {
    '"' + ($Value -creplace '(\\*)"', '$1$1\"' -creplace '(\\+)$', '$1$1') + '"'
}
try {
    $python = if ($env:CHITU_RECEIPT_PYTHON) { $env:CHITU_RECEIPT_PYTHON } else { 'py.exe' }
    $arguments = @()
    if (-not $env:CHITU_RECEIPT_PYTHON) { $arguments += '-3' }
    $arguments += @('-B', (Join-Path $PSScriptRoot '..\receipt.py'))
    if ($Flush) {
        if ($Ticket -or $Kind -or $Device -or $Seat -or $Note -or $ResultRef) {
            throw 'Flush accepts only Config and Queue.'
        }
        $arguments += 'flush'
    }
    $arguments += @('--config', $Config, '--queue', $Queue)
    if (-not $Flush) {
        $arguments += @("--ticket=$Ticket", "--kind=$Kind", "--device=$Device", "--note=$Note")
        if ($Seat) { $arguments += "--seat=$Seat" }
        if ($ResultRef) { $arguments += "--result-ref=$ResultRef" }
    }
    $info = New-Object System.Diagnostics.ProcessStartInfo
    $info.FileName = $python
    $info.Arguments = ($arguments | ForEach-Object { Quote-ProcessArgument $_ }) -join ' '
    $info.UseShellExecute = $false
    $info.CreateNoWindow = $true
    $info.RedirectStandardOutput = $true
    $info.RedirectStandardError = $true
    $info.StandardOutputEncoding = [Text.Encoding]::UTF8
    $info.StandardErrorEncoding = [Text.Encoding]::UTF8
    $info.EnvironmentVariables['PYTHONIOENCODING'] = 'utf-8'
    $process = [System.Diagnostics.Process]::Start($info)
    try {
        $output = $process.StandardOutput.ReadToEndAsync()
        $errors = $process.StandardError.ReadToEndAsync()
        $process.WaitForExit()
        foreach ($line in ($output.Result -split '\r?\n')) { if ($line) { $line } }
        if ($errors.Result) { [Console]::Error.Write($errors.Result) }
        exit $process.ExitCode
    } finally { $process.Dispose() }
} catch {
    [Console]::Error.WriteLine($_.Exception.Message)
    exit 2
}
