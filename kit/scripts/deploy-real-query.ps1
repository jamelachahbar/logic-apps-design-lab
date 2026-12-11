<#
  Adds the optional synthetic Log Analytics query exercise to an existing lab.
  It creates billable Azure Monitor resources and requires explicit approval.
#>
[CmdletBinding(SupportsShouldProcess=$true)]
param(
  [Parameter(Mandatory=$true)][string]$ResourceGroup,
  [Parameter(Mandatory=$true)][guid]$SubscriptionId,
  [string]$OperatorPrincipalId,
  [ValidateSet('User','ServicePrincipal','Group')][string]$OperatorPrincipalType = 'User',
  [switch]$ApproveCosts
)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\lab-common.ps1"
$root = Split-Path -Parent $PSScriptRoot
$outputsPath = Join-Path $root 'lab-outputs.json'
if (-not (Test-Path -LiteralPath $outputsPath -PathType Leaf)) { throw 'Deploy the base lab first; lab-outputs.json is missing.' }
$base = Get-Content -LiteralPath $outputsPath -Raw | ConvertFrom-Json
if ($base.subscriptionId.value -ne "$SubscriptionId" -or $base.resourceGroup.value -ne $ResourceGroup) { throw 'Resource group or subscription does not match the base lab outputs.' }
if (-not $ApproveCosts) { throw 'The DCR endpoint and synthetic Log Analytics ingestion can incur charges. Review costs, then pass -ApproveCosts.' }
if (-not $PSCmdlet.ShouldProcess("$SubscriptionId/$ResourceGroup", 'Add optional real-query lab resources and workflows')) { return }
$purpose = Invoke-LabAz -Arguments @('group','show','--subscription',"$SubscriptionId",'-n',$ResourceGroup,'--query','tags.lab','-o','tsv')
if ($purpose -ne 'logicapps-design-lab') { throw 'Resource group is not tagged as this lab; refusing to modify it.' }
$workspaces = Invoke-LabAz -Arguments @('monitor','log-analytics','workspace','list','--subscription',"$SubscriptionId",'--resource-group',$ResourceGroup,'-o','json') | ConvertFrom-Json
$workspace = @($workspaces | Where-Object { $_.customerId -eq $base.logAnalyticsWorkspaceId.value })
if ($workspace.Count -ne 1) { throw 'Could not resolve exactly one lab workspace from the base deployment outputs.' }
if (-not $OperatorPrincipalId) { $OperatorPrincipalId = Invoke-LabAz -Arguments @('ad','signed-in-user','show','--query','id','-o','tsv') }
if (-not $OperatorPrincipalId) { throw 'Pass -OperatorPrincipalId when the signed-in user cannot be resolved.' }
$infraFile = Join-Path $root 'infra\real-query.bicep'
Invoke-LabAz -Arguments @('bicep','build','--file',$infraFile,'--stdout') | Out-Null
$deploymentName = 'real-query-' + [DateTime]::UtcNow.ToString('yyyyMMddHHmmss')
$deployment = Invoke-LabAz -Arguments @(
  'deployment','group','create','--subscription',"$SubscriptionId",'-g',$ResourceGroup,'-n',$deploymentName,
  '-f',$infraFile,'-p',"workspaceName=$($workspace[0].name)","logicAppName=$($base.logicAppName.value)",
  "operatorPrincipalId=$OperatorPrincipalId","operatorPrincipalType=$OperatorPrincipalType","location=$($workspace[0].location)",'--query','properties.outputs','-o','json'
) | ConvertFrom-Json
if (-not $deployment.dataCollectionRuleImmutableId.value -or -not $deployment.dataCollectionEndpoint.value -or -not $deployment.azureMonitorLogsConnectionId.value) {
  throw 'Real-query deployment did not return DCR, DCE, and connector identifiers.'
}
$runtimeUrl = $null
for ($attempt = 0; $attempt -lt 12 -and -not $runtimeUrl; $attempt++) {
  $runtimeUrl = Invoke-LabAz -Arguments @('resource','show','--subscription',"$SubscriptionId",'--ids',$deployment.azureMonitorLogsConnectionId.value,'--query','properties.connectionRuntimeUrl','-o','tsv')
  if (-not $runtimeUrl) { Start-Sleep -Seconds 10 }
}
if (-not $runtimeUrl -or -not $runtimeUrl.StartsWith('https://')) { throw 'Azure Monitor Logs API connection has no HTTPS runtime URL yet. Verify the connection in Azure before retrying deployment.' }
$settings = @(
  "RealQuerySubscriptionId=$SubscriptionId",
  "RealQueryResourceGroup=$ResourceGroup",
  "RealQueryWorkspaceName=$($workspace[0].name)",
  "RealQueryWorkspaceId=$($deployment.workspaceId.value)",
  "AzureMonitorLogsApiId=$($deployment.azureMonitorLogsApiId.value)",
  "AzureMonitorLogsConnectionId=$($deployment.azureMonitorLogsConnectionId.value)",
  "AzureMonitorLogsRuntimeUrl=$runtimeUrl",
  'Workflows.wf-producer-query-scheduled.FlowState=Disabled',
  'Workflows.wf-producer-query-foreach.FlowState=Disabled'
)
Invoke-LabAz -Arguments (@('webapp','config','appsettings','set','--subscription',"$SubscriptionId",'--resource-group',$ResourceGroup,'--name',$base.logicAppName.value,'--settings') + $settings + @('--output','none')) | Out-Null

