<# Collects minute-grain transaction evidence and optional duration-adjusted idle subtraction. #>
param(
  [Parameter(Mandatory=$true)][string]$StartUtc,
  [Parameter(Mandatory=$true)][string]$EndUtc,
  [string]$BaselineStartUtc,
  [string]$BaselineEndUtc,
  [ValidateRange(0,2147483647)][int]$VerifiedEvents = 0,
  [string]$TestId = ([guid]::NewGuid().ToString('N')),
  [switch]$IncludeCompute,
  [switch]$IncludeProducerDelivery,
  # Event Hubs IncomingMessages can be stamped 1-2 minutes after the send; extend only the delivery query end.
  [ValidateRange(0,30)][int]$DeliverySettleMinutes = 5
)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\lab-common.ps1"
$root = Split-Path -Parent $PSScriptRoot
$outputs = Get-Content "$root\lab-outputs.json" -Raw | ConvertFrom-Json
if (-not $outputs.subscriptionId.value -or -not $outputs.storageAccountId.value) { throw 'Deployment outputs must include subscriptionId and storageAccountId.' }
if (-not $outputs.planSku -or -not $outputs.retentionDays -or -not $outputs.flowRunTimeoutDays -or -not $outputs.maxWorkerLimit) {
  Write-Warning 'Deployment outputs do not record the experiment configuration. Configuration columns will be blank; redeploy with the current kit before comparing variants.'
}
function Get-AlignedWindow {
  param([string]$Start, [string]$End)
  if ($Start -notmatch '(Z|[+-]\d\d:\d\d)$' -or $End -notmatch '(Z|[+-]\d\d:\d\d)$') { throw 'Use ISO timestamps with explicit UTC Z or timezone offset.' }
  $startTime = [DateTimeOffset]::Parse($Start).UtcDateTime
  $endTime = [DateTimeOffset]::Parse($End).UtcDateTime
  if ($endTime -le $startTime) { throw 'End must be after start.' }
  $startTime = $startTime.AddTicks(-($startTime.Ticks % [TimeSpan]::TicksPerMinute))
  $remainder = $endTime.Ticks % [TimeSpan]::TicksPerMinute
  if ($remainder -gt 0) { $endTime = $endTime.AddTicks([TimeSpan]::TicksPerMinute - $remainder) }
  if ($endTime -gt [DateTime]::UtcNow) { throw 'Measurement window must be complete, not in the future.' }
  @{ Start = $startTime.ToString('o'); End = $endTime.ToString('o'); Seconds = ($endTime - $startTime).TotalSeconds }
}
$window = Get-AlignedWindow -Start $StartUtc -End $EndUtc
$baseline = $null
if ([bool]$BaselineStartUtc -ne [bool]$BaselineEndUtc) { throw 'Supply both baseline timestamps or neither.' }
if ($BaselineStartUtc) {
  $baseline = Get-AlignedWindow -Start $BaselineStartUtc -End $BaselineEndUtc
  if ([DateTime]$baseline.Start -lt [DateTime]$window.End -and [DateTime]$baseline.End -gt [DateTime]$window.Start) { throw 'Baseline and experiment windows must not overlap.' }
}
$evidenceId = [guid]::NewGuid().ToString('N')
$evidenceDirectory = Join-Path $root 'evidence'
New-Item -ItemType Directory -Path $evidenceDirectory -Force | Out-Null
function Get-TransactionEvidence {
  param([string]$Service, [hashtable]$TimeWindow, [string]$Label)
  $resourceId = "$($outputs.storageAccountId.value)/$Service/default"
  $json = Invoke-LabAz -Arguments @('monitor','metrics','list','--subscription',$outputs.subscriptionId.value,'--resource',$resourceId,'--metric','Transactions','--aggregation','Total','--interval','PT1M','--start-time',$TimeWindow.Start,'--end-time',$TimeWindow.End,'--filter',"ApiName eq '*'",'-o','json')
  $json | Set-Content (Join-Path $evidenceDirectory "$evidenceId-$Label-$Service.json") -Encoding UTF8
  $metrics = $json | ConvertFrom-Json
  if (-not $metrics.value -or $metrics.value[0].errorCode -and $metrics.value[0].errorCode -ne 'Success') { throw "Metrics unavailable for $Service." }
  $dataPoints = @($metrics.value[0].timeseries | ForEach-Object { $_.data } | Where-Object { $null -ne $_.total })
  if ($dataPoints.Count -eq 0) { throw "No transaction data for $Service. Wait for ingestion and retry; missing data is not zero." }
  foreach ($series in $metrics.value[0].timeseries) {
    [pscustomobject]@{
      Service = $Service
      ApiName = ($series.metadatavalues | Where-Object { $_.name.value -eq 'ApiName' }).value
      Transactions = [double](($series.data | Measure-Object -Property total -Sum).Sum)
    }
  }
}
$rows = @()
foreach ($service in 'blobServices','tableServices','queueServices','fileServices') {
  $raw = @(Get-TransactionEvidence -Service $service -TimeWindow $window -Label experiment)
  $raw | Export-Csv (Join-Path $evidenceDirectory "$evidenceId-experiment-$service.csv") -NoTypeInformation
  $total = [double](($raw | Measure-Object Transactions -Sum).Sum)
  $expectedIdle = $null
  $adjusted = $null
  if ($baseline) {
    $idle = @(Get-TransactionEvidence -Service $service -TimeWindow $baseline -Label baseline)
    $expectedIdle = [double](($idle | Measure-Object Transactions -Sum).Sum) * $window.Seconds / $baseline.Seconds
    $adjusted = $total - $expectedIdle
  }
  $rows += [pscustomobject]@{ Service = $service; RawTransactions = $total; ExpectedIdleTransactions = $expectedIdle; AdjustedTransactions = $adjusted }
}
$totalRaw = [double](($rows | Measure-Object RawTransactions -Sum).Sum)
$totalAdjusted = $null
$transactionsPerEvent = $null
if ($baseline) {
  $totalAdjusted = [double](($rows | Measure-Object AdjustedTransactions -Sum).Sum)
  if ($VerifiedEvents -gt 0) { $transactionsPerEvent = $totalAdjusted / $VerifiedEvents }
  if ($totalAdjusted -le 0) { Write-Warning 'Adjusted signal is at or below idle noise. Increase workload/window or repeat; do not claim savings.' }
}
$averageCpu = $null
$averageMemory = $null
$currentWorkers = $null
if ($IncludeCompute) {
  if (-not $outputs.planId.value -or -not $outputs.logicAppId.value) { throw 'Redeploy to record plan and Logic App IDs for compute evidence.' }
  $computeJson = Invoke-LabAz -Arguments @('monitor','metrics','list','--subscription',$outputs.subscriptionId.value,'--resource',$outputs.planId.value,'--metric','CpuPercentage','MemoryPercentage','--aggregation','Average','--interval','PT1M','--start-time',$window.Start,'--end-time',$window.End,'-o','json')
  $computeJson | Set-Content (Join-Path $evidenceDirectory "$evidenceId-compute.json") -Encoding UTF8
  $compute = $computeJson | ConvertFrom-Json
  foreach ($metric in $compute.value) {
    $values = @($metric.timeseries | ForEach-Object { $_.data } | Where-Object { $null -ne $_.average })
    if ($values.Count -eq 0) { throw "No compute data for $($metric.name.value)." }
    $average = [double](($values | Measure-Object average -Average).Average)
    if ($metric.name.value -eq 'CpuPercentage') { $averageCpu = $average }
    if ($metric.name.value -eq 'MemoryPercentage') { $averageMemory = $average }
  }
  if ($null -eq $averageCpu -or $null -eq $averageMemory) { throw 'CPU and memory metric series are required for compute evidence.' }
  $instancesUri = "https://management.azure.com$($outputs.logicAppId.value)/instances?api-version=2023-01-01"
  $instancesJson = Invoke-LabAz -Arguments @('rest','--subscription',$outputs.subscriptionId.value,'--method','get','--uri',$instancesUri,'-o','json')
  $instancesJson | Set-Content (Join-Path $evidenceDirectory "$evidenceId-instances-now.json") -Encoding UTF8
  $currentWorkers = @(($instancesJson | ConvertFrom-Json).value).Count
}
$producerIncoming = $null
if ($IncludeProducerDelivery) {
  if (-not $outputs.eventHubNamespaceId.value -or -not $outputs.producerEventHubName.value) { throw 'Redeploy with the current kit to record the producer event hub.' }
  $deliveryEnd = ([DateTime]$window.End).ToUniversalTime().AddMinutes($DeliverySettleMinutes)
  if ($deliveryEnd -gt [DateTime]::UtcNow) { throw "Wait until $($deliveryEnd.ToString('o')) for producer delivery metrics, or lower -DeliverySettleMinutes." }
  $deliveryJson = Invoke-LabAz -Arguments @('monitor','metrics','list','--subscription',$outputs.subscriptionId.value,'--resource',$outputs.eventHubNamespaceId.value,'--metric','IncomingMessages','--aggregation','Total','--interval','PT1M','--start-time',$window.Start,'--end-time',$deliveryEnd.ToString('o'),'--filter',"EntityName eq '$($outputs.producerEventHubName.value)'",'-o','json')
  $deliveryJson | Set-Content (Join-Path $evidenceDirectory "$evidenceId-producer-delivery.json") -Encoding UTF8
  $deliveryPoints = @(($deliveryJson | ConvertFrom-Json).value | ForEach-Object { $_.timeseries } | ForEach-Object { $_.data } | Where-Object { $null -ne $_.total })
  if ($deliveryPoints.Count -eq 0) { throw 'No Event Hubs IncomingMessages data for the producer hub. Wait for ingestion and retry; missing data is not zero.' }
  $producerIncoming = [double](($deliveryPoints | Measure-Object total -Sum).Sum)
  if ($VerifiedEvents -gt 0 -and $producerIncoming -ne $VerifiedEvents) { Write-Warning "Producer hub received $producerIncoming messages; runner verified $VerifiedEvents. Check window alignment, retries, or other senders." }
}
$summary = [pscustomobject]@{
  TestId = $TestId; EvidenceId = $evidenceId; StartUtc = $window.Start; EndUtc = $window.End
  BaselineStartUtc = $BaselineStartUtc; BaselineEndUtc = $BaselineEndUtc; VerifiedEvents = $VerifiedEvents
  PlanSku = $outputs.planSku.value; RetentionDays = $outputs.retentionDays.value
  FlowRunTimeoutDays = $outputs.flowRunTimeoutDays.value; MaxWorkerLimit = $outputs.maxWorkerLimit.value
  RawTransactions = $totalRaw; AdjustedTransactions = $totalAdjusted; TransactionsPerVerifiedEvent = $transactionsPerEvent
  AvgCpuPct = $averageCpu; AvgMemoryPct = $averageMemory; CurrentWorkerCount = $currentWorkers
  ProducerIncomingMessages = $producerIncoming
}
$rows | Export-Csv (Join-Path $evidenceDirectory "$evidenceId-services.csv") -NoTypeInformation
$summary | Export-LabCsvAppend -Path "$root\measurements.csv"
$summary
Write-Host 'Raw metrics and per-API details saved in evidence/. Counts include runtime activity and are not a monetary bill or per-workflow attribution.'
