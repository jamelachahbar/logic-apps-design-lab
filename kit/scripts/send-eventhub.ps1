<# Sends synthetic events with an Entra ID token (Azure Event Hubs Data Sender). Sending is not processing proof. #>
param(
  [Parameter(Mandatory=$true)][string]$ResourceGroup,
  [ValidateRange(1,2147483647)][int]$Events = 1000,
  [string]$TestId = ([guid]::NewGuid().ToString('N')),
  [ValidateRange(1,1000)][int]$BatchSize = 1
)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\lab-common.ps1"
$root = Split-Path -Parent $PSScriptRoot
$outputs = Get-Content "$root\lab-outputs.json" -Raw | ConvertFrom-Json
if (-not $outputs.subscriptionId.value -or $outputs.resourceGroup.value -ne $ResourceGroup -or -not $outputs.eventHubFullyQualifiedNamespace.value) { throw 'Redeploy with current deploy.ps1 to record the Event Hubs namespace and subscription.' }
$eventHub = $outputs.eventHubName.value
$accessToken = Invoke-LabAz -Arguments @('account','get-access-token','--subscription',$outputs.subscriptionId.value,'--resource','https://eventhubs.azure.net','--query','accessToken','-o','tsv')
if (-not $accessToken) { throw 'No Entra token returned for Event Hubs.' }
$resourceUri = "https://$($outputs.eventHubFullyQualifiedNamespace.value)/$eventHub"
$token = "Bearer $accessToken"
Add-Type -AssemblyName System.Net.Http
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
$client = New-Object System.Net.Http.HttpClient
$client.Timeout = [TimeSpan]::FromSeconds(60)
$start = [DateTime]::UtcNow
$sent = 0
try {
  for ($offset = 0; $offset -lt $Events; $offset += $BatchSize) {
    $batchEvents = @(for ($index = $offset; $index -lt [math]::Min($offset + $BatchSize, $Events); $index++) { New-LabEvent -Index $index -TestId $TestId })
    $payload = New-LabEventHubPayload -Events $batchEvents -Batch:($BatchSize -gt 1)
    if ([Text.Encoding]::UTF8.GetByteCount($payload.Body) -gt 1000000) { throw 'Event Hubs REST request exceeds conservative 1 MB limit; reduce BatchSize.' }
    $requestUri = "$resourceUri/messages"
    if ($BatchSize -gt 1) { $requestUri = "$resourceUri/messages?api-version=2014-01" }
    $request = New-Object System.Net.Http.HttpRequestMessage([System.Net.Http.HttpMethod]::Post, $requestUri)
    try {
      [void]$request.Headers.TryAddWithoutValidation('Authorization', $token)
      $request.Content = New-Object System.Net.Http.StringContent($payload.Body, [Text.Encoding]::UTF8, $payload.ContentType)
      $request.Content.Headers.ContentType = New-Object System.Net.Http.Headers.MediaTypeHeaderValue($payload.ContentType)
      $response = $client.SendAsync($request).GetAwaiter().GetResult()
      try {
        if (-not $response.IsSuccessStatusCode) { throw "Event Hubs send failed: HTTP $([int]$response.StatusCode). 401/403: wait for role assignment propagation or check Azure Event Hubs Data Sender. $sent events were accepted before failure." }
        $sent += $batchEvents.Count
      } finally { $response.Dispose() }
    } finally { $request.Dispose() }
  }
} finally {
  $client.Dispose()
  $accessToken = $null
  $token = $null
}
$result = [pscustomobject]@{ TestId = $TestId; SentEvents = $sent; StartUtc = $start.ToString('o'); EndUtc = [DateTime]::UtcNow.ToString('o'); EventHub = $eventHub }
$result | Export-Csv "$root\eventhub-sends.csv" -Append -NoTypeInformation
$result
Write-Host 'Accepted by Event Hubs only. Verify Summary action outputs with verify-live.ps1 -EventHubTestId before claiming processing success.'
