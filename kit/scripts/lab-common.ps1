function Invoke-LabAz {
  param([Parameter(Mandatory=$true)][string[]]$Arguments)
  $command = Get-Command az -ErrorAction Stop
  $cliPython = $null
  if ($command.CommandType -eq 'Application' -and [IO.Path]::GetExtension($command.Source) -eq '.cmd') {
    $candidate = Join-Path (Split-Path -Parent $command.Source) '..\python.exe'
    if (Test-Path $candidate) { $cliPython = $candidate }
  }
  if ($cliPython) { $commandOutput = & $cliPython -IBm azure.cli @Arguments }
  else { $commandOutput = & az @Arguments }
  if ($LASTEXITCODE -ne 0) { throw "Azure CLI failed with exit code $LASTEXITCODE. See CLI error above." }
  $commandOutput
}

function New-LabEvent {
  param([int]$Index, [string]$TestId)
  @{ source = 'synthetic-lab'; severity = @('info','low','medium','HIGH')[$Index % 4]; entity = "host-$($Index % 50)"; seq = $Index; testId = $TestId }
}

function Get-LabItems {
  param($Response)
  if ($Response -is [array]) { $Response }
  elseif ($null -ne $Response.value) { $Response.value }
  else { $Response }
}

function New-LabEventHubPayload {
  param([object[]]$Events, [switch]$Batch)
  if ($Batch) {
    $messages = @($Events | ForEach-Object { @{ Body = ($_ | ConvertTo-Json -Depth 8 -Compress) } })
    [pscustomobject]@{ Body = (ConvertTo-Json -InputObject $messages -Depth 10 -Compress); ContentType = 'application/vnd.microsoft.servicebus.json' }
  } else {
    if ($Events.Count -ne 1) { throw 'Single-send payload requires exactly one event.' }
    [pscustomobject]@{ Body = ($Events[0] | ConvertTo-Json -Depth 8 -Compress); ContentType = 'application/json' }
  }
}

function Get-LabProperties {
  param($Resource)
  if ($null -ne $Resource.properties) { $Resource.properties } else { $Resource }
}

function Publish-LabWorkflows {
  param([string]$SubscriptionId, [string]$LogicAppName, [string]$ZipPath)
  $token = Invoke-LabAz -Arguments @('account','get-access-token','--subscription',$SubscriptionId,'--query','accessToken','-o','tsv')
  if (-not $token) { throw 'No deployment access token returned.' }
  Add-Type -AssemblyName System.Net.Http
  $client = New-Object System.Net.Http.HttpClient
  $client.Timeout = [TimeSpan]::FromMinutes(10)
  $request = New-Object System.Net.Http.HttpRequestMessage([System.Net.Http.HttpMethod]::Post, "https://$LogicAppName.scm.azurewebsites.net/api/zipdeploy")
  try {
    $client.DefaultRequestHeaders.Authorization = New-Object System.Net.Http.Headers.AuthenticationHeaderValue('Bearer', $token)
    $request.Content = New-Object System.Net.Http.StreamContent([IO.File]::OpenRead($ZipPath))
    $request.Content.Headers.ContentType = New-Object System.Net.Http.Headers.MediaTypeHeaderValue('application/zip')
    $response = $client.SendAsync($request).GetAwaiter().GetResult()
    try {
      if (-not $response.IsSuccessStatusCode) { throw "Workflow ZIP upload failed: HTTP $([int]$response.StatusCode)." }
    } finally { $response.Dispose() }
    $latest = $client.GetAsync("https://$LogicAppName.scm.azurewebsites.net/api/deployments/latest").GetAwaiter().GetResult()
    try {
      if (-not $latest.IsSuccessStatusCode) { throw 'Cannot verify workflow deployment status.' }
      $deployment = $latest.Content.ReadAsStringAsync().GetAwaiter().GetResult() | ConvertFrom-Json
      if ($deployment.status -ne 4) { throw "Workflow deployment is not successful; Kudu status $($deployment.status)." }
      [pscustomobject]@{ DeploymentId = $deployment.id; Status = $deployment.status; CompletedUtc = $deployment.end_time }
    } finally { $latest.Dispose() }
  } finally {
    $request.Dispose()
    $client.Dispose()
    $token = $null
  }
}

function Stop-LabValidation {
  param([string]$Code, [string]$Message)
  $exception = New-Object System.InvalidOperationException($Message)
  $exception.Data['LabFailureCode'] = $Code
  throw $exception
}

