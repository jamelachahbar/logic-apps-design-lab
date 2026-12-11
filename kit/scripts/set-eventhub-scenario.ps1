param(
  [Parameter(Mandatory=$true)][ValidateSet('Disabled','SplitOn','Batch')][string]$Scenario
)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\lab-common.ps1"
$root = Split-Path -Parent $PSScriptRoot
$outputs = Get-Content "$root\lab-outputs.json" -Raw | ConvertFrom-Json
if (-not $outputs.subscriptionId.value -or -not $outputs.resourceGroup.value) { throw 'Redeploy with current deploy.ps1 to record subscription and resource group.' }
$splitState = 'Disabled'
$batchState = 'Disabled'
if ($Scenario -eq 'SplitOn') { $splitState = 'Enabled' }
if ($Scenario -eq 'Batch') { $batchState = 'Enabled' }
Invoke-LabAz -Arguments @('logicapp','config','appsettings','set','--subscription',$outputs.subscriptionId.value,'-g',$outputs.resourceGroup.value,'-n',$outputs.logicAppName.value,'--settings',"Workflows.wf-eventhub-spliton.FlowState=$splitState","Workflows.wf-eventhub-batch.FlowState=$batchState",'--output','none') | Out-Null
Write-Host "Event Hubs scenario: $Scenario. App settings restart the runtime; warm up and let previous work drain before measuring."