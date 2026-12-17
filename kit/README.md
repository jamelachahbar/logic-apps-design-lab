# Logic Apps Standard lab kit

Complete sources for the [interactive manual](../manual/README.md). Run commands
from this `kit` folder in PowerShell. Use only synthetic data and an approved,
dedicated lab resource group.

Original code and documentation are MIT-licensed. The downloaded kit includes
the full license text in `LICENSE`. Third-party assets, including Microsoft
product icons and trademarks, remain subject to their owners' terms.

> [!WARNING]
> **Educational kit, not a production-ready solution.** This independently
> maintained lab is not an official Microsoft product, endorsement, or support
> commitment. It is provided **"as is," without warranties or guarantees**.
> Examples and observed results are not validated recommendations for your
> organization or promises of performance or savings. Independently review and
> test security, compliance, reliability, and current pricing before production
> use. You are responsible for deployment approval, Azure charges, and cleanup.

## When to run scripts

Keep the interactive manual open and follow **Continue**, then **Next exercise**.
This kit guide is a reference, not a second checklist to run from top to bottom.

| Situation | What to run | What not to repeat |
|---|---|---|
| Browser simulation | Nothing in PowerShell | No download, setup, deployment or Azure tests required |
| First live setup | `.\start-lab.ps1` from `kit\scripts` | Launcher already performs offline checks, runtime readiness and the first four-event stateful test |
| Stateful baseline | Reuse Prepare's successful guided report; inspect matching Azure history | Do not send four more events unless you need a fresh test |
| Later live exercises | Initialize the manual's terminal context once per new terminal; run only the current instruction from `kit` | Do not redeploy or rerun the launcher between comparisons |
| Controlled measurement | Matching idle baseline first, then isolated workload and measurement windows | Do not mix smoke tests, deployment or configuration changes into those windows |
| Real query, pricing, retention or sizing | Only the explicitly selected optional extension | These are not prerequisites for the core path |
| Cleanup | Owner-approved preview, then deletion only if authorized | Shared participants do not delete the lab |

Use the browser for guidance and report import, PowerShell for execution, and Azure
portal for the named inspection steps. A failed runtime or test blocks live comparisons;
keep its TestId / UTC window and investigate before retrying. Website navigation never
runs these scripts or stops Azure charges.

## Prerequisites and offline validation

- Windows PowerShell 5.1 or later.
- Azure CLI with Bicep available for live deployment; sign in using `az login`.
- Approved subscription access and permissions to create the resources in
  [main.bicep](./infra/main.bicep).
- Node.js 22+ only if building the manual or regenerating diagrams.

Run offline checks before any Azure operation:

```powershell
.\scripts\test-local.ps1
```

These checks use mocks and do not deploy resources or execute workflows in Azure.
The [diagrams](./diagrams) cover the nine HTTP and receiver workflow definitions;
the four core producer workflows and three opt-in real-query workflows are described
below and in the manual. Regenerate SVGs and
the editable atlas with `node .\diagrams\build-diagrams.mjs`.

## Easiest live start

Extract the complete kit, open PowerShell in `kit\scripts`, and run:

```powershell
.\start-lab.ps1
```

The guided launcher runs offline checks first, lets you select an enabled
subscription, then asks whether you are using an existing lab or creating a new
one. Existing-lab setup asks for the owner's private `lab-outputs.json` if it is
not already present. New deployment requires typing `DEPLOY` after the cost
warning and target are shown. It then runs four synthetic stateful events in the
selected lab (existing lab also requires typing `RUN` after showing its target)
and saves a guided report under `evidence`. Before the test, it waits up to five
minutes for the stateful workflow to report healthy.

The launcher does not store credentials or subscription tokens. Deployment
outputs are private and must not be shared. Import the generated guided report
into the Stateful baseline stage in the manual. Imported reports are checked for
consistency, not authenticated independently with Azure. A workflow failure is
not retried automatically; use its TestId and UTC window to investigate first.
The launcher is Windows PowerShell compatible and requires Azure CLI for live
tests. It does not tear down resources.

## Alternative: configure and deploy manually

Skip this section if you used the guided launcher successfully. It is not the next
setup step and is not required for an owner-provided existing lab.

The script requires explicit cost approval. Replace the subscription placeholder,
choose an allowed region, and review the infrastructure before running:

