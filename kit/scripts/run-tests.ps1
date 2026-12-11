<# Runs synthetic HTTP comparisons and verifies every transformed event. PowerShell 5.1 compatible. #>
param(
  [Parameter(Mandatory=$true)][string]$ResourceGroup,
  [Parameter(Mandatory=$true)][ValidateSet('PerEventStateful','PerEventStateless','PerEventHybrid','BatchForeach','BatchSelect','BatchSelectStateless','BatchHybrid','ProducerForeach','ProducerBatch','ProducerHybrid','ProducerQueryForeach','ProducerQueryHttp')][string]$Scenario,
  [ValidateRange(1,2147483647)][int]$Events = 1000,
  # Producer scenarios: rows returned by one simulated scheduled query (one workflow run).
  [ValidateRange(1,2147483647)][int]$BatchSize = 100,
  # ProducerBatch: rows per Send Multiple Events action. ProducerHybrid: rows per stateless child call.
  [ValidateRange(1,1000)][int]$ChunkSize = 100,
  [string]$SubscriptionId,
  [string]$TestId,
  [ValidateRange(1,230)][int]$RequestTimeoutSec = 120,
  # Seconds to wait between requests. Per-event producer sends open about one outbound connection each; pace them below the App Service SNAT limit.
  [ValidateRange(0,900)][int]$PauseSec = 0,
  [switch]$Guided
)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\lab-common.ps1"
$root = Split-Path -Parent $PSScriptRoot
if ($Guided -and $Scenario -notlike 'PerEvent*') { throw 'Guided mode currently supports the three PerEvent scenarios only. Omit -Guided for other scenarios.' }
if ($Scenario -in 'ProducerQueryForeach','ProducerQueryHttp') {
  if ([string]::IsNullOrWhiteSpace($TestId)) { throw "$Scenario requires the TestId returned by seed-query-data.ps1." }
  if ($TestId -notmatch '^[A-Za-z0-9_-]{1,64}$') { throw "$Scenario TestId must contain 1-64 letters, digits, underscores, or hyphens." }
}
if ([string]::IsNullOrWhiteSpace($TestId)) { $TestId = [guid]::NewGuid().ToString('N') }
if ($Guided -and $TestId -notmatch '^[a-zA-Z0-9_-]{1,64}$') { throw 'Guided reports require a synthetic TestId of 1-64 letters, digits, underscores or hyphens. Prefer the generated default.' }
$guidedRequests = New-Object 'System.Collections.Generic.List[object]'
$outputs = Get-Content "$root\lab-outputs.json" -Raw | ConvertFrom-Json
$logicApp = $outputs.logicAppName.value
if (-not $logicApp) { throw 'lab-outputs.json does not contain logicAppName.' }
if (-not $outputs.planSku -or -not $outputs.retentionDays -or -not $outputs.flowRunTimeoutDays -or -not $outputs.maxWorkerLimit) {
  Write-Warning 'Deployment outputs do not record the experiment configuration. Configuration columns will be blank; redeploy with the current kit before comparing variants.'
}
if ($outputs.resourceGroup.value -and $outputs.resourceGroup.value -ne $ResourceGroup) { throw 'Resource group does not match lab-outputs.json.' }
if (-not $SubscriptionId) { $SubscriptionId = $outputs.subscriptionId.value }
if (-not $SubscriptionId) { $SubscriptionId = Invoke-LabAz -Arguments @('account','show','--query','id','-o','tsv') }
$map = @{
  PerEventStateful = 'wf-perevent-stateful'; PerEventStateless = 'wf-perevent-stateless'; PerEventHybrid = 'wf-perevent-hybrid'
  BatchForeach = 'wf-batch-foreach-stateful'; BatchSelect = 'wf-batch-select-stateful'
  BatchSelectStateless = 'wf-batch-select-stateless'; BatchHybrid = 'wf-batch-hybrid'
  ProducerForeach = 'wf-producer-foreach-stateful'; ProducerBatch = 'wf-producer-batch-stateful'; ProducerHybrid = 'wf-producer-hybrid'
  ProducerQueryForeach = 'wf-producer-query-foreach'
  ProducerQueryHttp = 'wf-producer-query-http'
}
$workflow = $map[$Scenario]
$isProducer = $Scenario -like 'Producer*'
if ($isProducer -and $BatchSize -gt 100000) { throw 'Producer rows per run must not exceed 100000 (workflow range() and Select limits).' }
if ($Scenario -in 'ProducerForeach','ProducerHybrid','ProducerQueryForeach','ProducerQueryHttp' -and ($BatchSize -gt 50 -or ($Events -gt $BatchSize -and $PauseSec -lt 420))) {
  Write-Warning 'Per-event Event Hubs sends were observed to open about one outbound connection each. A single instance stalls after about 128 sends until SNAT ports recycle (about 4 minutes after connections close), which can time out the request. Use -BatchSize 50 or less and -PauseSec 420 between runs, or compare with ProducerBatch.'
}
if ($Guided) {
  $reportPath = Join-Path $root "evidence\guided-$TestId.json"
  if (Test-Path -LiteralPath $reportPath) { throw 'A report already exists for this TestId. Omit -TestId to generate a fresh one.' }
  Write-Host "Guided functional exercise: $Scenario"
  Write-Host "Expected: $Events sequential HTTP requests; $Events verified events. Not a benchmark."
  Write-Host 'The runner checks response values, not live internal action timing. No downstream delivery is performed.'
}
$callbackUri = "https://management.azure.com/subscriptions/$SubscriptionId/resourceGroups/$ResourceGroup/providers/Microsoft.Web/sites/$logicApp/hostruntime/runtime/webhooks/workflow/api/management/workflows/$workflow/triggers/manual/listCallbackUrl?api-version=2022-03-01"
$url = Invoke-LabAz -Arguments @('rest','--subscription',$SubscriptionId,'--method','post','--uri',$callbackUri,'--query','value','-o','tsv')
if (-not $url -or -not ([string]$url).StartsWith('https://')) { throw 'No HTTPS callback URL returned.' }
$start = [DateTime]::UtcNow
$stopwatch = [Diagnostics.Stopwatch]::StartNew()
$calls = 0
$failures = 0
$verifiedEvents = 0
$sendActions = 0
$maxPayloadBytes = 0
$latencies = New-Object 'System.Collections.Generic.List[double]'
$effectiveBatchSize = $BatchSize
if ($Scenario -like 'PerEvent*') { $effectiveBatchSize = 1 }
for ($offset = 0; $offset -lt $Events; $offset += $effectiveBatchSize) {
  $expected = @()
  $rowCount = [math]::Min($offset + $effectiveBatchSize, $Events) - $offset
  if ($isProducer) {
    $payload = @{ testId = $TestId; rows = $rowCount; startSeq = $offset }
    if ($Scenario -in 'ProducerBatch','ProducerHybrid') { $payload.chunkSize = $ChunkSize }
  } else {
    for ($index = $offset; $index -lt $offset + $rowCount; $index++) {
      $expected += New-LabEvent -Index $index -TestId $TestId
    }
    $payload = @{ events = $expected; testId = $TestId }
    if ($Scenario -like 'PerEvent*') { $payload = $expected[0] }
  }
  $body = $payload | ConvertTo-Json -Depth 8 -Compress
  $maxPayloadBytes = [math]::Max($maxPayloadBytes, [Text.Encoding]::UTF8.GetByteCount($body))
  if ($Guided) { Write-Host "Request $($calls + 1)/$Events - sequence $offset; input severity=$($expected[0].severity). Sending to $workflow." }
  $failureCode = $null
  $phase = 'http'
  $requestTimer = [Diagnostics.Stopwatch]::StartNew()
  try {
    $response = Invoke-RestMethod -Method Post -Uri $url -ContentType 'application/json' -Body $body -TimeoutSec $RequestTimeoutSec -Headers @{ 'x-ms-client-tracking-id' = $TestId }
    $phase = 'validation'
    if ($isProducer) {
      $expectedActions = $rowCount
      if ($Scenario -eq 'ProducerBatch') { $expectedActions = [int][math]::Ceiling($rowCount / $ChunkSize) }
      $expectedChildCalls = 0
      if ($Scenario -eq 'ProducerHybrid') { $expectedChildCalls = [int][math]::Ceiling($rowCount / $ChunkSize) }
      Assert-LabProducerResponse -Response $response -TestId $TestId -Rows $rowCount -StartSeq $offset -ExpectedSendActions $expectedActions -ExpectedChildCalls $expectedChildCalls
      $verifiedEvents += $rowCount
      $sendActions += $expectedActions
    } else {
      Assert-LabResponse -Response $response -ExpectedEvents $expected
      $verifiedEvents += $expected.Count
    }
  } catch {
    $failures++
    $failureCode = 'http-request'
    if ($phase -eq 'validation') {
      $failureCode = 'output-validation'
      if ($_.Exception.Data['LabFailureCode'] -in @('processed-count','event-count','duplicate-sequence','transformation','producer-count','producer-sequence','producer-actions')) {
        $failureCode = $_.Exception.Data['LabFailureCode']
      }
    }
    Write-Warning "Request $($calls + 1) failed: $failureCode. Use TestId $TestId and the UTC window to inspect workflow history. No raw HTTP error body or callback URL is exported."
  } finally {
    $requestTimer.Stop()
    $latencies.Add($requestTimer.Elapsed.TotalMilliseconds)
    $calls++
  }
  if ($PauseSec -gt 0 -and ($offset + $effectiveBatchSize) -lt $Events) { Start-Sleep -Seconds $PauseSec }
  if ($Guided) {
    $verifiedOutput = $null
    if (-not $failureCode) {
      $actual = @(Get-LabResponseEvents -Response $response)[0]
      $verifiedOutput = [ordered]@{ severity = [string]$actual.severity; routedTo = [string]$actual.routedTo }
      Write-Host "  Verified identity and fields: $($expected[0].severity) -> $($actual.severity) -> $($actual.routedTo). Completed $verifiedEvents/$Events."
    } else {
      Write-Host "  Not verified. Completed $verifiedEvents/$Events. Next: inspect the matching request; an HTTP error may be auth, timeout, or workflow failure."
    }
    $guidedRequests.Add([ordered]@{
      sequence = $offset; inputSeverity = [string]$expected[0].severity
      verified = (-not $failureCode); failureCode = $failureCode; output = $verifiedOutput
    })
  }
}
$stopwatch.Stop()
$sortedLatencies = @($latencies | Sort-Object)
$row = [pscustomobject]@{
  TestId = $TestId; Scenario = $Scenario; Workflow = $workflow; Events = $Events; VerifiedEvents = $verifiedEvents
  PlanSku = $outputs.planSku.value; RetentionDays = $outputs.retentionDays.value
  FlowRunTimeoutDays = $outputs.flowRunTimeoutDays.value; MaxWorkerLimit = $outputs.maxWorkerLimit.value
  BatchSize = $effectiveBatchSize; ChunkSize = $(if ($Scenario -in 'ProducerBatch','ProducerHybrid') { $ChunkSize } else { $null })
  SendActions = $(if ($isProducer) { $sendActions } else { $null }); Calls = $calls; Failures = $failures
  StartUtc = $start.ToString('o'); EndUtc = [DateTime]::UtcNow.ToString('o')
  DurationSec = [math]::Round($stopwatch.Elapsed.TotalSeconds, 3)
  P50ms = [math]::Round($sortedLatencies[[math]::Ceiling($calls * 0.50) - 1], 3)
  P95ms = [math]::Round($sortedLatencies[[math]::Ceiling($calls * 0.95) - 1], 3)
  MaxPayloadBytes = $maxPayloadBytes
}
$row | Export-LabCsvAppend -Path "$root\runs.csv"
if ($Guided) {
  $status = 'Passed'
  if ($failures -gt 0) { $status = 'Failed' }
  $report = [ordered]@{
    schemaVersion = 1; evidenceType = 'http-functional'; scenario = $Scenario; workflow = $workflow
    testId = $TestId; events = $Events; calls = $calls; verifiedEvents = $verifiedEvents; failures = $failures
    startUtc = $row.StartUtc; endUtc = $row.EndUtc; status = $status; requests = @($guidedRequests.ToArray())
  }
  [void](New-Item -ItemType Directory -Path (Join-Path $root 'evidence') -Force)
  $report | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $reportPath -Encoding UTF8
  Write-Host "Guided report saved: $reportPath"
  Write-Host 'Import this synthetic report into the matching manual stage. It contains verified field values, not an internal action trace or observed child run count.'
}
$row
if ($failures -gt 0) { throw "$failures requests failed; results are not a successful proof." }
if ($maxPayloadBytes -gt 65536 -and $Scenario -match 'Stateless|Hybrid') { Write-Warning 'Payload exceeds stateless 64 KB performance guidance.' }
if ($Scenario -eq 'ProducerHybrid' -and $ChunkSize -gt 250) { Write-Warning 'Each hybrid chunk is one stateless child run; chunks above about 250 rows can exceed stateless 64 KB / 5-minute guidance.' }
if ($isProducer) { Write-Host "Producer delivery is proven by workflow success only. Confirm Event Hubs IncomingMessages for '$($outputs.producerEventHubName.value)' with measure.ps1 -IncludeProducerDelivery." }
Write-Host 'Use minute-aligned isolated measurement windows, including post-run storage activity. Wait for telemetry ingestion before collecting evidence.'
