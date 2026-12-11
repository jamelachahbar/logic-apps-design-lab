<# Creates a concise local summary from runner and measurement CSVs. No Azure calls. #>
[CmdletBinding()]
param(
  [string]$RunCsv,
  [string]$MeasurementCsv,
  [string]$OutputPath
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
if (-not $RunCsv) { $RunCsv = Join-Path $root 'runs.csv' }
if (-not $MeasurementCsv) { $MeasurementCsv = Join-Path $root 'measurements.csv' }
if (-not $OutputPath) { $OutputPath = Join-Path $root 'evidence\summary-pack.md' }
foreach ($path in @($RunCsv, $MeasurementCsv)) {
  if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { throw "Required evidence file not found: $path" }
}
$runs = @(Import-Csv -LiteralPath $RunCsv)
$measurements = @(Import-Csv -LiteralPath $MeasurementCsv)
if ($runs.Count -eq 0) { throw 'Runner evidence contains no rows.' }
if ($measurements.Count -eq 0) { throw 'Measurement evidence contains no rows.' }

function Format-Field {
  param($Value)
  if ($null -eq $Value -or [string]::IsNullOrWhiteSpace([string]$Value)) { return 'not recorded' }
  ([string]$Value).Replace('|', '\|').Replace("`r", ' ').Replace("`n", ' ')
}

$lines = New-Object 'System.Collections.Generic.List[string]'
$lines.Add('# Logic Apps lab evidence summary')
$lines.Add('')
$lines.Add('Local synthetic-lab evidence; self-reported and not independently authenticated. Not a production result or a monetary cost estimate.')
$lines.Add('')
$lines.Add('## Measurement windows')
$lines.Add('')
$lines.Add('| TestId | Window (UTC) | Verified events | Producer hub messages | SKU | Retention days | Run-timeout days | Worker limit | Current workers (snapshot) | Raw transactions | Adjusted transactions | Transactions / verified event | Avg CPU % | Avg memory % |')
$lines.Add('|---|---|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|')
foreach ($item in $measurements) {
  $window = "$(Format-Field $item.StartUtc) to $(Format-Field $item.EndUtc)"
  $lines.Add("| $(Format-Field $item.TestId) | $window | $(Format-Field $item.VerifiedEvents) | $(Format-Field $item.ProducerIncomingMessages) | $(Format-Field $item.PlanSku) | $(Format-Field $item.RetentionDays) | $(Format-Field $item.FlowRunTimeoutDays) | $(Format-Field $item.MaxWorkerLimit) | $(Format-Field $item.CurrentWorkerCount) | $(Format-Field $item.RawTransactions) | $(Format-Field $item.AdjustedTransactions) | $(Format-Field $item.TransactionsPerVerifiedEvent) | $(Format-Field $item.AvgCpuPct) | $(Format-Field $item.AvgMemoryPct) |")
}
$lines.Add('')
$lines.Add('## Runner results')
$lines.Add('')
$lines.Add('| TestId | Scenario | Verified / requested | Calls | Failures | SKU | Retention days | Run-timeout days | Worker limit | Batch size / rows per run | Chunk size | Send actions |')
$lines.Add('|---|---|---:|---:|---:|---|---:|---:|---:|---:|---:|---:|')
foreach ($item in $runs) {
  $lines.Add("| $(Format-Field $item.TestId) | $(Format-Field $item.Scenario) | $(Format-Field $item.VerifiedEvents) / $(Format-Field $item.Events) | $(Format-Field $item.Calls) | $(Format-Field $item.Failures) | $(Format-Field $item.PlanSku) | $(Format-Field $item.RetentionDays) | $(Format-Field $item.FlowRunTimeoutDays) | $(Format-Field $item.MaxWorkerLimit) | $(Format-Field $item.BatchSize) | $(Format-Field $item.ChunkSize) | $(Format-Field $item.SendActions) |")
}
$lines.Add('')
$lines.Add('## Interpretation limits')
$lines.Add('')
$lines.Add('- Storage metrics are account/service activity, not workflow-attributed operations or a bill. Adjusted values subtract duration-scaled idle activity; keep negative results as noise.')
$lines.Add('- CPU/memory describe the shared plan. Worker limit is an autoscale cap, not the observed worker count during the test.')
$lines.Add('- Retention results need aged run history and matched configurations. Changing retention does not establish a result until the configured expiry window has elapsed.')
$lines.Add('- Compare plan SKUs only with matched workload, worker limit, retention, timeout, telemetry, warm-up, baseline, and verified-event count. Include current prices and plan costs separately before making monetary claims.')
$lines.Add('')
$lines.Add('## Platform data to request')
$lines.Add('')
$lines.Add('- Event volumes, burst shape, payload sizes, latency targets, and representative workload windows.')
$lines.Add('- Workflow definitions, trigger grouping, retries, history-retention requirements, and run-timeout requirements.')
$lines.Add('- Plan SKU, configured worker cap, actual worker/scale observations during matching windows, and relevant plan pricing.')
$lines.Add('- Storage service/API transaction and capacity breakdown, Logic Apps and Storage charges, telemetry settings, and known measurement confounders.')
$lines.Add('- For scheduled query-to-Event Hubs workflows: rows per run, recurrence interval, For each concurrency, send action type (single or multiple events), stateful/stateless split, and per-API counts for the same window as the reported total.')
$lines.Add('')
$lines.Add('Generated locally from runs.csv and measurements.csv. No Azure calls were made by this script.')
$parent = Split-Path -Parent $OutputPath
if ($parent -and -not (Test-Path -LiteralPath $parent -PathType Container)) {
  New-Item -ItemType Directory -Path $parent -Force | Out-Null
}
$lines | Set-Content -LiteralPath $OutputPath -Encoding UTF8
Write-Host "Evidence summary written locally: $OutputPath"