```powershell
$subscriptionId = '<your-subscription-id>'
$resourceGroup = 'rg-logicapps-design-lab'
$location = 'westeurope'
az account show --subscription $subscriptionId --query "{name:name,id:id}" -o table
if ($LASTEXITCODE -ne 0) { throw 'Sign in to the intended subscription.' }
.\scripts\deploy.ps1 -ResourceGroup $resourceGroup -SubscriptionId $subscriptionId -Location $location -PlanSku WS1 -ApproveCosts
```

`-RetentionDays` configures stateful history retention (7-365 days).
`-FlowRunTimeoutDays` is an independent setting (1-90 days); hold it constant in
retention experiments. `-PlanSku` selects WS1/WS2/WS3. `-MaxWorkers` sets the
maximum autoscale limit, not a fixed worker count.

Deployment creates a billable WS plan, Logic Apps Standard app, storage account,
Log Analytics workspace, Application Insights, and Event Hubs resources. Existing
resource groups must have `lab=logicapps-design-lab`; otherwise deployment refuses
to modify them. The default resource prefix is `lalab`. Deployment and teardown
use the same ownership tag and do not adopt groups tagged for another lab.

Event Hubs is Entra-only (`disableLocalAuth: true`, no SAS policies). The Logic App's
system-assigned identity gets Azure Event Hubs Data Receiver on `sec-telemetry` and
Data Sender on `producer-out`; the deploying user (or `-OperatorPrincipalId`) gets
Data Sender on `sec-telemetry` so `send-eventhub.ps1` can use an Entra token. Role
assignments can take a few minutes to propagate; early 401s after deployment are
expected. Runtime storage (`AzureWebJobsStorage`) still uses a shared-key connection
string, and public endpoints are enabled. Organizational policies may block this
design: obtain authorization or an approved alternative, never bypass policy.

Deployment writes local `lab-outputs.json`. Keep it private. Event Hubs consumers
start disabled. Deployment success is not runtime verification.

## Run and compare / reference examples

Use the manual's ordered exercise commands. The examples below are alternatives
for reference, not additional tests to run after every exercise.

```powershell
.\scripts\verify-live.ps1 -ResourceGroup $resourceGroup -Events 5
.\scripts\run-tests.ps1 -ResourceGroup $resourceGroup -SubscriptionId $subscriptionId -Scenario PerEventHybrid -Events 4 -BatchSize 3
```

Use the manual for all ten HTTP scenarios, Event Hubs receiver selection and
sending, explicit failure/replay checks, and controlled measurement commands.
The sender's batch size does not guarantee receiver grouping. Independent consumer
groups can read retained backlog.

For a narrated first run, use `-Guided` with `PerEventStateful`,
`PerEventStateless` or `PerEventHybrid`:

```powershell
.\scripts\run-tests.ps1 -ResourceGroup $resourceGroup -SubscriptionId $subscriptionId -Scenario PerEventHybrid -Events 4 -Guided
```

The runner explains each synthetic request and checks identity, normalized severity
and routing before counting success. It saves `evidence\guided-<TestId>.json` for
local import into the matching manual stage. Failed requests save an unsuccessful
report before the script throws. A preflight/setup failure may stop before a
report exists. Existing reports cannot be overwritten; prefer generated TestIds.

Reports contain synthetic IDs, counts, UTC window, safe failure categories and
verified returned severity/routing only, not callback URLs, raw bodies or resource
identifiers. The browser validates consistency, not authenticity. Reports are not
internal action traces; parent/child run counts and action timings are not
collected. Inspect Azure separately using TestId and UTC window. Keep these local
artifacts private. `-Guided` is not supported for batch/Event Hubs exercises.
Omit it for controlled measurements: narration and report writing add overhead.

All event sources are `synthetic-lab`; `routedTo` is only a label. Stateful parents
wait for separate stateless child runs, disable invocation retries, and return
explicit HTTP 502 on child failure. Replaying pure mapping does not prove
exactly-once external side effects or crash recovery.

Compare equal verified event counts and record response differences. ForEach
returns diagnostics while Select returns transformed events. Do not equate
workflow actions or run counts with storage transactions or a bill. Measurement
requires a separate matching idle baseline of at least one hour, aligned completed
UTC windows, and a verified-event denominator. Keep negative adjusted results as noise.

