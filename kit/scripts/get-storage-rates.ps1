<#
  Fetches public EUR transaction meters for the base lab's Standard_LRS StorageV2
  configuration. Uses the highest applicable operation rate per service, not an
  invented workload-weighted price. The resulting estimate is a rate upper bound.
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory=$true)][ValidatePattern('^[a-z0-9]+$')][string]$Region,
  [string]$OutputPath,
  [string]$MetersPath
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
if (-not $OutputPath) { $OutputPath = Join-Path $root 'cost-rates.csv' }
if (-not $MetersPath) { $MetersPath = Join-Path $root 'cost-retail-meters.csv' }
$filter = "serviceName eq 'Storage' and armRegionName eq '$Region' and priceType eq 'Consumption'"
$source = 'https://prices.azure.com/api/retail/prices?currencyCode=EUR&$filter=' + [uri]::EscapeDataString($filter)
$next = $source
$items = New-Object 'System.Collections.Generic.List[object]'
$seen = @{}
while ($next) {
  if ($seen.ContainsKey($next)) { throw 'Retail Prices API returned a repeated page.' }
  $seen[$next] = $true
  $page = Invoke-RestMethod -Uri $next -Method Get -TimeoutSec 120
  if ($null -eq $page.Items) { throw 'Retail Prices API response has no Items collection.' }
  foreach ($item in $page.Items) { $items.Add($item) }
  $next = $page.NextPageLink
  if ($next -and -not ([uri]$next).AbsoluteUri.StartsWith('https://prices.azure.com/')) { throw 'Unexpected Retail Prices API pagination host.' }
}
$selections = @(
  @{ Service = 'blobServices'; Product = 'General Block Blob v2'; Sku = 'Hot LRS' },
  @{ Service = 'tableServices'; Product = 'Tables'; Sku = 'Standard LRS' },
  @{ Service = 'queueServices'; Product = 'Queues v2'; Sku = 'Standard LRS' },
  @{ Service = 'fileServices'; Product = 'Files v2'; Sku = 'Standard LRS' }
)
$retrieved = [DateTime]::UtcNow
$meters = New-Object 'System.Collections.Generic.List[object]'
$rates = foreach ($selection in $selections) {
  $matches = @($items | Where-Object {
    $_.productName -ceq $selection.Product -and $_.skuName -ceq $selection.Sku -and
    $_.armRegionName -ceq $Region -and $_.currencyCode -ceq 'EUR' -and
    $_.type -ceq 'Consumption' -and
    $_.unitOfMeasure -ceq '10K' -and $_.meterName -match 'Operations$' -and
    [DateTime]$_.effectiveStartDate -le $retrieved -and [double]$_.tierMinimumUnits -eq 0
  })
  if ($matches.Count -eq 0) { throw "No current 10K transaction meters found for $($selection.Service) ($($selection.Product), $($selection.Sku), $Region)." }
  $current = @($matches | Group-Object { $_.meterId } | ForEach-Object {
    $_.Group | Sort-Object { [DateTime]$_.effectiveStartDate } -Descending | Select-Object -First 1
  })
  foreach ($meter in $current) {
    if ($null -eq $meter.retailPrice -or [double]$meter.retailPrice -lt 0) { throw "Invalid price for $($meter.meterName)." }
    $meters.Add([pscustomobject]@{
      Service = $selection.Service; Region = $Region; Currency = 'EUR'
      ProductName = $meter.productName; SkuName = $meter.skuName
      MeterName = $meter.meterName; MeterId = $meter.meterId; UnitOfMeasure = $meter.unitOfMeasure
      PriceEURPer10000Transactions = ([double]$meter.retailPrice).ToString('R', [Globalization.CultureInfo]::InvariantCulture)
      EffectiveStartDate = ([DateTime]$meter.effectiveStartDate).ToUniversalTime().ToString('o'); RetrievedUtc = $retrieved.ToString('o')
      Source = $source
    })
  }
  $maximum = $current | Sort-Object { [double]$_.retailPrice } -Descending | Select-Object -First 1
  [pscustomobject]@{
    Service = $selection.Service
    PriceEURPer10000Transactions = ([double]$maximum.retailPrice).ToString('R', [Globalization.CultureInfo]::InvariantCulture)
    Source = $source
    RateBasis = 'MaximumApplicableOperationRate'
    Region = $Region; Currency = 'EUR'; ProductName = $maximum.productName; SkuName = $maximum.skuName
    MeterName = $maximum.meterName; MeterId = $maximum.meterId
    EffectiveStartDate = ([DateTime]$maximum.effectiveStartDate).ToUniversalTime().ToString('o'); RetrievedUtc = $retrieved.ToString('o')
  }
}
$meters | Export-Csv -LiteralPath $MetersPath -NoTypeInformation
$rates | Export-Csv -LiteralPath $OutputPath -NoTypeInformation
Write-Warning 'Rates use the highest applicable operation price per service (Standard_LRS StorageV2, Hot block blobs, transaction-optimized Files). This is a conservative rate bound, not a weighted bill estimate. See the meter CSV for individual prices.'
$rates