function Export-LabCsvAppend {
  [CmdletBinding()]
  param(
    [Parameter(Mandatory=$true,ValueFromPipeline=$true)][psobject]$InputObject,
    [Parameter(Mandatory=$true)][string]$Path
  )
  begin { $records = New-Object 'System.Collections.Generic.List[object]' }
  process { $records.Add($InputObject) }
  end {
    if ($records.Count -eq 0) { return }
    if (Test-Path -LiteralPath $Path) {
      $reader = [IO.File]::OpenText($Path)
      try { $existingHeader = $reader.ReadLine() } finally { $reader.Dispose() }
      $expectedHeader = $records[0].PSObject.Properties.Name -join ','
      # Export-Csv quotes headers in Windows PowerShell; compare names only.
      if (($existingHeader -replace '"', '') -ne $expectedHeader) {
        throw "CSV schema changed for '$Path'. Archive the old CSV before appending new results."
      }
    }
    $records | Export-Csv -Path $Path -Append -NoTypeInformation
  }
}

function Get-LabResponseEvents {
  param($Response)
  $actualEvents = @($Response.events)
  if ($null -ne $Response.results) {
    $actualEvents = @($Response.results | Where-Object { $_.name -eq 'Enrich' } | ForEach-Object {
      foreach ($iteration in @($_.outputs)) {
        if ($null -ne $iteration.outputs) { $iteration.outputs } else { $iteration }
      }
    })
  }
  $actualEvents
}

function Assert-LabProducerResponse {
  param($Response, [string]$TestId, [int]$Rows, [int]$StartSeq, [int]$ExpectedSendActions, [int]$ExpectedChildCalls = 0)
  if ($null -eq $Response -or [string]$Response.testId -cne $TestId -or $null -eq $Response.sent -or [int]$Response.sent -ne $Rows) {
    Stop-LabValidation -Code 'producer-count' -Message 'Producer sent count or testId does not match request.'
  }
  if ($null -eq $Response.firstSeq -or $null -eq $Response.lastSeq -or [int]$Response.firstSeq -ne $StartSeq -or [int]$Response.lastSeq -ne ($StartSeq + $Rows - 1)) {
    Stop-LabValidation -Code 'producer-sequence' -Message 'Producer sequence range does not match request.'
  }
  if ($null -eq $Response.sendActions -or [int]$Response.sendActions -ne $ExpectedSendActions) {
    Stop-LabValidation -Code 'producer-actions' -Message 'Producer send-action count does not match the expected pattern.'
  }
  if ($ExpectedChildCalls -gt 0 -and ($null -eq $Response.childCalls -or [int]$Response.childCalls -ne $ExpectedChildCalls)) {
    Stop-LabValidation -Code 'producer-actions' -Message 'Producer child-call count does not match the expected chunking.'
  }
}

function Assert-LabResponse {
  param($Response, [object[]]$ExpectedEvents)
  if ($null -eq $Response -or $null -eq $Response.processed -or [int]$Response.processed -ne $ExpectedEvents.Count) {
    Stop-LabValidation -Code 'processed-count' -Message 'Processed event count does not match request.'
  }
  $actualEvents = @(Get-LabResponseEvents -Response $Response)
  if ($actualEvents.Count -ne $ExpectedEvents.Count) { Stop-LabValidation -Code 'event-count' -Message 'Transformed event count does not match request.' }
  $actualBySequence = @{}
  foreach ($actual in $actualEvents) {
    $key = [string]$actual.seq
    if ($actualBySequence.ContainsKey($key)) { Stop-LabValidation -Code 'duplicate-sequence' -Message 'Duplicate event sequence returned.' }
    $actualBySequence[$key] = $actual
  }
  foreach ($expected in $ExpectedEvents) {
    $actual = $actualBySequence[[string]$expected.seq]
    $severity = ([string]$expected.severity).ToUpperInvariant()
    $route = 'sentinel-default'
    if ($severity -eq 'HIGH') { $route = 'sentinel-priority' }
    if ($null -eq $actual -or $actual.source -cne $expected.source -or $actual.entity -cne $expected.entity -or
        $actual.testId -cne $expected.testId -or $actual.severity -cne $severity -or $actual.routedTo -cne $route) {
      Stop-LabValidation -Code 'transformation' -Message "Transformation mismatch for sequence $($expected.seq)."
    }
  }
}