The manual's advanced measurement stage describes isolated retention-expiry and
plan-SKU comparisons. These need separate, repeated live windows; retention needs
waiting beyond expiry. Use a separate kit copy per isolated lab resource group:
deploy overwrites that copy's private `lab-outputs.json`. Never hand-edit or
publish deployment outputs. The lab does not force worker count, so a worker-cap
test is inconclusive unless actual scale observations prove counts differed.

After both CSV files contain results, assemble a local evidence summary:

```powershell
.\scripts\export-evidence-pack.ps1
```

The summary is written to `evidence\summary-pack.md`. It includes recorded
configuration, runner/measurement results, interpretation limits, and platform
data requests. It makes no Azure calls and does not calculate monetary savings.
Review and sanitize before sharing.

The diagrams/manual retain anonymized historical observations, including an
observed 20 Split On runs versus two received batches of ten. They are not a fresh
test of your deployment, guaranteed batching behavior, or a cost-saving claim.
This distribution contains no historical evidence files.

## Producer module: scheduled query → Event Hubs

This module mirrors the most common production shape behind high storage
transaction counts: a **stateful** workflow that runs a log query on a schedule,
loops **For each row**, and calls the built-in Event Hubs **Send event** action.
In a stateful workflow every loop iteration and action is persisted, so storage
Table/Queue/Blob operations scale with rows, not with runs.

| Scenario | Workflow | Shape | Send actions per run |
|---|---|---|---|
| `ProducerForeach` | `wf-producer-foreach-stateful` | Stateful: query rows → For each → Send event | rows |
| `ProducerBatch` | `wf-producer-batch-stateful` | Stateful: query rows → Select → `chunk()` → For each chunk → Send Multiple Events | ceil(rows / chunk) |
| `ProducerHybrid` | `wf-producer-hybrid` + `wf-producer-send-stateless` | Stateful parent: query rows → For each chunk → call stateless child; child: For each row → Send event | rows (in memory); ceil(rows / chunk) persisted child calls |

### Hybrid: stateful orchestrator + stateless sender

`ProducerHybrid` follows the stateful-parent / stateless-child pattern recommended
for high-volume workflows. It keeps the per-row Send event of the reference
workflow and changes only where per-row work runs:

| Concern | Reference (all stateful) | Hybrid |
|---|---|---|
| Query result | Persisted in parent | Persisted in parent (unchanged) |
| Per-row loop + Send event | Persisted every iteration | In memory inside the stateless child |
| Run history | Per-row action history | Chunk-level calls and outcomes: `firstSeq`, `lastSeq`, rows, status and diagnostics |
| Failure handling | Resubmit run or inspect row | Parent continues; returns 502 with `failedChunks` seq ranges |
| Recovery | Resubmit resends every row | Re-request only failed ranges (`startSeq` + `rows`) |

Design rules applied in the workflows:

- The parent chunks rows with `chunk()` (`chunkSize`, default 100) and calls the
  child once per chunk with bounded concurrency (5) and retries disabled, so a
  failed chunk is visible instead of silently re-sent.
- Each child run should stay small: stateless workflows are best under 5 minutes
  and 64 KB total content. The runner warns when `-ChunkSize` is above 250 rows.
- A failed child can leave a partial chunk in Event Hubs, and re-requesting a
  range can duplicate events. Consumers need duplicate handling (for example on
  `testId` + `seq` in this lab). Whole-parent resubmission can resend successful
  chunks too. Invocation retries are disabled; connector actions can still retry.

On failure, the child returns `testId`, `childRunId`, and the send loop's status
and error code, without raw connector messages, inputs or outputs. These are
**loop-level diagnostics**, not a list of exactly which rows reached Event Hubs.
The parent keeps `invocationCode`, `childRunId`, `childStatus` and `childCode`
alongside the failed seq range in `failedChunks`. Use the TestId and child run ID
to correlate available telemetry; a run ID does not imply durable child history.
Child fields can be null when invocation fails before a child response arrives.
That is an unknown delivery outcome, not proof that no events were sent.

### Choose the boundary, not just fewer actions

| Candidate | Use when | Recovery trade-off |
|---|---|---|
| Stateful per-row | Durable per-row progress and action inspection are required | More persisted work; whole-run resubmission can still duplicate sends |
| Stateful batch | Destination supports batch sends and equivalent behavior is preserved | Fewer send actions; partial batch outcomes and replay still need duplicate handling |
| Stateful parent + stateless sender | Per-row work is required, but short in-memory processing and chunk-level recovery are acceptable | Child has no durable per-row progress; interrupted or failed chunks may be partially delivered |

