param(
  [Parameter(Mandatory=$true)][string]$ResourceGroup,
  [ValidateRange(1,100)][int]$Events = 5,
  [string]$EventHubTestId,
  [ValidateSet('SplitOn','Batch')][string]$EventHubScenario = 'SplitOn',
  [ValidateRange(1,10000)][int]$ExpectedEvents = 1000,
  [DateTimeOffset]$SinceUtc = ([DateTimeOffset]::UtcNow.AddHours(-1))
)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\lab-common.ps1"
$root = Split-Path -Parent $PSScriptRoot
$outputs = Get-Content "$root\lab-outputs.json" -Raw | ConvertFrom-Json
if (-not $outputs.subscriptionId.value -or $outputs.resourceGroup.value -ne $ResourceGroup) { throw 'Deployment context mismatch.' }
$managementRoot = "https://management.azure.com/subscriptions/$($outputs.subscriptionId.value)/resourceGroups/$ResourceGroup/providers/Microsoft.Web/sites/$($outputs.logicAppName.value)/hostruntime/runtime/webhooks/workflow/api/management/workflows"
if ($EventHubTestId) {
  $workflow = 'wf-eventhub-spliton'
  if ($EventHubScenario -eq 'Batch') { $workflow = 'wf-eventhub-batch' }
  $nextUri = "$managementRoot/$workflow/runs?api-version=2022-03-01&`$top=250"
  $allEvents = New-Object 'System.Collections.Generic.List[object]'
  $batchSizes = New-Object 'System.Collections.Generic.List[int]'
  $seenRuns = @{}
  $pages = 0
  while ($nextUri) {
    $page = Invoke-LabAz -Arguments @('rest','--subscription',$outputs.subscriptionId.value,'--method','get','--uri',$nextUri,'-o','json') | ConvertFrom-Json
    foreach ($run in @(Get-LabItems -Response $page)) {
      $runId = ($run.name -split '/')[-1]
      if ($seenRuns.ContainsKey($runId)) { continue }
      $seenRuns[$runId] = $true
      $runProperties = Get-LabProperties -Resource $run
      if ([DateTimeOffset]$runProperties.startTime -lt $SinceUtc -or $runProperties.status -ne 'Succeeded') { continue }
      $actionUri = "$managementRoot/$workflow/runs/$runId/actions/Summary?api-version=2022-03-01"
      $action = Invoke-LabAz -Arguments @('rest','--subscription',$outputs.subscriptionId.value,'--method','get','--uri',$actionUri,'-o','json') | ConvertFrom-Json
      $actionProperties = Get-LabProperties -Resource $action
      if (-not $actionProperties.outputsLink.uri) { throw 'Summary outputs unavailable; cannot prove event processing.' }
      $summary = Invoke-RestMethod -Method Get -Uri $actionProperties.outputsLink.uri -TimeoutSec 60
      $matchedEvents = @($summary.events | Where-Object { $_.testId -eq $EventHubTestId })
      if ($matchedEvents.Count -gt 0) {
        if ($EventHubScenario -eq 'SplitOn' -and @($summary.events).Count -ne 1) { throw 'Split On workflow returned more than one event in a run.' }
        $batchSizes.Add($matchedEvents.Count)
      }
      foreach ($event in $summary.events) {
        if ($event.testId -eq $EventHubTestId) { $allEvents.Add($event) }
      }
    }
    $pages++
    if ($pages -ge 40 -and $page.nextLink) { throw 'Run inventory exceeded safety limit; narrow SinceUtc and inspect portal.' }
    $nextUri = $page.nextLink
  }
  if ($allEvents.Count -ne $ExpectedEvents) { throw "Expected $ExpectedEvents completed events, found $($allEvents.Count). Allow ingestion to finish and rerun, or inspect failed runs; do not resend blindly." }
  $expected = @(for ($index = 0; $index -lt $ExpectedEvents; $index++) { New-LabEvent -Index $index -TestId $EventHubTestId })
  Assert-LabResponse -Response @{ processed = $allEvents.Count; events = $allEvents.ToArray() } -ExpectedEvents $expected
  $proof = [pscustomobject]@{ TestId = $EventHubTestId; Scenario = $EventHubScenario; VerifiedEvents = $allEvents.Count; VerifiedRuns = $batchSizes.Count; ObservedBatchSizes = ($batchSizes -join ','); Status = 'Passed'; VerifiedUtc = [DateTime]::UtcNow.ToString('o') }
  $evidenceDirectory = Join-Path $root 'evidence'
  New-Item -ItemType Directory -Path $evidenceDirectory -Force | Out-Null
  $proof | ConvertTo-Json -Depth 10 | Set-Content (Join-Path $evidenceDirectory ('eventhub-proof-' + [guid]::NewGuid().ToString('N') + '.json')) -Encoding UTF8
  $proof
  return
}
$inventory = Invoke-LabAz -Arguments @('rest','--subscription',$outputs.subscriptionId.value,'--method','get','--uri',"${managementRoot}?api-version=2022-03-01",'-o','json') | ConvertFrom-Json
foreach ($directory in Get-ChildItem "$root\workflows" -Directory) {
  $registered = @(Get-LabItems -Response $inventory | Where-Object { ($_.name -split '/')[-1] -eq $directory.Name })
  if ($registered.Count -ne 1 -or (Get-LabProperties -Resource $registered[0]).health.state -ne 'Healthy') { throw "Workflow not healthy or not registered: $($directory.Name)" }
}
$results = @()
foreach ($scenario in 'PerEventStateful','PerEventStateless','PerEventHybrid','BatchForeach','BatchSelect','BatchSelectStateless','BatchHybrid','ProducerForeach','ProducerBatch','ProducerHybrid') {
  $results += & "$PSScriptRoot\run-tests.ps1" -ResourceGroup $ResourceGroup -Scenario $scenario -Events $Events -BatchSize 3 -ChunkSize 2
}
$callbackUri = "$managementRoot/wf-batch-hybrid/triggers/manual/listCallbackUrl?api-version=2022-03-01"
$url = Invoke-LabAz -Arguments @('rest','--subscription',$outputs.subscriptionId.value,'--method','post','--uri',$callbackUri,'--query','value','-o','tsv')
$failureTestId = 'failure-' + [guid]::NewGuid().ToString('N')
$badBody = @{ testId = $failureTestId; events = @(@{ severity = @{ invalid = $true }; testId = $failureTestId; seq = 0 }) } | ConvertTo-Json -Depth 8 -Compress
$statusCode = 0
try { Invoke-RestMethod -Method Post -Uri $url -ContentType 'application/json' -Body $badBody -TimeoutSec 120 | Out-Null } catch {
  if ($_.Exception.Response) { $statusCode = [int]$_.Exception.Response.StatusCode }
}
if ($statusCode -ne 502) { throw "Expected explicit hybrid child failure HTTP 502, received $statusCode." }
$replayTestId = 'replay-' + [guid]::NewGuid().ToString('N')
$replayEvent = New-LabEvent -Index 3 -TestId $replayTestId
$replayBody = @{ testId = $replayTestId; events = @($replayEvent) } | ConvertTo-Json -Depth 8 -Compress
for ($attempt = 0; $attempt -lt 2; $attempt++) {
  $response = Invoke-RestMethod -Method Post -Uri $url -ContentType 'application/json' -Body $replayBody -TimeoutSec 120
  Assert-LabResponse -Response $response -ExpectedEvents @($replayEvent)
}
$results | Format-Table Scenario,VerifiedEvents,Calls,Failures,P95ms
$evidenceDirectory = Join-Path $root 'evidence'
New-Item -ItemType Directory -Path $evidenceDirectory -Force | Out-Null
[pscustomobject]@{
  Status = 'Passed'; VerifiedUtc = [DateTime]::UtcNow.ToString('o'); SubscriptionId = $outputs.subscriptionId.value
  ResourceGroup = $ResourceGroup; LogicApp = $outputs.logicAppName.value; Scenarios = $results
  FailurePropagation = @{ ExpectedHttpStatus = 502; ActualHttpStatus = $statusCode; TestId = $failureTestId }
  Replay = @{ Attempts = 2; Verified = $true; TestId = $replayTestId }
} | ConvertTo-Json -Depth 12 | Set-Content (Join-Path $evidenceDirectory ('http-proof-' + [guid]::NewGuid().ToString('N') + '.json')) -Encoding UTF8
Write-Host 'PASS: HTTP scenarios, producer send workflows, explicit child failure, and replay-safe transformation. Producer hub delivery, Event Hubs ingestion, storage evidence, retention cleanup and scale tests require separate checks.'