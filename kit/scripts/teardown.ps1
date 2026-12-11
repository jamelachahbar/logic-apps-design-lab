[CmdletBinding(SupportsShouldProcess=$true,ConfirmImpact='High')]
param(
	[Parameter(Mandatory=$true)][string]$ResourceGroup,
	[Parameter(Mandatory=$true)][guid]$SubscriptionId
)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\lab-common.ps1"
$purpose = Invoke-LabAz -Arguments @('group','show','--subscription',"$SubscriptionId",'-n',$ResourceGroup,'--query','tags.lab','-o','tsv')
if ($purpose -ne 'logicapps-design-lab') { throw 'Refusing to delete a resource group not tagged as this lab.' }
if ($PSCmdlet.ShouldProcess("$SubscriptionId/$ResourceGroup", 'Permanently delete all lab resources and evidence stored in Azure')) {
	Invoke-LabAz -Arguments @('group','delete','--subscription',"$SubscriptionId",'-n',$ResourceGroup,'--yes','--no-wait') | Out-Null
	Write-Host "Deletion requested for $ResourceGroup. Completion has not been verified."
}
