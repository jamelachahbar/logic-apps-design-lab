<#
  Ingests synthetic security-like rows into the lab's dedicated custom table.
  Uses the signed-in operator's Entra token; never reads customer telemetry.
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory=$true)][string]$ResourceGroup,
  [ValidateRange(1,100000)][int]$Rows = 50,
  [ValidateRange(1,1000)][int]$ChunkSize = 500,
  [string]$TestId = ([guid]::NewGuid().ToString('N')),
  [string]$SubscriptionId
)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\lab-common.ps1"
$root = Split-Path -Parent $PSScriptRoot
$queryOutputsPath = Join-Path $root 'real-query-outputs.json'
if (-not (Test-Path -LiteralPath $queryOutputsPath -PathType Leaf)) { throw 'Run deploy-real-query.ps1 first; real-query-outputs.json is missing.' }
$outputs = Get-Content -LiteralPath $queryOutputsPath -Raw | ConvertFrom-Json
if ($outputs.resourceGroup -ne $ResourceGroup) { throw 'Resource group does not match real-query-outputs.json.' }
if ($SubscriptionId -and "$SubscriptionId" -ne $outputs.subscriptionId) { throw 'Subscription does not match real-query-outputs.json.' }
if ($TestId -notmatch '^[A-Za-z0-9_-]{1,64}$') { throw 'TestId must contain 1-64 letters, digits, underscores, or hyphens.' }
$token = Invoke-LabAz -Arguments @('account','get-access-token','--subscription',$outputs.subscriptionId,'--resource','https://monitor.azure.com/','--query','accessToken','-o','tsv')
if (-not $token) { throw 'Could not acquire an Azure Monitor Logs ingestion token.' }
$endpoint = [string]$outputs.dataCollectionEndpoint
$endpoint = $endpoint.TrimEnd('/')
$uri = "$endpoint/dataCollectionRules/$($outputs.dataCollectionRuleImmutableId)/streams/$($outputs.streamName)?api-version=2023-01-01"
$actionTypes = @('ProcessCreated','NetworkConnection','FileCreated','LogonSuccess')
$sent = 0
try {
  for ($offset = 0; $offset -lt $Rows; $offset += $ChunkSize) {
    $count = [math]::Min($ChunkSize, $Rows - $offset)
    $records = @(
      for ($index = $offset; $index -lt ($offset + $count); $index++) {
        [ordered]@{
          Time = [DateTime]::UtcNow.AddMilliseconds($index).ToString('o')
          TestId = $TestId
          Seq = $index
          Source = 'synthetic-lab'
          DeviceName = "host-$($index % 50)"
          ActionType = $actionTypes[$index % $actionTypes.Count]
        }
      }
    )
    $payload = ConvertTo-Json -InputObject $records -Depth 6 -Compress
    Invoke-RestMethod -Method Post -Uri $uri -TimeoutSec 120 -Headers @{
      Authorization = "Bearer $token"
      'Content-Type' = 'application/json'
    } -Body $payload | Out-Null
    $sent += $count
  }
} finally {
  $token = $null
}
if ($sent -ne $Rows) { throw "Ingestion submitted $sent of $Rows rows; do not run the workflow until the data is verified." }
$result = [pscustomobject]@{
  TestId = $TestId
  Rows = $sent
  FirstSeq = 0
  LastSeq = $sent - 1
  SubmittedUtc = [DateTime]::UtcNow.ToString('o')
  Status = 'Submitted; wait for Azure Monitor Logs ingestion before querying.'
}
Write-Host 'Synthetic rows submitted. Azure Monitor Logs ingestion is asynchronous; wait a few minutes before testing.'
$result
