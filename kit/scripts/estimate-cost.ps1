<#
  Estimates monthly Azure Storage transaction charges from one measured run.
  Prices are supplied by the lab operator; this script does not call Azure.
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory=$true)][string]$MeasurementId,
  [Parameter(Mandatory=$true)][ValidateRange(1,1000000000000)][long]$MonthlyEvents,
  [Parameter(Mandatory=$true)][string]$RatesCsv,
  [string]$MeasurementsCsv,
  [string]$EvidenceDirectory,
  [string]$OutputPath
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
if (-not $MeasurementsCsv) { $MeasurementsCsv = Join-Path $root 'measurements.csv' }
if (-not $EvidenceDirectory) { $EvidenceDirectory = Join-Path $root 'evidence' }
if (-not $OutputPath) {
  $OutputPath = Join-Path $EvidenceDirectory ("cost-estimate-$MeasurementId-" + [DateTime]::UtcNow.ToString('yyyyMMddTHHmmssZ') + '.csv')
}
foreach ($path in @($MeasurementsCsv, $RatesCsv)) {
  if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { throw "Required input file not found: $path" }
}
$measurement = @(Import-Csv -LiteralPath $MeasurementsCsv | Where-Object { $_.EvidenceId -ceq $MeasurementId })
if ($measurement.Count -ne 1) { throw 'MeasurementId must match exactly one row in measurements.csv.' }
$measurement = $measurement[0]
if ([string]::IsNullOrWhiteSpace($measurement.BaselineStartUtc) -or [string]::IsNullOrWhiteSpace($measurement.BaselineEndUtc)) {
  throw 'A matching idle baseline is required before estimating transaction cost.'
}
$verifiedEvents = 0L
$adjustedTotal = 0.0
if (-not [long]::TryParse([string]$measurement.VerifiedEvents, [ref]$verifiedEvents) -or $verifiedEvents -le 0) {
  throw 'The selected measurement must contain a positive verified-event count.'
}
if (-not [double]::TryParse([string]$measurement.AdjustedTransactions, [Globalization.NumberStyles]::Float, [Globalization.CultureInfo]::InvariantCulture, [ref]$adjustedTotal) -or $adjustedTotal -le 0) {
  throw 'Adjusted transactions are missing, at or below noise, or invalid. Repeat with a stronger signal.'
}
$rates = @(Import-Csv -LiteralPath $RatesCsv)
$estimateBasis = 'OperatorSuppliedRates'
if (@($rates | Where-Object { $_.RateBasis -eq 'MaximumApplicableOperationRate' }).Count -gt 0) {
  if (@($rates | Where-Object { $_.RateBasis -ne 'MaximumApplicableOperationRate' }).Count -gt 0) { throw 'Do not mix retail maximum-rate bounds with operator-weighted prices in one estimate.' }
  $estimateBasis = 'MaximumApplicableOperationRate'
  Write-Warning 'Retail rates are per-service operation-price maxima. Output is a conservative rate bound under the stated Storage configuration, not a workload-weighted bill estimate.'
}
$services = @('blobServices','tableServices','queueServices','fileServices')
$rateByService = @{}
foreach ($service in $services) {
  $matches = @($rates | Where-Object { $_.Service -ceq $service })
  if ($matches.Count -ne 1) { throw "Rates CSV must contain exactly one row for $service." }
  $rate = 0.0
  if (-not [double]::TryParse([string]$matches[0].PriceEURPer10000Transactions, [Globalization.NumberStyles]::Float, [Globalization.CultureInfo]::InvariantCulture, [ref]$rate) -or $rate -lt 0) {
    throw "Enter a non-negative EUR price per 10,000 transactions for $service."
  }
  if ([string]::IsNullOrWhiteSpace($matches[0].Source)) { throw "Record the pricing source for $service." }
  $rateByService[$service] = [pscustomobject]@{ Price = $rate; Source = [string]$matches[0].Source }
}
if ($rates.Count -ne $services.Count) { throw 'Rates CSV must contain only one row for each of the four Storage services.' }
$servicePath = Join-Path $EvidenceDirectory "$MeasurementId-services.csv"
if (-not (Test-Path -LiteralPath $servicePath -PathType Leaf)) { throw "Measured per-service evidence not found: $servicePath" }
$serviceEvidence = @(Import-Csv -LiteralPath $servicePath)
if ($serviceEvidence.Count -ne $services.Count) { throw 'Per-service evidence is incomplete; expected Blob, Table, Queue, and File transaction rows.' }
$results = New-Object 'System.Collections.Generic.List[object]'
$estimatedTotal = 0.0
foreach ($service in $services) {
  $serviceRows = @($serviceEvidence | Where-Object { $_.Service -ceq $service })
  if ($serviceRows.Count -ne 1) { throw "Per-service evidence must contain exactly one row for $service." }
  $adjusted = 0.0
  if (-not [double]::TryParse([string]$serviceRows[0].AdjustedTransactions, [Globalization.NumberStyles]::Float, [Globalization.CultureInfo]::InvariantCulture, [ref]$adjusted) -or $adjusted -lt 0) {
    throw "Adjusted transactions for $service are negative, missing, or invalid. Repeat the measurement; do not convert noise into a cost estimate."
  }
  $perEvent = $adjusted / $verifiedEvents
  $projected = $perEvent * $MonthlyEvents
  $monthlyCost = ($projected / 10000) * $rateByService[$service].Price
  $estimatedTotal += $monthlyCost
  $results.Add([pscustomobject]@{
    MeasurementId = $MeasurementId
    TestId = $measurement.TestId
    Service = $service
    Currency = 'EUR'
    EstimateBasis = $estimateBasis
    MonthlyEvents = $MonthlyEvents
    VerifiedEvents = $verifiedEvents
    AdjustedTransactions = [math]::Round($adjusted, 4)
    TransactionsPerVerifiedEvent = [math]::Round($perEvent, 8)
    ProjectedTransactionsPerMonth = [math]::Round($projected, 2)
    PriceEURPer10000Transactions = $rateByService[$service].Price
    EstimatedEURPerMonth = [math]::Round($monthlyCost, 6)
    PriceSource = $rateByService[$service].Source
  })
}
$results.Add([pscustomobject]@{
  MeasurementId = $MeasurementId
  TestId = $measurement.TestId
  Service = 'TOTAL'
  Currency = 'EUR'
  EstimateBasis = $estimateBasis
  MonthlyEvents = $MonthlyEvents
  VerifiedEvents = $verifiedEvents
  AdjustedTransactions = [math]::Round($adjustedTotal, 4)
  TransactionsPerVerifiedEvent = [math]::Round($adjustedTotal / $verifiedEvents, 8)
  ProjectedTransactionsPerMonth = [math]::Round(($adjustedTotal / $verifiedEvents) * $MonthlyEvents, 2)
  PriceEURPer10000Transactions = $null
  EstimatedEURPerMonth = [math]::Round($estimatedTotal, 6)
  PriceSource = 'Sum of supplied per-service estimates'
})
$outputParent = Split-Path -Parent $OutputPath
if ($outputParent -and -not (Test-Path -LiteralPath $outputParent -PathType Container)) {
  New-Item -ItemType Directory -Path $outputParent -Force | Out-Null
}
$results | Export-Csv -LiteralPath $OutputPath -NoTypeInformation
Write-Host "Transaction-only estimate saved: $OutputPath"
Write-Host 'Not a bill forecast: excludes storage capacity, egress, plan, Log Analytics, Event Hubs, taxes, discounts, and non-transaction meters.'
$results