$stage = Join-Path $env:TEMP ('logicapps-real-query-' + [guid]::NewGuid().ToString('N'))
$zip = Join-Path $env:TEMP ('logicapps-real-query-' + [guid]::NewGuid().ToString('N') + '.zip')
try {
  New-Item -ItemType Directory -Path $stage | Out-Null
  Copy-Item -Path (Join-Path $root 'workflows\*') -Destination $stage -Recurse -Force
  $optionalWorkflows = Join-Path $root 'optional\real-query\workflows'
  Get-ChildItem -LiteralPath $optionalWorkflows -Directory | ForEach-Object {
    Copy-Item -LiteralPath $_.FullName -Destination $stage -Recurse -Force
  }
  $connectionFile = Join-Path $stage 'connections.json'
  $connections = Get-Content -LiteralPath $connectionFile -Raw | ConvertFrom-Json
  $optionalConnections = Get-Content -LiteralPath (Join-Path $root 'optional\real-query\connections.json') -Raw | ConvertFrom-Json
  $connections | Add-Member -NotePropertyName managedApiConnections -NotePropertyValue $optionalConnections.managedApiConnections -Force
  [IO.File]::WriteAllText($connectionFile, ($connections | ConvertTo-Json -Depth 20), (New-Object Text.UTF8Encoding $false))
  Compress-Archive -Path (Join-Path $stage '*') -DestinationPath $zip
  Publish-LabWorkflows -SubscriptionId "$SubscriptionId" -LogicAppName $base.logicAppName.value -ZipPath $zip | Out-Null
} finally {
  if (Test-Path -LiteralPath $zip) { Remove-Item -LiteralPath $zip -Force }
  if (Test-Path -LiteralPath $stage) { Remove-Item -LiteralPath $stage -Recurse -Force }
}
$localOutputs = [ordered]@{
  subscriptionId = "$SubscriptionId"
  resourceGroup = $ResourceGroup
  logicAppName = $base.logicAppName.value
  workspaceName = $workspace[0].name
  workspaceId = $deployment.workspaceId.value
  dataCollectionEndpoint = $deployment.dataCollectionEndpoint.value
  dataCollectionRuleImmutableId = $deployment.dataCollectionRuleImmutableId.value
  streamName = $deployment.streamName.value
  tableName = $deployment.tableName.value
  producerEventHubName = $deployment.producerEventHubName.value
  scheduledWorkflowState = 'Disabled'
  managedConnectorWorkflowState = 'Disabled'
  queryMode = 'HTTP managed identity; managed connector examples disabled'
}
$localOutputs | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath (Join-Path $root 'real-query-outputs.json') -Encoding UTF8
Write-Host 'Optional real-query workflows deployed. Run seed-query-data.ps1 and wait for Log Analytics ingestion before running ProducerQueryHttp.'
Write-Warning 'Azure Monitor Logs managed connector MSI fails in this Standard lab. Connector examples remain disabled; ProducerQueryHttp explicitly uses HTTP + MSI instead and does not measure managed-connector overhead.'
Write-Host 'Both managed-connector examples remain disabled. They require a separately configured, supported authentication method before testing; the rolling scheduled window can repeat or miss late data.'
$localOutputs
