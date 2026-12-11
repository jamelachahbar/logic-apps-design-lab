<#
Guided entry point for the Logic Apps design lab.
Open PowerShell in this folder, then run: .\start-lab.ps1
#>
[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$kitRoot = Split-Path -Parent $PSScriptRoot
$testScript = Join-Path $PSScriptRoot 'test-local.ps1'
$outputsPath = Join-Path $kitRoot 'lab-outputs.json'

function Read-RequiredValue([string]$Prompt) {
  do { $value = (Read-Host $Prompt).Trim() } while ([string]::IsNullOrWhiteSpace($value))
  return $value
}

function Invoke-AzChecked {
  param([string[]]$Arguments, [string]$FailureMessage)
  & az @Arguments
  if ($LASTEXITCODE -ne 0) { throw $FailureMessage }
}

function Select-AzureSubscription {
  $accountsJson = & az account list --all --output json
  if ($LASTEXITCODE -ne 0) {
    Write-Host 'Azure CLI needs a sign-in. Complete the browser sign-in, then return here.'
    Invoke-AzChecked -Arguments @('login') -FailureMessage 'Azure sign-in failed. Resolve the Azure CLI message, then rerun this script.'
    $accountsJson = & az account list --all --output json
    if ($LASTEXITCODE -ne 0) { throw 'Could not list subscriptions after sign-in.' }
  }
  $accounts = @($accountsJson | ConvertFrom-Json | Where-Object { $_.state -eq 'Enabled' })
  if (-not $accounts.Count) {
    Write-Host 'No enabled subscriptions found. Sign in now.'
    Invoke-AzChecked -Arguments @('login') -FailureMessage 'Azure sign-in failed. Resolve the Azure CLI message, then rerun this script.'
    $accountsJson = & az account list --all --output json
    if ($LASTEXITCODE -ne 0) { throw 'Could not list subscriptions after sign-in.' }
    $accounts = @($accountsJson | ConvertFrom-Json | Where-Object { $_.state -eq 'Enabled' })
  }
  if (-not $accounts.Count) { throw 'No enabled subscriptions are available to this signed-in account.' }

  Write-Host "`nAvailable subscriptions:"
  for ($index = 0; $index -lt $accounts.Count; $index++) {
    Write-Host ("  {0}. {1}  [{2}]" -f ($index + 1), $accounts[$index].name, $accounts[$index].id)
  }
  do {
    $selection = Read-Host 'Enter the number for your approved lab subscription'
    $number = 0
    $valid = [int]::TryParse($selection, [ref]$number) -and $number -ge 1 -and $number -le $accounts.Count
    if (-not $valid) { Write-Warning 'Enter one of the displayed numbers.' }
  } until ($valid)
  $account = $accounts[$number - 1]
  Invoke-AzChecked -Arguments @('account','set','--subscription',$account.id) -FailureMessage 'Could not select that subscription.'
  return $account
}

function Wait-ForLabWorkflow([string]$SubscriptionId, [string]$ResourceGroup, [string]$LogicAppName) {
  $uri = "https://management.azure.com/subscriptions/$SubscriptionId/resourceGroups/$ResourceGroup/providers/Microsoft.Web/sites/$LogicAppName/hostruntime/runtime/webhooks/workflow/api/management/workflows?api-version=2022-03-01"
  $lastState = 'not returned'
  for ($attempt = 1; $attempt -le 15; $attempt++) {
    $json = & az rest --subscription $SubscriptionId --method get --uri $uri --output json 2>$null
    if ($LASTEXITCODE -eq 0) {
      try {
        $inventory = $json | ConvertFrom-Json
        $items = if ($null -ne $inventory.value) { @($inventory.value) } else { @($inventory) }
        $workflow = $items | Where-Object { $_.name -eq 'wf-perevent-stateful' } | Select-Object -First 1
        $properties = if ($workflow -and $workflow.properties) { $workflow.properties } else { $workflow }
        if ($properties -and $properties.health.state -eq 'Healthy') {
          Write-Host 'The stateful workflow is healthy.'
          return
        }
        $lastState = if ($properties -and $properties.health.state) { [string]$properties.health.state } else { 'workflow not registered yet' }
      } catch {
        $lastState = 'runtime response not ready'
      }
    } else {
      $lastState = 'Azure runtime not responding yet'
    }
    Write-Host ("Waiting for Logic Apps runtime ({0}/15): {1}" -f $attempt, $lastState)
    if ($attempt -lt 15) { Start-Sleep -Seconds 20 }
  }
  throw "The Logic Apps runtime did not report wf-perevent-stateful as Healthy after five minutes (last state: $lastState). Check Azure portal workflow health and permissions before retrying."
}

try {
  if (-not (Test-Path -LiteralPath $testScript -PathType Leaf)) {
    throw 'Cannot find the complete lab kit. Run this script from the extracted kit\scripts folder.'
  }
  Write-Host "`nLogic Apps Standard guided lab"
  Write-Host "Kit folder: $kitRoot"
  Write-Host 'First, run offline checks. This makes no Azure changes.'
  & $testScript
  Write-Host 'Offline checks passed.'
  if (-not (Get-Command az -ErrorAction SilentlyContinue)) {
    throw 'Azure CLI is missing. Install it from https://learn.microsoft.com/cli/azure/install-azure-cli-windows, reopen PowerShell, and run this script again.'
  }

  $account = Select-AzureSubscription
  Write-Host ("Selected: {0} [{1}]" -f $account.name, $account.id)
  Write-Host "`nChoose lab access:"
  Write-Host '  1. Use an existing lab (no deployment)'
  Write-Host '  2. Create a new personal lab (billable Azure resources)'
  do {
    $choice = Read-Host 'Enter 1 or 2'
    if ($choice -notin @('1','2')) { Write-Warning 'Enter 1 or 2.' }
  } until ($choice -in @('1','2'))

  $isExistingLab = $choice -eq '1'
  if ($isExistingLab) {
    if (Test-Path -LiteralPath $outputsPath -PathType Leaf) {
      $outputs = Get-Content -LiteralPath $outputsPath -Raw | ConvertFrom-Json
      if ($outputs.subscriptionId.value -ne $account.id) {
        throw 'The existing lab-outputs.json belongs to another subscription. Use a separate kit copy or ask the owner for matching outputs.'
      }
      if (-not $outputs.resourceGroup.value -or -not $outputs.logicAppName.value) {
        throw 'lab-outputs.json is incomplete. Ask the lab owner for the complete deployment outputs.'
      }
    } else {
      $ownerFile = Read-RequiredValue 'Paste the full path to the lab-outputs.json provided by the lab owner'
      $ownerFile = $ownerFile.Trim('"')
      if (-not (Test-Path -LiteralPath $ownerFile -PathType Leaf)) { throw 'That file was not found. Check the path and ask the owner if needed.' }
      $outputs = Get-Content -LiteralPath $ownerFile -Raw | ConvertFrom-Json
      if ($outputs.subscriptionId.value -ne $account.id -or -not $outputs.resourceGroup.value -or -not $outputs.logicAppName.value) {
        throw 'The owner file does not match the selected subscription or lacks required outputs. Do not edit it to force a match.'
      }
      Copy-Item -LiteralPath $ownerFile -Destination $outputsPath
      Write-Host 'Private deployment outputs copied into this kit. Do not share or publish this file.'
    }
    $resourceGroup = [string]$outputs.resourceGroup.value
  } else {
    $resourceGroup = Read-RequiredValue 'Enter a new, dedicated resource group name'
    $location = Read-RequiredValue 'Enter an approved Azure region name (example: westeurope)'
    if ($resourceGroup.Length -gt 90 -or $resourceGroup -notmatch '^[A-Za-z0-9_().-]+$' -or $resourceGroup.EndsWith('.')) {
      throw 'Invalid resource group name. Use 1-90 letters, digits, _, -, ., or parentheses; do not end with a period.'
    }
    if ($location -notmatch '^[a-z0-9]+$') { throw 'Invalid Azure region name. Use the region slug, for example westeurope.' }
    Write-Host "`nDeployment creates billable Logic Apps Standard, Storage, Event Hubs and monitoring resources."
    Write-Host 'Charges continue while resources exist, even when idle. Use only a dedicated approved lab group.'
    Write-Host ("Target: {0} / {1} / {2}" -f $account.id, $resourceGroup, $location)
    Write-Host 'Review kit\README.md and kit\infra\main.bicep before proceeding.'
    $approval = Read-Host 'Type DEPLOY only if you have approval for these costs'
    if ($approval -cne 'DEPLOY') { throw 'Deployment not approved. No Azure resources were created.' }
    & (Join-Path $PSScriptRoot 'deploy.ps1') -SubscriptionId $account.id -ResourceGroup $resourceGroup -Location $location -PlanSku WS1 -ApproveCosts
    if (-not (Test-Path -LiteralPath $outputsPath -PathType Leaf)) { throw 'Deployment ended without lab-outputs.json. Ask the lab owner to inspect deployment output.' }
    $outputs = Get-Content -LiteralPath $outputsPath -Raw | ConvertFrom-Json
  }

  if ($outputs.resourceGroup.value -ne $resourceGroup -or $outputs.subscriptionId.value -ne $account.id) {
    throw 'Deployment outputs do not match the selected subscription and resource group.'
  }
  Write-Host "`nLab context verified:"
  Write-Host "  Subscription: $($account.name) [$($account.id)]"
  Write-Host "  Resource group: $resourceGroup"
  Write-Host "  Logic App: $($outputs.logicAppName.value)"
  if ($isExistingLab) {
    $runApproval = Read-Host 'Type RUN to send four synthetic events to this lab'
    if ($runApproval -cne 'RUN') { throw 'Test not run. No workflow requests were sent.' }
  }
  Wait-ForLabWorkflow -SubscriptionId $account.id -ResourceGroup $resourceGroup -LogicAppName $outputs.logicAppName.value
  Write-Host "`nRunning the first four-event stateful check. This sends synthetic events to your lab."
  & (Join-Path $PSScriptRoot 'run-tests.ps1') -ResourceGroup $resourceGroup -SubscriptionId $account.id -Scenario PerEventStateful -Events 4 -Guided
  Write-Host "`nDONE: Open the manual's Stateful baseline stage and import the guided report from kit\evidence."
  Write-Host 'The report is local evidence, not independently authenticated Azure proof.'
  Write-Host 'Keep the lab and outputs private. Use the manual cleanup stage when authorized.'
} catch {
  Write-Error $_
  exit 1
}
