param()
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$checks = 0
function Assert-True {
  param([bool]$Condition, [string]$Message)
  if (-not $Condition) { throw $Message }
}
Get-ChildItem $PSScriptRoot -Filter '*.ps1' | ForEach-Object {
  $parseErrors = $null
  $tokens = $null
  [void][Management.Automation.Language.Parser]::ParseFile($_.FullName, [ref]$tokens, [ref]$parseErrors)
  Assert-True ($parseErrors.Count -eq 0) "PowerShell parse errors: $($_.Name)"
  $checks++
}
$definitions = @{}
Get-ChildItem "$root\workflows" -Filter 'workflow.json' -Recurse | ForEach-Object {
  $definitions[$_.Directory.Name] = Get-Content $_.FullName -Raw | ConvertFrom-Json
  $checks++
}
$realQueryRoot = Join-Path $root 'optional\real-query'
$realQueryForeach = Get-Content (Join-Path $realQueryRoot 'workflows\wf-producer-query-foreach\workflow.json') -Raw | ConvertFrom-Json
$realQueryScheduled = Get-Content (Join-Path $realQueryRoot 'workflows\wf-producer-query-scheduled\workflow.json') -Raw | ConvertFrom-Json
$realQueryHttp = Get-Content (Join-Path $realQueryRoot 'workflows\wf-producer-query-http\workflow.json') -Raw | ConvertFrom-Json
$realQueryConnection = Get-Content (Join-Path $realQueryRoot 'connections.json') -Raw | ConvertFrom-Json
Assert-True ($realQueryForeach.kind -eq 'Stateful' -and $realQueryForeach.definition.actions.Run_query_and_list_results_V2.inputs.path -eq '/queryDataV2') 'Real-query baseline must use a stateful Azure Monitor Logs query.'
Assert-True ($realQueryForeach.definition.triggers.manual.inputs.schema.properties.testId.pattern -eq '^[A-Za-z0-9_-]{1,64}$' -and $realQueryForeach.definition.triggers.manual.inputs.schema.properties.rows.maximum -eq 100000) 'Real-query trigger must constrain interpolated TestId and query rows.'
Assert-True ($realQueryForeach.definition.actions.For_each_row.actions.Send_event.inputs.serviceProviderConfiguration.operationId -eq 'sendEvent' -and $realQueryForeach.definition.actions.For_each_row.foreach -eq "@body('Run_query_and_list_results_V2')?['value']") 'Real-query baseline must send one Event Hubs event per query result.'
Assert-True ($realQueryForeach.definition.actions.Failure_response.runAfter.Run_query_and_list_results_V2 -contains 'Failed' -and $realQueryForeach.definition.actions.Send_failure_response.runAfter.For_each_row -contains 'Failed') 'Real-query baseline must return explicit failures for query and send errors.'
Assert-True ($realQueryScheduled.definition.triggers.Recurrence.type -eq 'Recurrence' -and $realQueryScheduled.kind -eq 'Stateful') 'Scheduled query demo must remain a separate stateful recurrence workflow.'
Assert-True ($realQueryConnection.managedApiConnections.azuremonitorlogs.authentication.type -eq 'ManagedServiceIdentity' -and $realQueryConnection.managedApiConnections.azuremonitorlogs.connectionRuntimeUrl -like '@appsetting(*)') 'Azure Monitor Logs connection must use managed identity and app settings.'
Assert-True ($realQueryHttp.definition.actions.Run_query_HTTP.inputs.authentication.audience -eq 'https://api.loganalytics.io' -and $realQueryHttp.definition.actions.Complete_query_result.else.actions.Incomplete_query_response.inputs.statusCode -eq 409) 'HTTP query alternative must use the Logs token audience and reject incomplete data before sending.'
$checks += 7
foreach ($name in 'wf-perevent-hybrid','wf-batch-hybrid') {
  $parent = $definitions[$name]
  $child = $definitions[$parent.definition.actions.Invoke_transform.inputs.host.workflow.id]
  Assert-True ($parent.kind -eq 'Stateful' -and $child.kind -eq 'Stateless') "Invalid nesting: $name"
  Assert-True ([bool]$child.definition.actions.Finally.actions.Response.inputs.body.events) 'Child must return transformed events.'
  Assert-True ($child.definition.actions.Catch.actions.Failure_details.inputs -eq "@result('Try')") 'Child must capture failed scope results.'
  Assert-True ([bool]$child.definition.actions.Finally.actions.Response.inputs.body.success) 'Child must return explicit processing status.'
  Assert-True ($parent.definition.actions.Failure_response.inputs.statusCode -eq 502) 'Parent must surface child failure.'
  $checks++
}
foreach ($name in 'wf-eventhub-spliton','wf-eventhub-batch') {
  $trigger = $definitions[$name].definition.triggers.When_events_arrive
  Assert-True ($trigger.inputs.serviceProviderConfiguration.operationId -eq 'receiveEvents') 'Incorrect Event Hubs trigger operation.'
  Assert-True ([bool]$definitions[$name].definition.actions.Summary.inputs.events) 'Event Hubs workflow must expose verifiable output.'
  $checks++
}
Assert-True ($definitions['wf-eventhub-spliton'].definition.triggers.When_events_arrive.splitOn -eq "@triggerOutputs()?['body']") 'Split On must debatch trigger array.'
Assert-True (-not $definitions['wf-eventhub-batch'].definition.triggers.When_events_arrive.splitOn) 'Batch trigger must not Split On.'
Assert-True ($definitions['wf-eventhub-spliton'].definition.actions.Decode_event.inputs -eq "@json(coalesce(triggerBody()?['contentData'], triggerBody()?['ContentData']))") 'Built-in connector JSON contentData is text, not base64.'
Assert-True ($definitions['wf-eventhub-batch'].definition.actions.Decode_events.inputs.select -eq "@json(coalesce(item()?['contentData'], item()?['ContentData']))") 'Batch JSON contentData decoding must match live connector contract.'
$checks += 2
. "$PSScriptRoot\lab-common.ps1"
$runtimeRecord = @{ name = 'wf-batch-foreach-stateful'; health = @{ state = 'Healthy' }; kind = 'Stateful' }
Assert-True (@(Get-LabItems -Response @($runtimeRecord)).Count -eq 1) 'Direct runtime list contract failed.'
Assert-True ((Get-LabProperties -Resource $runtimeRecord).health.state -eq 'Healthy') 'Direct runtime health contract failed.'
Assert-True (@(Get-LabItems -Response @{ value = @($runtimeRecord) }).Count -eq 1) 'ARM wrapped list contract failed.'
Assert-True ((Get-LabProperties -Resource @{ properties = $runtimeRecord }).health.state -eq 'Healthy') 'ARM wrapped health contract failed.'
$checks += 4
$multipleRecords = @(Get-LabItems -Response @($runtimeRecord,@{ name = 'second'; health = @{ state = 'Healthy' } }))
Assert-True ($multipleRecords.Count -eq 2 -and $multipleRecords[0].name -eq $runtimeRecord.name -and $multipleRecords[1].name -eq 'second') 'Array member enumeration must not turn runtime records into nulls.'
$checks++
$expectedEvent = New-LabEvent -Index 3 -TestId 'local'
$burst = New-LabEventHubPayload -Events @($expectedEvent,(New-LabEvent -Index 4 -TestId 'local')) -Batch
$burstMessages = $burst.Body | ConvertFrom-Json
Assert-True ($burst.ContentType -eq 'application/vnd.microsoft.servicebus.json' -and $burstMessages.Count -eq 2 -and ($burstMessages[0].Body | ConvertFrom-Json).seq -eq 3) 'REST Event Hubs batch payload contract failed.'
$singleBatch = New-LabEventHubPayload -Events @($expectedEvent) -Batch
Assert-True ($singleBatch.Body.StartsWith('[') -and @($singleBatch.Body | ConvertFrom-Json).Count -eq 1) 'Partial REST batch must remain a JSON array.'
$checks += 2
$actualEvent = @{ source = 'synthetic-lab'; entity = 'host-3'; severity = 'HIGH'; routedTo = 'sentinel-priority'; seq = 3; testId = 'local' }
Assert-LabResponse -Response @{ processed = 1; events = @($actualEvent) } -ExpectedEvents @($expectedEvent)
Assert-LabResponse -Response @{ processed = 1; results = @(@{ name = 'Enrich'; repetitionCount = 1; outputs = @(@{ name = 'Enrich'; outputs = $actualEvent; status = 'Succeeded' }) }) } -ExpectedEvents @($expectedEvent)
$checks++
$duplicateRejected = $false
try { Assert-LabResponse -Response @{ processed = 2; events = @($actualEvent,$actualEvent) } -ExpectedEvents @($expectedEvent,$expectedEvent) } catch { $duplicateRejected = $true }
Assert-True $duplicateRejected 'Duplicate output must be rejected.'
$checks += 2
$runnerPath = Join-Path $PSScriptRoot 'run-tests.ps1'
$tokens = $null
$parseErrors = $null
$runner = [Management.Automation.Language.Parser]::ParseFile($runnerPath, [ref]$tokens, [ref]$parseErrors).GetScriptBlock()
foreach ($scenario in 'PerEventStateful','PerEventStateless','PerEventHybrid','BatchForeach','BatchSelect','BatchSelectStateless','BatchHybrid') {
  & {
    $captured = New-Object 'System.Collections.Generic.List[object]'
    function Get-Content {
      param($Path, [switch]$Raw)
      '{"logicAppName":{"value":"mock-app"},"subscriptionId":{"value":"mock-subscription"},"resourceGroup":{"value":"mock"},"planSku":{"value":"WS1"},"retentionDays":{"value":7},"flowRunTimeoutDays":{"value":90},"maxWorkerLimit":{"value":1}}'
    }
    function Test-Path { param($LiteralPath) $false }
    function az { $global:LASTEXITCODE = 0; 'https://mock.invalid/callback' }
    function Invoke-RestMethod {
      param($Method,$Uri,$ContentType,$Body,$TimeoutSec,$Headers)
      $request = $Body | ConvertFrom-Json
      $events = @($request.events)
      if ($scenario -like 'PerEvent*') { $events = @($request) }
      $captured.Add($events.Count)
      $transformed = @($events | ForEach-Object {
        $route = 'sentinel-default'
        if ($_.severity -eq 'HIGH') { $route = 'sentinel-priority' }
        @{ seq = $_.seq; testId = $_.testId; source = $_.source; entity = $_.entity; severity = $_.severity.ToUpperInvariant(); routedTo = $route }
      })
      @{ processed = $events.Count; events = $transformed }
    }
    function Export-Csv { param($Path,[switch]$Append,[switch]$NoTypeInformation) process {} }
    $result = & $runner -ResourceGroup mock -Scenario $scenario -Events 103 -BatchSize 100 -TestId local
    Assert-True ($result.VerifiedEvents -eq 103 -and $result.Failures -eq 0) "Runner verification failed: $scenario"
    Assert-True ($result.PlanSku -eq 'WS1' -and $result.RetentionDays -eq 7 -and $result.FlowRunTimeoutDays -eq 90 -and $result.MaxWorkerLimit -eq 1) "Runner configuration metadata missing: $scenario"
    $expectedCalls = 2
    if ($scenario -like 'PerEvent*') { $expectedCalls = 103 }
    Assert-True ($result.Calls -eq $expectedCalls) "Incorrect call count: $scenario"
    Assert-True (($captured | Measure-Object -Sum).Sum -eq 103) "Extra or missing events: $scenario"
    if ($expectedCalls -eq 2) { Assert-True (($captured -join ',') -eq '100,3') 'Partial batch regression.' }
  }
  $checks++
}
$producerQuery = $definitions['wf-producer-foreach-stateful'].definition.actions.Query_rows | ConvertTo-Json -Depth 20 -Compress
foreach ($name in 'wf-producer-batch-stateful','wf-producer-hybrid') {
  Assert-True (($definitions[$name].definition.actions.Query_rows | ConvertTo-Json -Depth 20 -Compress) -ceq $producerQuery) "Producer query rows must be identical across variants: $name"
}
$foreachSend = $definitions['wf-producer-foreach-stateful'].definition.actions.For_each_row.actions.Send_event.inputs.serviceProviderConfiguration
Assert-True ($definitions['wf-producer-foreach-stateful'].kind -eq 'Stateful' -and $foreachSend.operationId -eq 'sendEvent' -and $foreachSend.connectionName -eq 'eventHubProducer') 'Producer baseline must be stateful For each + Send event on the producer connection.'
$batchLoop = $definitions['wf-producer-batch-stateful'].definition.actions.For_each_chunk
Assert-True ($definitions['wf-producer-batch-stateful'].kind -eq 'Stateful' -and $batchLoop.foreach -like '@chunk(*' -and $batchLoop.actions.Send_events.inputs.serviceProviderConfiguration.operationId -eq 'sendEvents') 'Producer batch must stay stateful and send chunks with Send Multiple Events.'
$hybridLoop = $definitions['wf-producer-hybrid'].definition.actions.For_each_chunk
$producerChild = $definitions[$hybridLoop.actions.Invoke_sender.inputs.host.workflow.id]
Assert-True ($hybridLoop.foreach -like '@chunk(*' -and $hybridLoop.actions.Record_chunk_result.runAfter.Invoke_sender -contains 'Failed') 'Producer hybrid must call the stateless child once per chunk and record failed chunks without aborting the loop.'
Assert-True ($definitions['wf-producer-hybrid'].kind -eq 'Stateful' -and $producerChild.kind -eq 'Stateless' -and $producerChild.definition.actions.For_each_row.actions.Send_event.inputs.serviceProviderConfiguration.operationId -eq 'sendEvent') 'Producer hybrid must be stateful parent + stateless per-row sender.'
$hybridGate = $definitions['wf-producer-hybrid'].definition.actions.All_chunks_sent
Assert-True ($hybridGate.else.actions.Failure_response.inputs.statusCode -eq 502 -and $hybridGate.else.actions.Failure_response.inputs.body.failedChunks -eq "@body('Failed_chunks')") 'Producer hybrid parent must surface failed chunk ranges.'
$childActions = $producerChild.definition.actions
$childFailure = $childActions.Failure_response.inputs.body
$chunkRecord = $hybridLoop.actions.Record_chunk_result.inputs.value
Assert-True ($producerChild.definition.triggers.manual.correlation.clientTrackingId -eq "@triggerBody()?['testId']" -and $childFailure.childRunId -eq '@workflow().run.name' -and $childActions.Response.inputs.body.childRunId -eq $childFailure.childRunId) 'Producer child must correlate successful and failed calls without requiring durable child history.'
Assert-True ($childActions.Failure_response.inputs.statusCode -eq 500 -and $childActions.Failure_response.runAfter.For_each_row -contains 'Failed' -and $childActions.Failure_response.runAfter.For_each_row -contains 'TimedOut') 'Producer child must preserve explicit failures and timeout responses.'
Assert-True ($childFailure.status -eq "@actions('For_each_row')?['status']" -and $childFailure.errorCode -eq "@coalesce(actions('For_each_row')?['error']?['code'], actions('For_each_row')?['code'])") 'Producer failure diagnostics must report actual loop status and available error/action code, not claim row-level delivery.'
foreach ($mapping in @{ childRunId = 'childRunId'; childStatus = 'status'; childCode = 'errorCode' }.GetEnumerator()) {
  $expectedExpression = "@outputs('Invoke_sender')?['body']?['$($mapping.Value)']"
  Assert-True ($chunkRecord.($mapping.Key) -eq $expectedExpression) "Chunk record must safely preserve child diagnostic $($mapping.Key) even if no child response arrives."
}
Assert-True ($chunkRecord.invocationCode -eq "@actions('Invoke_sender')?['code']") 'Invocation code must be available independently of a missing child response.'
$failureKeys = @($childFailure.PSObject.Properties.Name | Sort-Object) -join ','
Assert-True ($failureKeys -eq 'childRunId,error,errorCode,operation,status,success,testId') 'Producer failure response must allowlist diagnostics, excluding raw connector messages, inputs and outputs.'
$checks += 6
$connections = Get-Content "$root\workflows\connections.json" -Raw | ConvertFrom-Json
foreach ($connection in $connections.serviceProviderConnections.PSObject.Properties.Value) {
  Assert-True ($connection.parameterSetName -eq 'ManagedServiceIdentity' -and $connection.parameterValues.authProvider.Type -eq 'ManagedServiceIdentity' -and -not $connection.parameterValues.connectionString) 'Event Hubs connections must use managed identity, not SAS connection strings.'
}
$checks += 6
foreach ($producerCase in @(
  @{ Scenario = 'ProducerForeach'; Actions = 103 },
  @{ Scenario = 'ProducerBatch'; Actions = 5 },
  @{ Scenario = 'ProducerHybrid'; Actions = 103 }
)) {
  & {
    $captured = New-Object 'System.Collections.Generic.List[object]'
    function Get-Content { param($Path, [switch]$Raw) '{"logicAppName":{"value":"mock-app"},"subscriptionId":{"value":"mock-subscription"},"resourceGroup":{"value":"mock"},"planSku":{"value":"WS2"},"retentionDays":{"value":7},"flowRunTimeoutDays":{"value":90},"maxWorkerLimit":{"value":1},"producerEventHubName":{"value":"producer-out"}}' }
    function Test-Path { param($LiteralPath) $false }
    function az { $global:LASTEXITCODE = 0; 'https://mock.invalid/callback' }
    function Invoke-RestMethod {
      param($Method,$Uri,$ContentType,$Body,$TimeoutSec,$Headers)
      $request = $Body | ConvertFrom-Json
      $captured.Add($request)
      $actions = $request.rows
      if ($null -ne $request.chunkSize) { $actions = [math]::Ceiling($request.rows / $request.chunkSize) }
      $childCalls = $null
      if ($producerCase.Scenario -eq 'ProducerHybrid') { $actions = $request.rows; $childCalls = [math]::Ceiling($request.rows / $request.chunkSize) }
      @{ testId = $request.testId; sent = $request.rows; sendActions = $actions; childCalls = $childCalls; firstSeq = $request.startSeq; lastSeq = $request.startSeq + $request.rows - 1 }
    }
    function Export-Csv { param($Path,[switch]$Append,[switch]$NoTypeInformation) process {} }
    $result = & $runner -ResourceGroup mock -Scenario $producerCase.Scenario -Events 103 -BatchSize 100 -ChunkSize 30 -TestId local 6>$null
    Assert-True ($result.VerifiedEvents -eq 103 -and $result.Calls -eq 2 -and $result.Failures -eq 0) "Producer runner verification failed: $($producerCase.Scenario)"
    Assert-True ((($captured | ForEach-Object { $_.rows }) -join ',') -eq '100,3' -and (($captured | ForEach-Object { $_.startSeq }) -join ',') -eq '0,100') 'Producer rows/startSeq split regression.'
    Assert-True ($result.SendActions -eq $producerCase.Actions) "Producer send-action count incorrect: $($producerCase.Scenario)"
    Assert-True (($producerCase.Scenario -in 'ProducerBatch','ProducerHybrid') -eq ($null -ne $result.ChunkSize)) 'Chunk size must only be recorded for chunked producer scenarios.'
  }
  $checks++
}
foreach ($queryScenario in 'ProducerQueryForeach','ProducerQueryHttp') {
  & {
    function Get-Content { param($Path, [switch]$Raw) '{"logicAppName":{"value":"mock-app"},"subscriptionId":{"value":"mock-subscription"},"resourceGroup":{"value":"mock"},"planSku":{"value":"WS2"},"retentionDays":{"value":7},"flowRunTimeoutDays":{"value":90},"maxWorkerLimit":{"value":1},"producerEventHubName":{"value":"producer-out"}}' }
    function Test-Path { param($LiteralPath) $false }
    function az { $global:LASTEXITCODE = 0; 'https://mock.invalid/callback' }
    function Invoke-RestMethod {
      param($Method,$Uri,$ContentType,$Body,$TimeoutSec,$Headers)
      $request = $Body | ConvertFrom-Json
      Assert-True ($request.testId -eq 'seeded-test' -and $request.rows -eq 3 -and $request.startSeq -eq 0) 'Real-query runner must pass the seeded range unchanged.'
      @{ testId = $request.testId; sent = $request.rows; sendActions = $request.rows; firstSeq = $request.startSeq; lastSeq = $request.startSeq + $request.rows - 1 }
    }
    function Export-Csv { param($Path,[switch]$Append,[switch]$NoTypeInformation) process {} }
    $result = & $runner -ResourceGroup mock -Scenario $queryScenario -Events 3 -BatchSize 3 -TestId seeded-test
    $expectedWorkflow = 'wf-producer-query-foreach'
    if ($queryScenario -eq 'ProducerQueryHttp') { $expectedWorkflow = 'wf-producer-query-http' }
    Assert-True ($result.VerifiedEvents -eq 3 -and $result.Calls -eq 1 -and $result.Failures -eq 0 -and $result.Workflow -eq $expectedWorkflow) 'Real-query runner must validate the seeded producer response.'
  }
  $checks++
  & {
    function az { throw 'ProducerQueryForeach must reject a missing TestId before making Azure calls.' }
    $rejected = $false
    try { & $runner -ResourceGroup mock -Scenario $queryScenario -Events 1 | Out-Null } catch { $rejected = $_.Exception.Message -like '*requires the TestId*' }
    Assert-True $rejected 'Real-query runner must require the TestId returned by the seeder.'
  }
  $checks++
}
& {
  function Get-Content { param($Path, [switch]$Raw) '{"logicAppName":{"value":"mock-app"},"subscriptionId":{"value":"mock-subscription"},"resourceGroup":{"value":"mock"},"planSku":{"value":"WS2"},"retentionDays":{"value":7},"flowRunTimeoutDays":{"value":90},"maxWorkerLimit":{"value":1}}' }
  function Test-Path { param($LiteralPath) $false }
  function az { $global:LASTEXITCODE = 0; 'https://mock.invalid/callback' }
  function Invoke-RestMethod {
    param($Method,$Uri,$ContentType,$Body,$TimeoutSec,$Headers)
    $request = $Body | ConvertFrom-Json
    @{ testId = $request.testId; sent = $request.rows; sendActions = $request.rows; firstSeq = $request.startSeq; lastSeq = $request.startSeq + $request.rows - 1 }
  }
  $saved = New-Object 'System.Collections.Generic.List[object]'
  function Export-Csv { param($Path,[switch]$Append,[switch]$NoTypeInformation) process { $saved.Add($_) } }
  $failed = $false
  try { & $runner -ResourceGroup mock -Scenario ProducerBatch -Events 10 -BatchSize 10 -ChunkSize 5 -TestId local -WarningAction SilentlyContinue 6>$null | Out-Null } catch { $failed = $true }
  Assert-True ($failed -and $saved.Count -eq 1 -and $saved[0].Failures -eq 1 -and $saved[0].VerifiedEvents -eq 0) 'Per-row send actions must not pass as a batch producer result.'
}
$checks++
& {
  function Get-Content { param($Path, [switch]$Raw) '{"logicAppName":{"value":"mock-app"},"subscriptionId":{"value":"mock-subscription"},"resourceGroup":{"value":"mock"},"planSku":{"value":"WS2"},"retentionDays":{"value":7},"flowRunTimeoutDays":{"value":90},"maxWorkerLimit":{"value":1}}' }
  function Test-Path { param($LiteralPath) $false }
  function az { $global:LASTEXITCODE = 0; 'https://mock.invalid/callback' }
  function Invoke-RestMethod {
    param($Method,$Uri,$ContentType,$Body,$TimeoutSec,$Headers)
    $request = $Body | ConvertFrom-Json
    @{ testId = $request.testId; sent = $request.rows; sendActions = $request.rows; childCalls = 1; firstSeq = $request.startSeq; lastSeq = $request.startSeq + $request.rows - 1 }
  }
  $saved = New-Object 'System.Collections.Generic.List[object]'
  function Export-Csv { param($Path,[switch]$Append,[switch]$NoTypeInformation) process { $saved.Add($_) } }
  $failed = $false
  try { & $runner -ResourceGroup mock -Scenario ProducerHybrid -Events 10 -BatchSize 10 -ChunkSize 5 -TestId local -WarningAction SilentlyContinue 6>$null | Out-Null } catch { $failed = $true }
  Assert-True ($failed -and $saved.Count -eq 1 -and $saved[0].Failures -eq 1) 'Hybrid producer must reject a parent that did not fan out one child call per chunk.'
}
$checks++
& {
  function az { $global:LASTEXITCODE = 17 }
  $rejected = $false
  try { Invoke-LabAz -Arguments @('mock') } catch { $rejected = $true }
  Assert-True $rejected 'Native CLI failures must terminate scripts.'
}
$checks++
& {
  $metricCalls = New-Object 'System.Collections.Generic.List[object]'
  function Get-Content {
    param($Path, [switch]$Raw)
    '{"subscriptionId":{"value":"mock-subscription"},"storageAccountId":{"value":"/mock/storage"},"planSku":{"value":"WS1"},"retentionDays":{"value":7},"flowRunTimeoutDays":{"value":90},"maxWorkerLimit":{"value":1}}'
  }
  function Test-Path { param($LiteralPath) $false }
  function az {
    $global:LASTEXITCODE = 0
    $metricCalls.Add($args)
    $startIndex = [array]::IndexOf($args, '--start-time')
    $total = 120
    if ($args[$startIndex + 1] -match 'T09:00:00') { $total = 60 }
    @{ value = @(@{ timeseries = @(@{ metadatavalues = @(@{ name = @{ value = 'ApiName' }; value = 'MockOperation' }); data = @(@{ total = $total }) }) }) } | ConvertTo-Json -Depth 10 -Compress
  }
  function New-Item { param($ItemType,$Path,[switch]$Force) }
  function Set-Content { param($Path,$Encoding) process {} }
  function Export-Csv { param($Path,[switch]$Append,[switch]$NoTypeInformation) process {} }
  $tokens = $null
  $parseErrors = $null
  $measure = [Management.Automation.Language.Parser]::ParseFile((Join-Path $PSScriptRoot 'measure.ps1'), [ref]$tokens, [ref]$parseErrors).GetScriptBlock()
  $result = & $measure -StartUtc '2026-11-12T10:00:10Z' -EndUtc '2026-11-12T10:01:10Z' -BaselineStartUtc '2026-11-12T09:00:00Z' -BaselineEndUtc '2026-11-12T10:00:00Z' -VerifiedEvents 100
  Assert-True ($result.RawTransactions -eq 480 -and $result.AdjustedTransactions -eq 472) 'Duration-adjusted baseline arithmetic failed.'
  Assert-True ([math]::Abs($result.TransactionsPerVerifiedEvent - 4.72) -lt 0.0001) 'Transactions per verified event incorrect.'
  Assert-True ($metricCalls.Count -eq 8) 'Expected experiment and baseline calls for all four storage services.'
  foreach ($arguments in $metricCalls) {
    Assert-True ($arguments -contains 'PT1M') 'Metrics must use minute grain.'
  }
  function az { $global:LASTEXITCODE = 0; '{"value":[{"timeseries":[]}]}' }
  $missingRejected = $false
  try { & $measure -StartUtc '2026-11-12T10:00:00Z' -EndUtc '2026-11-12T10:02:00Z' | Out-Null } catch { $missingRejected = $true }
  Assert-True $missingRejected 'Missing metrics must not silently become zero.'
}
$checks += 4
& {
  function Get-Content {
    param($Path, [switch]$Raw)
    '{"logicAppName":{"value":"mock-app"},"subscriptionId":{"value":"mock-subscription"},"resourceGroup":{"value":"mock"},"storageAccountId":{"value":"/mock/storage"},"planSku":{"value":"WS1"},"retentionDays":{"value":7},"flowRunTimeoutDays":{"value":90},"maxWorkerLimit":{"value":1}}'
  }
  function Test-Path { param($LiteralPath) $false }
  function az { $global:LASTEXITCODE = 0; 'https://mock.invalid/callback' }
  function Invoke-RestMethod { param($Method,$Uri,$ContentType,$Body,$TimeoutSec,$Headers) throw 'Synthetic HTTP failure' }
  $saved = New-Object 'System.Collections.Generic.List[object]'
  function Export-Csv { param($Path,[switch]$Append,[switch]$NoTypeInformation) process { $saved.Add($_) } }
  $failed = $false
  try { & $runner -ResourceGroup mock -Scenario BatchHybrid -Events 3 -BatchSize 100 -WarningAction SilentlyContinue | Out-Null } catch { $failed = $true }
  Assert-True ($failed -and $saved.Count -eq 1 -and $saved[0].Failures -eq 1 -and $saved[0].VerifiedEvents -eq 0) 'HTTP failures must persist failed evidence and terminate.'
  $invalidRejected = $false
  try { & $runner -ResourceGroup mock -Scenario BatchHybrid -Events 0 | Out-Null } catch { $invalidRejected = $true }
  Assert-True $invalidRejected 'Zero-event load tests must be rejected.'
}
$checks += 2
foreach ($guidedCase in @(
  @{ Scenario = 'PerEventStateful'; Mode = 'success' },
  @{ Scenario = 'PerEventStateless'; Mode = 'success' },
  @{ Scenario = 'PerEventHybrid'; Mode = 'success' },
  @{ Scenario = 'PerEventHybrid'; Mode = 'http-request' },
  @{ Scenario = 'PerEventStateful'; Mode = 'transformation' },
  @{ Scenario = 'PerEventStateless'; Mode = 'processed-count' },
  @{ Scenario = 'PerEventHybrid'; Mode = 'event-count' },
  @{ Scenario = 'PerEventStateful'; Mode = 'output-validation' }
)) {
  & {
    $json = New-Object 'System.Collections.Generic.List[string]'
    $rows = New-Object 'System.Collections.Generic.List[object]'
    function Get-Content {
      param($Path, [switch]$Raw)
      '{"logicAppName":{"value":"mock-app"},"subscriptionId":{"value":"mock-subscription"},"resourceGroup":{"value":"mock"},"planSku":{"value":"WS1"},"retentionDays":{"value":7},"flowRunTimeoutDays":{"value":90},"maxWorkerLimit":{"value":1}}'
    }
    function Test-Path { param($LiteralPath) $false }
    function New-Item { param($ItemType,$Path,[switch]$Force) }
    function Set-Content { param($LiteralPath,$Encoding) process { $json.Add([string]$_) } }
    function Export-Csv { param($Path,[switch]$Append,[switch]$NoTypeInformation) process { $rows.Add($_) } }
    function az { $global:LASTEXITCODE = 0; 'https://mock.invalid/callback?sig=private' }
    function Invoke-RestMethod {
      param($Method,$Uri,$ContentType,$Body,$TimeoutSec,$Headers)
      if ($guidedCase.Mode -eq 'http-request') { throw 'Private raw response must not be exported.' }
      $request = $Body | ConvertFrom-Json
      $route = 'sentinel-default'
      if ($request.severity -eq 'HIGH') { $route = 'sentinel-priority' }
      $event = @{ seq = $request.seq; testId = $request.testId; source = $request.source; entity = $request.entity; severity = $request.severity.ToUpperInvariant(); routedTo = $route }
      $response = @{ processed = 1; events = @($event) }
      switch ($guidedCase.Mode) {
        transformation { $event.routedTo = 'incorrect' }
        'processed-count' { $response.processed = 0 }
        'event-count' { $response.events = @() }
        'output-validation' { $response.processed = 'invalid-integer' }
      }
      $response
    }
    $failed = $false
    $eventCount = 1
    if ($guidedCase.Mode -eq 'success') { $eventCount = 4 }
    try { & $runner -ResourceGroup mock -Scenario $guidedCase.Scenario -Events $eventCount -TestId local -Guided -WarningAction SilentlyContinue 6>$null | Out-Null } catch { $failed = $true }
    Assert-True ($json.Count -eq 1 -and $rows.Count -eq 1) 'Guided run must save JSON and existing CSV even on request failure.'
    $report = $json[0] | ConvertFrom-Json
    Assert-True ($report.requests -is [array] -and $report.requests.Count -eq $eventCount -and $report.calls -eq $eventCount) 'Guided report request array/count contract failed.'
    Assert-True ($json[0] -notmatch 'https:|sig=|mock-app|mock-subscription|Private raw|incorrect') 'Guided export leaked raw or unverified data.'
    if ($guidedCase.Mode -eq 'success') {
      Assert-True (-not $failed -and $report.status -eq 'Passed' -and $report.verifiedEvents -eq 4 -and $report.failures -eq 0) 'Guided success counts failed.'
      Assert-True (($report.requests.inputSeverity -join ',') -ceq 'info,low,medium,HIGH') 'Guided input sequence changed.'
      Assert-True ($report.requests[3].output.severity -ceq 'HIGH' -and $report.requests[3].output.routedTo -ceq 'sentinel-priority') 'Guided export must use verified output.'
    } else {
      Assert-True ($failed -and $report.status -eq 'Failed' -and $report.verifiedEvents -eq 0 -and $report.failures -eq 1) 'Guided failure must persist an unsuccessful verdict and throw.'
      Assert-True ($report.requests[0].failureCode -eq $guidedCase.Mode -and -not $report.requests[0].verified -and $null -eq $report.requests[0].output) 'Guided failure classification or output redaction failed.'
    }
  }
  $checks++
}
foreach ($preflight in 'unsupported','test-id','collision') {
  & {
    function Get-Content { param($Path,[switch]$Raw) '{"logicAppName":{"value":"mock-app"},"subscriptionId":{"value":"mock-subscription"},"resourceGroup":{"value":"mock"},"planSku":{"value":"WS1"},"retentionDays":{"value":7},"flowRunTimeoutDays":{"value":90},"maxWorkerLimit":{"value":1}}' }
    function Test-Path { param($LiteralPath) $true }
    function az { throw 'Unexpected Azure call during invalid guided preflight.' }
    $scenario = 'PerEventHybrid'
    $testId = 'local'
    $message = 'already exists'
    if ($preflight -eq 'unsupported') { $scenario = 'BatchHybrid'; $message = 'three PerEvent' }
    if ($preflight -eq 'test-id') { $testId = 'private note / url'; $message = 'synthetic TestId' }
    $rejected = $false
    try { & $runner -ResourceGroup mock -Scenario $scenario -TestId $testId -Guided | Out-Null } catch { $rejected = $_.Exception.Message -like "*$message*" }
    Assert-True $rejected "Guided $preflight must fail before Azure calls."
  }
  $checks++
}
& {
  $tokens = $null
  $parseErrors = $null
  $deploy = [Management.Automation.Language.Parser]::ParseFile((Join-Path $PSScriptRoot 'deploy.ps1'), [ref]$tokens, [ref]$parseErrors).GetScriptBlock()
  function az { throw 'Deployment consent check reached Azure unexpectedly.' }
  $rejected = $false
  try { & $deploy -ResourceGroup mock -SubscriptionId '00000000-0000-0000-0000-000000000001' } catch { $rejected = $_.Exception.Message -like '*ApproveCosts*' }
  Assert-True $rejected 'Deployment must require explicit billable-resource consent before Azure calls.'
}
$checks++
& {
  Add-Type -AssemblyName System.Net.Http
  $request = New-Object System.Net.Http.HttpRequestMessage([System.Net.Http.HttpMethod]::Post, 'https://mock.invalid/messages')
  try {
    [void]$request.Headers.TryAddWithoutValidation('Authorization', 'SharedAccessSignature synthetic')
    $request.Content = New-Object System.Net.Http.StringContent('{"seq":3}', [Text.Encoding]::UTF8, 'application/json')
    Assert-True ($request.Headers.Contains('Authorization') -and $request.Content.Headers.ContentType.MediaType -eq 'application/json') 'Sender HTTP construction failed.'
  } finally { $request.Dispose() }
}
$checks++
& {
  $tokens = $null
  $parseErrors = $null
  $teardown = [Management.Automation.Language.Parser]::ParseFile((Join-Path $PSScriptRoot 'teardown.ps1'), [ref]$tokens, [ref]$parseErrors).GetScriptBlock()
  function az {
    $global:LASTEXITCODE = 0
    if ($args -contains 'delete') { throw 'Deletion was unexpectedly attempted.' }
    'unrelated-resource-group'
  }
  $rejected = $false
  try { & $teardown -ResourceGroup mock -SubscriptionId '00000000-0000-0000-0000-000000000001' -Confirm:$false } catch { $rejected = $_.Exception.Message -like '*not tagged*' }
  Assert-True $rejected 'Teardown must reject unrelated resource groups.'
}
$checks++
& {
  $tokens = $null
  $parseErrors = $null
  $exportPack = [Management.Automation.Language.Parser]::ParseFile((Join-Path $PSScriptRoot 'export-evidence-pack.ps1'), [ref]$tokens, [ref]$parseErrors).GetScriptBlock()
  $written = New-Object 'System.Collections.Generic.List[string]'
  function Test-Path { param($LiteralPath,$PathType) $true }
  function Import-Csv {
    param($LiteralPath)
    if ($LiteralPath -like '*measurements*') {
      [pscustomobject]@{ TestId='test-1'; StartUtc='2026-11-12T10:00:00Z'; EndUtc='2026-11-12T10:10:00Z'; VerifiedEvents=100; PlanSku='WS1'; RetentionDays=7; FlowRunTimeoutDays=90; MaxWorkerLimit=1; CurrentWorkerCount=1; RawTransactions=120; AdjustedTransactions=100; TransactionsPerVerifiedEvent=1; AvgCpuPct=12; AvgMemoryPct=30; StorageAccountId='must-not-export' }
    } else {
      [pscustomobject]@{ TestId='test-1'; Scenario='BatchSelect'; Events=100; VerifiedEvents=100; Calls=1; Failures=0; PlanSku='WS1'; RetentionDays=7; FlowRunTimeoutDays=90; MaxWorkerLimit=1; BatchSize=100 }
    }
  }
  function New-Item { param($ItemType,$Path,[switch]$Force) }
  function Set-Content { param($LiteralPath,$Encoding) process { $written.Add([string]$_) } }
  & $exportPack -RunCsv mock-runs -MeasurementCsv mock-measurements -OutputPath mock-output
  $markdown = $written -join "`n"
  foreach ($expected in 'WS1', 'Retention days', 'Run-timeout days', 'Transactions / verified event', 'test-1', 'Platform data to request', 'monetary cost estimate') {
    Assert-True ($markdown.Contains($expected)) "Evidence pack is missing $expected."
  }
  Assert-True (-not $markdown.Contains('must-not-export')) 'Evidence pack must not export unapproved deployment identifiers.'
}
$checks++
$infraText = Get-Content (Join-Path (Split-Path -Parent $PSScriptRoot) 'infra\main.bicep') -Raw
Assert-True ($infraText.Contains("'Workflows.RuntimeConfiguration.RetentionInDays', value: string(retentionDays)") -and $infraText -match '\$\{flowRunTimeoutDays\}\.00:00:00' -and $infraText.Contains('output maxWorkerLimit int = maxWorkers')) 'Retention, workflow timeout and worker limit must be separately recorded.'
Assert-True ($infraText.Contains("name: 'producer-out'") -and $infraText.Contains('output producerEventHubName string') -and $infraText.Contains('disableLocalAuth: true') -and -not $infraText.Contains('listKeys().primaryConnectionString')) 'Event Hubs must be Entra-only and the producer hub recorded in outputs.'
Assert-True ($infraText -match 'scope: ehProducer\s+properties: \{ roleDefinitionId: ehDataSenderRoleId, principalId: la\.identity' -and $infraText -match 'scope: eh\s+properties: \{ roleDefinitionId: ehDataReceiverRoleId, principalId: la\.identity') 'Logic App identity must have per-hub least-privilege Event Hubs roles.'
$checks++
$checks++
$costDirectory = Join-Path $env:TEMP ('logicapps-cost-test-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path (Join-Path $costDirectory 'evidence') -Force | Out-Null
try {
  $measurementsPath = Join-Path $costDirectory 'measurements.csv'
  $ratesPath = Join-Path $costDirectory 'rates.csv'
  $servicesPath = Join-Path $costDirectory 'evidence\measurement-1-services.csv'
  $costOutputPath = Join-Path $costDirectory 'estimate.csv'
  [IO.File]::WriteAllText($measurementsPath, "EvidenceId,TestId,VerifiedEvents,AdjustedTransactions,BaselineStartUtc,BaselineEndUtc`r`nmeasurement-1,test-1,100,120,2026-01-01T00:00:00Z,2026-01-01T01:00:00Z")
  [IO.File]::WriteAllText($ratesPath, "Service,PriceEURPer10000Transactions,Source`r`nblobServices,1,pricing export`r`ntableServices,1,pricing export`r`nqueueServices,1,pricing export`r`nfileServices,1,pricing export")
  [IO.File]::WriteAllText($servicesPath, "Service,AdjustedTransactions`r`nblobServices,20`r`ntableServices,30`r`nqueueServices,20`r`nfileServices,50")
  $estimateScript = Join-Path $PSScriptRoot 'estimate-cost.ps1'
  $estimate = & $estimateScript -MeasurementId measurement-1 -MonthlyEvents 1000 -RatesCsv $ratesPath -MeasurementsCsv $measurementsPath -EvidenceDirectory (Join-Path $costDirectory 'evidence') -OutputPath $costOutputPath
  $estimateTotal = @($estimate | Where-Object Service -eq 'TOTAL')
  Assert-True ($estimateTotal.Count -eq 1 -and $estimateTotal[0].EstimatedEURPerMonth -eq 0.12) 'Cost estimate must scale adjusted transactions per verified event by monthly volume and supplied EUR rates.'
  Assert-True (@(Import-Csv -LiteralPath $costOutputPath).Count -eq 5) 'Cost estimate must save four service rows plus total.'
  $checks++
  $retailRates = @(Import-Csv -LiteralPath $ratesPath | ForEach-Object {
    $_ | Add-Member -NotePropertyName RateBasis -NotePropertyValue MaximumApplicableOperationRate -PassThru
  })
  $retailRates | Export-Csv -LiteralPath $ratesPath -NoTypeInformation
  $estimate = & $estimateScript -MeasurementId measurement-1 -MonthlyEvents 1000 -RatesCsv $ratesPath -MeasurementsCsv $measurementsPath -EvidenceDirectory (Join-Path $costDirectory 'evidence') -OutputPath $costOutputPath -WarningAction SilentlyContinue
  Assert-True (@($estimate | Where-Object { $_.EstimateBasis -ne 'MaximumApplicableOperationRate' }).Count -eq 0) 'Retail maximum-rate semantics must survive into every estimate row.'
  $checks++
  $negativeRejected = $false
  [IO.File]::WriteAllText($servicesPath, "Service,AdjustedTransactions`r`nblobServices,20`r`ntableServices,-1`r`nqueueServices,20`r`nfileServices,50")
  try { & $estimateScript -MeasurementId measurement-1 -MonthlyEvents 1000 -RatesCsv $ratesPath -MeasurementsCsv $measurementsPath -EvidenceDirectory (Join-Path $costDirectory 'evidence') -OutputPath $costOutputPath | Out-Null } catch { $negativeRejected = $_.Exception.Message -like '*negative*' }
  Assert-True $negativeRejected 'Cost estimator must refuse negative per-service signal instead of clipping it into a savings claim.'
  $checks++
} finally {
  Remove-Item -LiteralPath $costDirectory -Recurse -Force
}
& {
  $tokens = $null; $parseErrors = $null
  $fetchRates = [Management.Automation.Language.Parser]::ParseFile((Join-Path $PSScriptRoot 'get-storage-rates.ps1'), [ref]$tokens, [ref]$parseErrors).GetScriptBlock()
  $pages = New-Object 'System.Collections.Generic.List[string]'
  $saved = @{}
  function Export-Csv {
    param($LiteralPath,[switch]$NoTypeInformation)
    begin { $saved[$LiteralPath] = New-Object 'System.Collections.Generic.List[object]' }
    process { $saved[$LiteralPath].Add($_) }
  }
  function Invoke-RestMethod {
    param($Uri,$Method,$TimeoutSec)
    $pages.Add($Uri)
    $data = @(
      foreach ($product in 'General Block Blob v2','Tables','Queues v2','Files v2') {
        $sku = 'Standard LRS'
        if ($product -eq 'General Block Blob v2') { $sku = 'Hot LRS' }
        foreach ($price in 0.1,0.5) {
          @{ productName=$product; skuName=$sku; armRegionName='swedencentral'; currencyCode='EUR'; type='Consumption'; isPrimaryMeterRegion=$false; unitOfMeasure='10K'; meterName='Write Operations'; meterId="$product-$price"; retailPrice=$price; tierMinimumUnits=0; effectiveStartDate='2021-01-01T00:00:00Z' }
        }
      }
    )
    if ($pages.Count -eq 1) { return @{ Items=$data[0..3]; NextPageLink='https://prices.azure.com/api/retail/prices?skip=1' } }
    @{ Items=$data[4..7]; NextPageLink=$null }
  }
  $result = @(& $fetchRates -Region swedencentral -OutputPath rates -MetersPath meters -WarningAction SilentlyContinue)
  Assert-True ($pages.Count -eq 2 -and $result.Count -eq 4 -and $saved['meters'].Count -eq 8) 'Retail fetcher must follow pagination and save all applicable meter prices.'
  Assert-True (@($result | Where-Object { [double]$_.PriceEURPer10000Transactions -ne 0.5 -or $_.RateBasis -ne 'MaximumApplicableOperationRate' }).Count -eq 0) 'Retail fetcher must use the maximum price without discarding regional non-primary meters.'
  function Invoke-RestMethod { param($Uri,$Method,$TimeoutSec) @{ Items=@(); NextPageLink=$null } }
  $rejected = $false
  try { & $fetchRates -Region swedencentral -OutputPath missing -MetersPath missingMeters | Out-Null } catch { $rejected = $_.Exception.Message -like '*No current 10K transaction meters*' }
  Assert-True $rejected 'Missing retail meters must fail rather than save zero/default rates.'
}
$checks += 3
& {
  $tokens = $null; $parseErrors = $null
  $seedScript = [Management.Automation.Language.Parser]::ParseFile((Join-Path $PSScriptRoot 'seed-query-data.ps1'), [ref]$tokens, [ref]$parseErrors).GetScriptBlock()
  function Test-Path { param($LiteralPath,$PathType) $true }
  function Get-Content { param($LiteralPath,[switch]$Raw) '{"resourceGroup":"mock","subscriptionId":"mock","dataCollectionEndpoint":"https://mock.invalid","dataCollectionRuleImmutableId":"dcr-mock","streamName":"Custom-LabSecurityEvents_CL"}' }
  function az { $global:LASTEXITCODE=0; 'mock-token' }
  $bodies = New-Object 'System.Collections.Generic.List[string]'
  function Invoke-RestMethod { param($Method,$Uri,$TimeoutSec,$Headers,$Body) $bodies.Add($Body) }
  $result = & $seedScript -ResourceGroup mock -Rows 3 -ChunkSize 2 -TestId seeded-local
  Assert-True ($result.Rows -eq 3 -and $bodies.Count -eq 2 -and $bodies[1].StartsWith('[')) 'Single-row final ingestion chunks must remain JSON arrays.'
  Assert-True ((@($bodies[1] | ConvertFrom-Json)[0]).Seq -eq 2) 'Seeder must preserve the final sequence number.'
}
$checks += 2
$schemaPath = Join-Path $env:TEMP ('logicapps-csv-schema-' + [guid]::NewGuid().ToString('N') + '.csv')
try {
  [IO.File]::WriteAllText($schemaPath, 'OldColumn,OtherColumn')
  $schemaRejected = $false
  try { [pscustomobject]@{ TestId = 'new-schema'; PlanSku = 'WS1' } | Export-LabCsvAppend -Path $schemaPath } catch { $schemaRejected = $_.Exception.Message -like '*Archive the old CSV*' }
  Assert-True $schemaRejected 'Mixed CSV schemas must be rejected before appending.'
  [IO.File]::Delete($schemaPath)
  [pscustomobject]@{ TestId = 'first'; PlanSku = 'WS1' } | Export-LabCsvAppend -Path $schemaPath
  [pscustomobject]@{ TestId = 'second'; PlanSku = 'WS2' } | Export-LabCsvAppend -Path $schemaPath
  Assert-True (@(Import-Csv -LiteralPath $schemaPath).Count -eq 2) 'Same-schema CSV appends must succeed with quoted Export-Csv headers.'
} finally {
  if ([IO.File]::Exists($schemaPath)) { [IO.File]::Delete($schemaPath) }
}
$checks++
foreach ($actionName in 'Normalize','Enrich') {
  $baseline = $definitions['wf-perevent-stateful'].definition.actions.$actionName | ConvertTo-Json -Depth 20 -Compress
  $child = $definitions['wf-perevent-stateless'].definition.actions.Try.actions.$actionName | ConvertTo-Json -Depth 20 -Compress
  Assert-True ($baseline -ceq $child) "Per-event processing must be identical across stateful and stateless paths: $actionName"
}
$checks++
& {
  $tokens = $null
  $parseErrors = $null
  $deploy = [Management.Automation.Language.Parser]::ParseFile((Join-Path $PSScriptRoot 'deploy.ps1'), [ref]$tokens, [ref]$parseErrors).GetScriptBlock()
  $captured = New-Object 'System.Collections.Generic.List[object]'
  function az {
    $global:LASTEXITCODE = 0
    $captured.Add($args)
    if ($args -contains 'exists') { 'true' }
    elseif ($args -contains 'show') { 'logicapps-design-lab' }
    elseif ($args -contains 'deployment' -and $args -contains 'create') { '{"logicAppName":{"value":"mock-app"}}' }
  }
  function Set-Content { param($Path,$Encoding) process {} }
  function Compress-Archive { param($Path,$DestinationPath) throw 'LOCAL_STOP_BEFORE_UPLOAD' }
  function Remove-Item { param($Path,$ErrorAction) }
  try { & $deploy -ResourceGroup mock -SubscriptionId '00000000-0000-0000-0000-000000000001' -Location northeurope -ApproveCosts -Confirm:$false } catch {
    if ($_.Exception.Message -ne 'LOCAL_STOP_BEFORE_UPLOAD') { throw }
  }
  $deployment = @($captured | Where-Object { $_ -contains 'deployment' -and $_ -contains 'create' })
  Assert-True ($deployment.Count -eq 1 -and $deployment[0] -contains 'location=northeurope' -and $deployment[0] -contains 'flowRunTimeoutDays=90') 'Selected region and independent workflow timeout must explicitly reach Bicep.'
}
$checks++
Write-Host "PASS: $checks local checks. No Azure operations or workflow execution performed."