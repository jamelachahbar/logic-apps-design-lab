<#
 Deploys the lab. Requires Azure CLI (az) logged in: az login; az account set -s <subscriptionId>
 Usage: .\deploy.ps1 -ResourceGroup rg-logicapps-design-lab -SubscriptionId <subscriptionId> -Location westeurope -PlanSku WS1 -ApproveCosts
#>
[CmdletBinding(SupportsShouldProcess=$true)]
param(
  [Parameter(Mandatory=$true)][string]$ResourceGroup,
  [Parameter(Mandatory=$true)][guid]$SubscriptionId,
  [string]$Location = 'westeurope',
  [ValidateSet('WS1','WS2','WS3')][string]$PlanSku = 'WS1',
  [ValidateRange(7,365)][int]$RetentionDays = 90,
  [ValidateRange(1,90)][int]$FlowRunTimeoutDays = 90,
  [ValidateRange(1,5)][int]$MaxWorkers = 1,
  # Entra object ID granted Event Hubs Data Sender for send-eventhub.ps1. Defaults to the signed-in user.
  [string]$OperatorPrincipalId,
  [switch]$ApproveCosts
)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\lab-common.ps1"
$root = Split-Path -Parent $PSScriptRoot
if (-not $ApproveCosts) { throw 'Billable resources will be created. Review plan and pricing, then pass -ApproveCosts to consent.' }
if (-not $PSCmdlet.ShouldProcess("$SubscriptionId/$ResourceGroup ($Location, $PlanSku)", 'Deploy billable synthetic-data lab')) { return }
Invoke-LabAz -Arguments @('bicep','build','--file',"$root\infra\main.bicep",'--stdout') | Out-Null
$exists = Invoke-LabAz -Arguments @('group','exists','--subscription',"$SubscriptionId",'-n',$ResourceGroup,'-o','tsv')
if ($exists -eq 'true') {
  $purpose = Invoke-LabAz -Arguments @('group','show','--subscription',"$SubscriptionId",'-n',$ResourceGroup,'--query','tags.lab','-o','tsv')
  if ($purpose -ne 'logicapps-design-lab') { throw 'Existing resource group is not tagged as this lab; refusing to modify it.' }
} else {
  Invoke-LabAz -Arguments @('group','create','--subscription',"$SubscriptionId",'-n',$ResourceGroup,'-l',$Location,'--tags','lab=logicapps-design-lab','--output','none') | Out-Null
}
$deploymentName = 'lab-' + [DateTime]::UtcNow.ToString('yyyyMMddHHmmss')
if (-not $OperatorPrincipalId) {
  try { $OperatorPrincipalId = Invoke-LabAz -Arguments @('ad','signed-in-user','show','--query','id','-o','tsv') } catch { Write-Warning 'Signed-in user not resolved; pass -OperatorPrincipalId to run send-eventhub.ps1.' }
}
$out = Invoke-LabAz -Arguments @('deployment','group','create','--subscription',"$SubscriptionId",'-g',$ResourceGroup,'-n',$deploymentName,'-f',"$root\infra\main.bicep",'-p',"location=$Location","planSku=$PlanSku","retentionDays=$RetentionDays","flowRunTimeoutDays=$FlowRunTimeoutDays","maxWorkers=$MaxWorkers","operatorPrincipalId=$OperatorPrincipalId",'--query','properties.outputs','-o','json') | ConvertFrom-Json
if (-not $out.logicAppName.value) { throw 'Infrastructure deployment returned no Logic App name.' }
$out | ConvertTo-Json -Depth 10 | Set-Content "$root\lab-outputs.json" -Encoding UTF8
$logicApp = $out.logicAppName.value
$zip = Join-Path $env:TEMP ("logicapps-workflows-" + [guid]::NewGuid().ToString('N') + '.zip')
Compress-Archive -Path "$root\workflows\*" -DestinationPath $zip
try {
  Publish-LabWorkflows -SubscriptionId "$SubscriptionId" -LogicAppName $logicApp -ZipPath $zip | Out-Null
} finally {
  Remove-Item $zip -ErrorAction SilentlyContinue
}
Write-Host "Infrastructure and workflow ZIP deployment completed: $logicApp. Event Hubs uses Entra ID role assignments, which can take several minutes to apply. Run verify-live.ps1 after the host is ready; deployment is not runtime proof."