Batching and hybrid solve different problems. Evaluate batching first when it
preserves the required behavior. Hybrid still makes one Send event call per row,
so it does not remove that connector's outbound-connection pressure. Keep the
same row count, row width, delivery checks and matching idle baseline when
comparing. Require measured storage transactions per verified row and acceptable
replay behavior before recommending a variant; fewer actions alone prove neither
lower cost nor faster execution. IncomingMessages is aggregate corroboration,
not per-event identity or exactly-once proof.

**Stateless suitability:** target runs under five minutes and around 64 KB total
content. These are performance/suitability guidelines, not universal rejection
thresholds. Size inputs, outputs and intermediates together; concurrent children
share plan memory. The response must also fit the caller's timeout. Interrupted
stateless runs are not automatically restored, even with a stateful parent.
Keep durable callback waits and asynchronous HTTP polling in stateful workflows:
stateless HTTP actions do not automatically poll a `202 + Location` response.
Queue/Event Hubs message arrival is a different meaning of asynchronous; the
handler can still do short synchronous stateless work.

**Optional troubleshooting, outside measured windows:** in the stateless
workflow's Settings, temporarily enable Debug state, reproduce with synthetic
input, and inspect the available action details. Turn it off afterwards and
verify it is off before measuring. Debugging affects performance, does not turn
the child stateful, and cannot reconstruct an earlier interrupted run.

Not tested here: whether the parent's per-chunk persistence plus the child
call overhead is lower than the reference for your row width and chunk size.
Measure it.

This is an **isolated approximation**, not the production workflow. Lab
substitutions, kept constant across variants:

- An HTTP Request trigger replaces Recurrence so runs are controllable. The trigger
  is expected to add per-run rather than per-row work; this lab does not measure it.
- `Query_rows` generates synthetic log-query-like rows with `range()` + Select
  instead of calling Azure Monitor Logs **Run query and list results** (a managed
  connector call through an API connection). Query latency, paging/row limits,
  connector throttling and large-output storage are not reproduced. Production rows
  are usually wider.

Use the module to compare per-row loop and send designs. To confirm the real
trigger and query overhead, apply the selected variant to an actual
Recurrence → Run query workflow in an approved environment and compare per-API
storage counts per verified row against a matching idle baseline.
- Events go to a separate `producer-out` event hub that no workflow consumes, via a
  managed-identity connection (`eventHubProducer`) whose identity holds only Data
  Sender on that hub. Receiver workflows stay disabled.

```powershell
.\scripts\run-tests.ps1 -ResourceGroup $resourceGroup -SubscriptionId $subscriptionId -Scenario ProducerForeach -Events 150 -BatchSize 50 -PauseSec 420
.\scripts\run-tests.ps1 -ResourceGroup $resourceGroup -SubscriptionId $subscriptionId -Scenario ProducerBatch -Events 150 -BatchSize 50 -ChunkSize 25 -PauseSec 420
.\scripts\run-tests.ps1 -ResourceGroup $resourceGroup -SubscriptionId $subscriptionId -Scenario ProducerHybrid -Events 150 -BatchSize 50 -ChunkSize 25 -PauseSec 420
```

Use the same `-Events`, `-BatchSize` and `-PauseSec` for every variant so the
measurement windows are comparable; pauses are idle time inside the window and
are removed by the idle-baseline subtraction.

#### Observed limit: one outbound connection per send

Live runs on WS1 (one instance, no VNet integration, built-in Event Hubs
connection with managed identity) showed:

- Event Hubs `ConnectionsOpened` roughly equal to send requests: the built-in
  **Send event** action opened about one new connection per call, even with loop
  concurrency 1.
- Exactly 128 sends completed quickly after a restart, then send 129 waited 240
  seconds before the next 128 went through. That matches the App Service limit
  of 128 preallocated SNAT ports per instance per destination and the
  four-minute port release.
- The runtime also kept about 40 Event Hubs connections open while idle. They
  count against the same 128 ports, so after warm-up a run stalled after about
  87 new sends even following a seven-minute pause.
