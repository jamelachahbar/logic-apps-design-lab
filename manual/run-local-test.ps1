param(
  [Parameter(Mandatory=$true)][ValidateSet('offline','http','smoke')][string]$Mode,
  [ValidateSet('PerEventStateful','PerEventStateless','PerEventHybrid','BatchForeach','BatchSelect','BatchSelectStateless','BatchHybrid','ProducerForeach','ProducerBatch','ProducerHybrid')][string]$Scenario,
  [ValidateRange(1,7)][int]$Events = 4,
  [ValidateRange(1,4)][int]$BatchSize = 1,
  [Parameter(Mandatory=$true)][ValidatePattern('^ui-[a-f0-9]{32}$')][string]$TestId,
  [string]$ExpectedSubscriptionId,
  [string]$ExpectedResourceGroup,
  [string]$ExpectedLogicAppName
)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object Text.UTF8Encoding($false)
$kit = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\kit'))
. (Join-Path $kit 'scripts\lab-common.ps1')
function Write-RunnerEvent {
  param($EventData)
  [Console]::Out.WriteLine(($EventData | ConvertTo-Json -Depth 6 -Compress))
}
$phase = 'offline checks'
try {
  if ($Mode -eq 'offline') {
    Write-RunnerEvent @{ type = 'progress'; message = 'Running mocked kit checks. No Azure calls.' }
    $records = @(& (Join-Path $kit 'scripts\test-local.ps1') *>&1)
    if (-not ($records | Where-Object { [string]$_ -match '^PASS: \d+ local checks\.' })) {
      throw 'Offline checker did not produce its completion marker.'
    }
    Write-RunnerEvent @{ type = 'result'; message = 'Offline kit checks passed. No workflows executed in Azure.' }
    exit 0
  }
  $phase = 'deployment context and Azure sign-in'
  Write-RunnerEvent @{ type = 'progress'; message = 'Checking the confirmed deployment context and Azure CLI access.' }
  $outputs = Get-Content -LiteralPath (Join-Path $kit 'lab-outputs.json') -Raw | ConvertFrom-Json
  if (-not $ExpectedSubscriptionId -or -not $ExpectedResourceGroup -or -not $ExpectedLogicAppName -or
      $outputs.subscriptionId.value -ne $ExpectedSubscriptionId -or
      $outputs.resourceGroup.value -ne $ExpectedResourceGroup -or
      $outputs.logicAppName.value -ne $ExpectedLogicAppName) {
    throw 'The confirmed context no longer matches deployment outputs.'
  }
  $accountId = Invoke-LabAz -Arguments @('account','show','--subscription',$ExpectedSubscriptionId,'--query','id','-o','tsv') 2>$null
  if ($accountId -ne $ExpectedSubscriptionId) { throw 'Sign in to the confirmed subscription first.' }
  if ($Mode -eq 'smoke') {
    $phase = 'full smoke, failure propagation and replay'
    Write-RunnerEvent @{ type = 'progress'; message = 'Running the full live verifier, including producer sends, child failure and replay. It generates separate TestIds in the saved HTTP proof. This can take several minutes.' }
    $records = @(& (Join-Path $kit 'scripts\verify-live.ps1') -ResourceGroup $ExpectedResourceGroup -Events 3 *>&1)
    if (-not ($records | Where-Object { [string]$_ -like 'PASS: HTTP scenarios,*' })) {
      throw 'Live verifier did not produce its completion marker.'
    }
    Write-RunnerEvent @{ type = 'result'; message = 'Live verifier passed HTTP scenarios, explicit child failure and pure-transformation replay. Hub delivery and storage measurements remain separate.' }
  } else {
    $phase = 'HTTP requests and returned-event validation'
    Write-RunnerEvent @{ type = 'progress'; message = "Sending $Events synthetic events through $Scenario and validating returned results. No automatic retries." }
    $arguments = @{
      ResourceGroup = $ExpectedResourceGroup; SubscriptionId = $ExpectedSubscriptionId
      Scenario = $Scenario; Events = $Events; BatchSize = $BatchSize; TestId = $TestId; ChunkSize = 2
    }
    if ($Scenario -like 'PerEvent*') { $arguments.Guided = $true }
    # Keep raw script streams, which can contain local paths or Azure errors, out of the web response.
    $records = @(& (Join-Path $kit 'scripts\run-tests.ps1') @arguments *>&1)
    $rows = @($records | Where-Object { $_ -is [pscustomobject] -and $_.PSObject.Properties['VerifiedEvents'] })
    if ($rows.Count -ne 1 -or $rows[0].VerifiedEvents -ne $Events -or $rows[0].Failures -ne 0) {
      throw 'The runner did not verify every requested event.'
    }
    $row = $rows[0]
    Write-RunnerEvent @{
      type = 'result'; message = 'Returned-event checks passed. Inspect the remaining scenario evidence separately.'
      events = [int]$row.Events; calls = [int]$row.Calls
      verifiedEvents = [int]$row.VerifiedEvents; failures = [int]$row.Failures
      sendActions = $(if ($Scenario -like 'Producer*') { [int]$row.SendActions } else { $null })
    }
  }
} catch {
  Write-RunnerEvent @{
    type = 'error'
    message = "Failed during $phase. Check sign-in, confirmed target, workflow health and matching TestId in Azure. Inspect private kit evidence if generated. A timeout may still have processed work; do not resend blindly."
  }
  exit 1
}