- `ProducerBatch` sent 500 rows in 5 actions in about 4 seconds; `ProducerForeach`
  with 500 rows per run exceeded the 230-second synchronous response limit.

Lab impact: keep per-event producer runs at 50 rows or fewer and pause 420
seconds between runs (the runner warns otherwise). This passed in testing
(150 rows, 3 runs, no failures); 100 rows per run with 240- or 420-second
pauses did not. If a run stalls, cancel it before the next test; stalled runs
keep holding ports and skew later results.

Design impact for high-volume per-row producers: per-event sends are bound by
outbound connection churn as well as storage transactions. Batched sends,
fewer sends per instance (scale-out), or VNet integration with NAT gateway or
private endpoints change this limit. Not tested here: whether a connection-string
(SAS) connection reuses connections differently, because this lab's namespace is
Entra-only. Confirm the behaviour on your own connection type before sizing.

For producer scenarios `-BatchSize` is rows returned per simulated query (one
run). `-ChunkSize` sets rows per Send Multiple Events action (`ProducerBatch`)
or rows per stateless child call (`ProducerHybrid`). Keep each batch chunk
under the 1 MB Event Hubs batch limit for your real row width. The runner
verifies `testId`, sent count, sequence range, send-action count and, for
hybrid, child-call count per run, and records `ChunkSize` and `SendActions` in
`runs.csv`. Workflow success is not
delivery proof: add `-IncludeProducerDelivery` to `measure.ps1` to record Event
Hubs `IncomingMessages` for `producer-out` in the same window.

```powershell
.\scripts\measure.ps1 -StartUtc <start> -EndUtc <end> -BaselineStartUtc <idleStart> -BaselineEndUtc <idleEnd> -VerifiedEvents 150 -IncludeProducerDelivery
```

Event Hubs stamps `IncomingMessages` up to about two minutes after the send, so
delivery is read until `-DeliverySettleMinutes` (default 5) after the window
end. Start the next test only after that margin, or the count will include it.

Compare per-API counts (QueryEntity, MergeEntity, InsertOrReplaceEntity,
PutMessage, GetMessages, DeleteMessage, EntityGroupTransaction, PutBlob,
GetBlob) per verified event across the three variants. Expected direction, to be
confirmed by measurement: batch and hybrid reduce Table/Queue operations per
event; hybrid also drops per-row run history.

Trade-offs to record with results:

- **Batch** keeps run history and resubmission. One failed chunk fails the run;
  resubmitting resends earlier chunks, so consumers must tolerate duplicates.
- **Hybrid** loses per-row history and in-flight recovery in the child. Parent
  retries are disabled; a failed child may have sent some events already.
- The built-in connector guidance lists about 1,000 events per minute per Event
  Hubs connection. High volumes need multiple connections or workflows; check
  current documentation before sizing.

## Optional real Log Analytics query exercise

This opt-in module adds a real Log Analytics query without customer data:
it creates a synthetic custom table and ingestion rule and deploys a stateful
`HTTP query (managed identity) → For each → Send event` workflow.
It uses the lab's separate `producer-out` Event Hub. No Sentinel workspace or
customer telemetry is queried.

**Live validation found a managed-connector limitation:** Azure Monitor Logs
`Run query and list results V2` with managed identity returned
`Failed to retrieve token for resource=https://api.loganalytics.io`.
The managed connector's HTTP-controlled and scheduled examples are included
but both deploy **disabled**. Do not enable them until a separately approved,
supported authentication method is configured. See the [reported Standard
connector limitation](https://github.com/Azure/LogicAppsUX/issues/3134).
`ProducerQueryHttp` is an explicit alternative, not a silent fallback and not
proof of the managed connector's performance or persistence overhead.

The module creates additional Azure Monitor resources and synthetic log
ingestion, which can incur charges. It also needs permission to assign
`Log Analytics Reader` to the Logic App identity and `Monitoring Metrics
Publisher` to the operator on the data collection rule. Review the template and
costs before running; the command requires `-ApproveCosts` and refuses a
resource group without the lab ownership tag.

```powershell
.\scripts\deploy-real-query.ps1 -ResourceGroup $resourceGroup -SubscriptionId $subscriptionId -ApproveCosts
$seed = .\scripts\seed-query-data.ps1 -ResourceGroup $resourceGroup -Rows 50
# Wait a few minutes for Azure Monitor Logs ingestion before querying.
.\scripts\run-tests.ps1 -ResourceGroup $resourceGroup -SubscriptionId $subscriptionId -Scenario ProducerQueryHttp -Events $seed.Rows -BatchSize 50 -TestId $seed.TestId
```

The seeder generates only synthetic rows, uses the operator's Azure Monitor
token, limits each submission to 100,000 rows, and returns a safe TestId and
sequence range. The runner requires that exact TestId so the workflow queries
only that seed's rows. Keep `Events` at or below the number seeded; do not
replay the same range unless duplicate Event Hubs messages are acceptable.
The HTTP variant refuses partial query results or mismatched row counts with
HTTP 409 before sending anything. Wait for ingestion, verify the seed count, and
retry only after checking no send occurred. A send failure can still leave
partial Event Hubs delivery. This tests a real query and per-row persistence,
not managed-connector overhead or production query performance: query results
are bounded and synthetic, and the schedule, source workspace, scale, and live
failure recovery differ. The disabled scheduled example's rolling five-minute
window can repeat or miss late-ingested rows; it is not reliable checkpointing.

The optional deployment writes `real-query-outputs.json`; keep it private.
Use `-ApproveCosts -WhatIf` to preview intent without Azure changes. To remove the optional resources, remove the
specific resources listed by the deployment outputs in the Azure portal after
review and approval; do not remove the whole lab resource group unless the
standard teardown checks and approval apply.

### Estimate transaction charges with local rates

The estimator makes no Azure calls. It scales measured, baseline-adjusted
Storage transactions per verified event by the operator's monthly volume and
regional EUR prices. Fetch public rates for the actual deployed region:

```powershell
.\scripts\get-storage-rates.ps1 -Region swedencentral
.\scripts\estimate-cost.ps1 -MeasurementId 'measurement-id' -MonthlyEvents 1000000 -RatesCsv .\cost-rates.csv
```

The fetcher uses the public [Azure Retail Prices API](https://learn.microsoft.com/rest/api/cost-management/retail-prices/azure-retail-prices)
in EUR, follows all pages, and records meter IDs, effective dates, retrieval UTC,
region, SKU and source URL in `cost-retail-meters.csv`. It supports the base lab's
Standard_LRS StorageV2 configuration: Hot block blobs, standard Tables/Queues v2,
and transaction-optimized Files v2. Change the region to your Storage account's
actual region; other redundancies, access tiers and Files billing models are not
supported by this fetcher.

Because each service has multiple operation prices, `cost-rates.csv` uses the
**highest applicable transaction rate per service**. The estimator labels this
`MaximumApplicableOperationRate`: a conservative rate bound for those selected
meters, not a weighted bill estimate or a guaranteed billing ceiling (billable
units can differ from metric operations). Use the individual meter snapshot and
your API mix for finer pricing. Alternatively, copy `cost-rates.template.csv`
and supply operator-weighted prices with their sources. Public EUR prices are
indicative; negotiated rates and actual billing can differ.

The example monthly volume is illustrative; replace it with your own forecast.
The estimator requires one measurement with a matching idle baseline and complete
per-service evidence. Negative/noisy signals are rejected rather than clipped.
This is a **Storage transaction-only estimate**, not a bill forecast; it excludes
capacity, egress, plan compute, Log Analytics ingestion, Event Hubs, tax,
discounts, and other meters. Keep local rates and output private.

## Clean up

Preserve evidence privately, obtain approval from the resource owner, and review
the target before requesting permanent deletion:

```powershell
.\scripts\teardown.ps1 -ResourceGroup $resourceGroup -SubscriptionId $subscriptionId -WhatIf
.\scripts\teardown.ps1 -ResourceGroup $resourceGroup -SubscriptionId $subscriptionId
```

Teardown checks the ownership tag and prompts for confirmation. It requests
asynchronous deletion; verify completion separately in Azure. Do not change tags
on unrelated resources to bypass the ownership check.

## Keep local artifacts private

Do not commit `lab-outputs.json`, `runs.csv`, `measurements.csv`,
`eventhub-sends.csv`, `evidence`, signed callback URLs, keys, or connection strings.
Use approved storage for evidence and redact before sharing.

If a previous lab version wrote CSVs with older columns, archive those local files
before collecting new rows. The runner and measurement script reject mixed CSV
schemas instead of silently dropping the new configuration fields.
