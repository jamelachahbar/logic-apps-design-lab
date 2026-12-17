export const defaults = {
  kitPath: '',
  subscriptionId: '00000000-0000-0000-0000-000000000000',
  resourceGroup: 'rg-logicapps-design-lab',
  location: 'westeurope',
};

export function escapeHtml(value) {
  return String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

export function quotePowerShell(value) {
  return `'${value.replaceAll("'", "''")}'`;
}

export function validateSettings(settings) {
  if (!Object.entries(settings).every(([key, value]) => typeof value === 'string' && (value.trim() || key === 'kitPath' && value === '') && !/[\r\n\x00]/.test(value))) return 'Complete every field with a single-line value; the folder may be left blank to ask in PowerShell.';
  if (settings.kitPath && !/^(?:[a-zA-Z]:\\|\\\\[^\\]+\\[^\\]+)/.test(settings.kitPath)) return 'Use an absolute Windows repository or kit folder, or leave it blank to ask in PowerShell.';
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(settings.subscriptionId)) return 'Subscription ID must be a GUID.';
  if (!/^[a-zA-Z0-9_().-]{1,90}$/.test(settings.resourceGroup) || settings.resourceGroup.endsWith('.')) return 'Use a valid Azure resource group name (1-90 letters, digits, _, -, ., or parentheses; no trailing period).';
  if (!/^[a-z0-9]+$/.test(settings.location)) return 'Use an Azure region name such as westeurope.';
  return '';
}

export function workingDirectory(settings) {
  return `$kitPath = ${settings.kitPath ? quotePowerShell(settings.kitPath) : "Read-Host 'Paste the full path to YOUR downloaded repository or kit folder'"}
$kitPath = $kitPath.Trim().Trim('"')
if ([string]::IsNullOrWhiteSpace($kitPath)) {
  throw 'No folder provided. Copy your repository or kit folder address from File Explorer and try again.'
}
if (-not (Test-Path -LiteralPath (Join-Path $kitPath 'scripts\\test-local.ps1') -PathType Leaf)) {
  $kitPath = Join-Path $kitPath 'kit'
  if (-not (Test-Path -LiteralPath (Join-Path $kitPath 'scripts\\test-local.ps1') -PathType Leaf)) {
    throw 'Cannot find scripts\\test-local.ps1 in that folder or its kit subfolder. Choose your downloaded repository or complete kit, not the website folder.'
  }
}
Set-Location -LiteralPath $kitPath
Write-Host "Working folder: $kitPath"`;
}

export function setup(settings) {
  return `$ErrorActionPreference = 'Stop'
${workingDirectory(settings)}
$subscriptionId = ${quotePowerShell(settings.subscriptionId)}
$resourceGroup = ${quotePowerShell(settings.resourceGroup)}
$location = ${quotePowerShell(settings.location)}
if ($subscriptionId -eq '00000000-0000-0000-0000-000000000000') {
  throw 'Enter your real Subscription ID in Your lab environment, click Apply environment, then copy this block again.'
}
az account show --subscription $subscriptionId --query "{name:name,id:id}" -o table
if ($LASTEXITCODE -ne 0) { throw 'Sign in to the intended subscription before continuing.' }`;
}

const run = (scenario, events = 4, batch = 3) => `.\\scripts\\run-tests.ps1 -ResourceGroup $resourceGroup -SubscriptionId $subscriptionId -Scenario ${scenario} -Events ${events} -BatchSize ${batch}`;
const source = name => ({ name, href: `reference/${name}` });
export const kitArchive = 'logic-apps-lab-kit.zip';
const step = (title, text, code) => ({ title, text, code });
const event = '{"seq":3,"testId":"demo","source":"synthetic-lab","severity":"high","entity":"host-3"}';
const transformed = '{"seq":3,"testId":"demo","source":"synthetic-lab","severity":"HIGH","entity":"host-3","routedTo":"sentinel-priority"}';

export const stages = [
  {
    id: 'prepare', group: 'Get ready', title: 'Set up your first live run', short: 'Prepare',
    intro: 'The website explains the lab. PowerShell runs the tests on your computer. Azure hosts the actual workflows. Choose how you want to start below.',
    duration: '15-30 min + deployment', decision: 'Setup', diagram: 'per-event',
    diagramCaption: 'Preview: the same transformation, three persistence boundaries. Blue is stateful; green is stateless; gray is input.',
    steps: [
      step('Run guided setup and first test', 'Download and extract the complete kit, or ask the lab owner for its complete contents. In File Explorer, open kit\\scripts, click the address bar, type powershell, and press Enter. Choose existing or new lab below, then run the guided launcher. It checks prerequisites, selects your subscription, validates deployment context, and runs four synthetic events. New lab deployment requires explicit cost approval.', '.\\start-lab.ps1'),
    ],
    expected: 'Offline preflight: PASS: [check count] local checks.\nAzure context: selected subscription, resource group and Logic App.\nFirst test: VerifiedEvents=4, Failures=0.\nGuided report: kit\\evidence\\guided-<TestId>.json.',
    checks: ['The guided launcher reports local checks passed', 'It selected the expected subscription and lab resource group', 'The first four-event test passed, or I recorded its failure details'],
    question: 'Does a successful deployment prove the workflows processed events?',
    options: ['Yes, deployment is sufficient', 'No, verify completed outputs separately'], answer: 1,
    explanation: 'Deployment registers resources and definitions. Runtime verification must check completed work and transformed event identities.',
    proven: 'Offline checks validate contracts and mocked behavior.',
    notProven: 'Current Azure health, permissions, throughput, or cost savings.',
    warning: 'Creating a new Azure lab costs money, including while idle. Use only an approved, dedicated lab environment. If your organization blocks deployment, stop and ask for an approved alternative; do not bypass policy. Browser simulations create no Azure resources.',
    sources: [source('scripts/start-lab.ps1'), source('infra/main.bicep'), source('scripts/deploy.ps1'), source('scripts/test-local.ps1')],
  },
  {
    id: 'event', group: 'Part 1 / Persistence', title: 'Follow one synthetic event', short: 'The event',
    intro: 'Take one fake security alert. Watch its severity change from high to HIGH and a routing label appear. The rest of the message stays the same. No Azure access needed for this preview.',
    duration: '5 min', decision: 'Business contract',
    steps: [
      step('Predict the result', 'Read this input. Which fields should change? Which fields must survive unchanged?', event),
      step('Inspect the expected event', 'Severity becomes uppercase. HIGH routes to sentinel-priority; everything else routes to sentinel-default. Missing severity defaults to INFO.', transformed),
      step('Find the validator', 'Open lab-common.ps1 below. Locate New-LabEvent and Assert-LabResponse. The runner checks sequence, test ID, source, entity, severity, and route, not merely HTTP status.'),
    ],
    expected: 'processed: 1\nevents: [the transformed event]\nThe stateless child also includes success, error, and testId.\nThe baseline envelope does not have to match the child envelope.',
    checks: ['I can predict the route for HIGH and INFO', 'I understand that routedTo is a returned field, not delivery'],
    question: 'What does sentinel-priority mean in this lab?',
    options: ['The event was delivered to Sentinel', 'A routing label in the transformed output'], answer: 1,
    explanation: 'No Sentinel connector or actual Sentinel ingestion is part of this lab.',
    proven: 'The expected pure transformation is precisely defined.',
    notProven: 'Any external delivery or production integration.',
    sources: [source('scripts/lab-common.ps1')],
  },
  {
    id: 'stateful', group: 'Part 1 / Persistence', title: 'Establish the durable baseline', short: 'Stateful baseline',
    intro: 'Start with one HTTP event per stateful run. Processing and durable action history live in the same workflow.',
    duration: '10 min', decision: 'Durable processing', diagram: 'per-event',
    diagramCaption: 'Focus on the first row: Normalize and Enrich belong to the stateful workflow.',
    steps: [
      step('Inspect the definition', 'Open wf-perevent-stateful below. Find kind: Stateful and actions Normalize, Enrich, Response. Two Compose actions perform the transformation.'),
      step('Run four events', 'Run from your configured kit terminal. Guided mode narrates requests and saves a sanitized guided JSON report. Open Import results to inspect it. Each execution gets a fresh test ID. This is not a latency benchmark.', `${run('PerEventStateful')} -Guided`),
      step('Inspect run history', 'In Azure portal, open your Logic App Standard resource > Workflows > wf-perevent-stateful > Run history. Use the UTC window and TestId in the runner output or runs.csv. Inspect Normalize, Enrich, and Response. Never share signed callback URLs.'),
    ],
    expected: 'Events         : 4\nVerifiedEvents : 4\nCalls          : 4\nFailures       : 0',
    checks: ['All four events were verified with zero failures', 'I found Normalize and Enrich in durable run history'],
    question: 'Do two Compose actions mean exactly two storage transactions?',
    options: ['Yes, one transaction per action', 'No, actual runtime storage operations must be measured'], answer: 1,
    explanation: 'Checkpointing is a mechanism, not a one-action-to-one-transaction billing formula.',
    proven: 'The stateful implementation returns the verified event transformation.',
    notProven: 'An isolated transaction count, production latency, or monetary cost per event.',
    sources: [source('workflows/wf-perevent-stateful/workflow.json'), source('scripts/run-tests.ps1')],
  },
  {
    id: 'stateless', group: 'Part 1 / Persistence', title: 'Move the transformation into memory', short: 'Stateless comparison',
    intro: 'Keep Normalize and Enrich. Change the persistence boundary, while making success and failure explicit.',
    duration: '10 min', decision: 'In-memory processing', diagram: 'per-event',
    diagramCaption: 'Focus on the second row: the transformation runs in a stateless workflow.',
    steps: [
      step('Inspect Try / Catch / Finally', 'This workflow runs directly in the stateless comparison and also serves as the hybrid child. Reading the JSON and using the simulation require no Azure setup.'),
      step('Run four synthetic events in Azure', 'The script generates fresh events with the same input pattern as the stateful baseline, under a new TestId. Compare the returned event fields, not the entire HTTP response body. The error-handling scopes add work, so this is a functional check, not a benchmark of workflow type alone.', `${run('PerEventStateless')} -Guided`),
      step('Explain the history boundary', 'With stateless debugging off, there is no durable internal action history by default. An empty durable history is not evidence of failure. Use the verified response and telemetry. Keep debugging settings identical during measurements.'),
    ],
    expected: 'VerifiedEvents : 4\nCalls          : 4\nFailures       : 0\nChild success response: success=true, processed=1, events=[...], error=null',
    checks: ['The stateless outputs pass exact verification', 'I can explain why durable child action history is absent'],
    question: 'What must you consider when sizing a stateless batch?',
    options: ['Only HTTP request bytes', 'Inputs, outputs, intermediates, execution time, and downstream limits'], answer: 1,
    explanation: 'Total in-memory content matters. The video guidance around 64 KB is a design target, not a hard request-size guarantee.',
    proven: 'The same core transformation can run without durable internal checkpoints.',
    notProven: 'That stateless is always faster, cheaper, or suitable for long waits.',
    warning: 'Use stateless for short, memory-bounded work: aim below five minutes and around 64 KB total content, not just request bytes. These are suitability guidelines, not universal rejection thresholds. Inputs, outputs, intermediates and concurrent child runs share plan memory. Finish before the caller times out; interrupted child runs are not automatically restored.',
    sources: [source('workflows/wf-perevent-stateless/workflow.json')],
  },
  {
    id: 'hybrid', group: 'Part 1 / Persistence', title: 'Keep orchestration durable', short: 'Hybrid + failures',
    intro: 'A stateful parent waits for a stateless child. The parent records the outcome; child checkpoints do not become durable.',
    duration: '15 min', decision: 'Parent / child boundary', diagram: 'per-event',
    diagramCaption: 'Focus on the third row. Parent and child are separate workflow runs.',
    steps: [
      step('Inspect the invocation', 'Open wf-perevent-hybrid. Invoke_transform uses an in-app Workflow action targeting wf-perevent-stateless, not a public HTTP callback. Invocation retries are disabled in this lab.'),
      step('Run the hybrid', 'Open Import results for the guided report, then inspect Invoke_transform inputs and outputs in parent run history. Failure_response should be skipped on success. Imported HTTP evidence does not observe child run counts.', `${run('PerEventHybrid')} -Guided`),
      step('Verify failure and replay', 'This broader smoke check runs all ten HTTP scenarios, injects invalid input into the batch hybrid, requires parent HTTP 502, and repeats a pure transformation. Keep it outside cost-measurement windows.', '.\\scripts\\verify-live.ps1 -ResourceGroup $resourceGroup -Events 5'),
    ],
    expected: 'Ten HTTP scenarios: VerifiedEvents=5, Failures=0\nInjected child failure: HTTP 502\nPure transformation replay: two verified attempts\nPASS: HTTP scenarios, explicit child failure, and replay-safe transformation.',
    checks: ['I inspected the child result in parent run history', 'The live verifier passed failure propagation and replay checks'],
    question: 'Does a durable parent give every child action a durable checkpoint?',
    options: ['Yes, durability is inherited', 'No, the child remains stateless'], answer: 1,
    explanation: 'The parent persists orchestration and the returned outcome, not durable checkpoints for every internal child action.',
    proven: 'Explicit failure propagation and deterministic transformation replay can be verified.',
    notProven: 'Crash recovery, portal resubmission, exactly-once side effects, or lower cost for this tiny transformation.',
    warning: 'The parent waits for a completed child response. Stateless HTTP actions do not automatically poll a 202 + Location response; keep durable callback waits and asynchronous polling in stateful workflows. Receiving a queue or Event Hubs message is a different meaning of asynchronous: a short stateless handler can process it synchronously.',
    sources: [source('workflows/wf-perevent-hybrid/workflow.json'), source('scripts/verify-live.ps1')],
  },
  {
    id: 'batch', group: 'Part 2 / Batching', title: 'Separate batch size from mapping style', short: 'ForEach vs Select',
    intro: 'A batch changes how many events enter a run. Select changes how that run expresses a pure array transformation.',
    duration: '15 min', decision: 'Action granularity', diagram: 'batch-processing',
    diagramCaption: 'Compare the first two rows at the same batch size. Both workflows are stateful.',
    steps: [
      step('Predict the action count', 'ForEach allows up to 20 concurrent iterations. Each event executes Normalize and Enrich. A 100-event batch executes 200 inner Compose actions, plus control and response work. Select still maps every item; it is not skipping processing.'),
      step('Run equal batches', 'Seven events with batch size three exercises a partial final batch: 3, 3, 1. Verify all seven events in both implementations.', `${run('BatchForeach', 7)}\n${run('BatchSelect', 7)}`),
      step('Inspect output differences', 'ForEach returns diagnostic result() action records; Select returns the transformed array. The larger ForEach response is a measurement confounder. Do not describe this as a checkpoint-only experiment.'),
    ],
    expected: 'For each scenario:\nEvents         : 7\nVerifiedEvents : 7\nBatchSize      : 3\nCalls          : 3\nFailures       : 0',
    checks: ['Both scenarios verified all seven events including the partial batch', 'I can distinguish batch size, loop concurrency, and action count'],
    question: 'When is ForEach more appropriate than Select?',
    options: ['Independent connector calls or branching per item', 'A simple pure field projection only'], answer: 0,
    explanation: 'Select fits pure array mapping. ForEach supports per-item actions, connector operations, and control flow.',
    proven: 'Equal event counts can be transformed with different workflow action granularity.',
    notProven: 'That 200 Compose executions equal 200 storage transactions.',
    sources: [source('workflows/wf-batch-foreach-stateful/workflow.json'), source('workflows/wf-batch-select-stateful/workflow.json')],
  },
  {
    id: 'batch-child', group: 'Part 2 / Batching', title: 'Compose a batch hybrid', short: 'Batch + stateless',
    intro: 'Reuse one stateless Select workflow, both directly and as a child. Recognize which design decisions you changed.',
    duration: '10 min', decision: 'Combined patterns', diagram: 'batch-processing',
    diagramCaption: 'The final two rows share the same stateless batch transformation.',
    steps: [
      step('Inspect both definitions', 'wf-batch-select-stateless performs Select inside Try/Catch/Finally. wf-batch-hybrid passes the entire events object to that child and waits for the summary.'),
      step('Verify both routes', 'Keep the event count and batch size equal to the prior stage.', `${run('BatchSelectStateless', 7)}\n${run('BatchHybrid', 7)}`),
      step('Count runs, not just HTTP calls', 'Three batch-hybrid HTTP calls imply three parent runs plus three child runs. Per-event hybrid would create seven parent and seven child runs for seven events. HTTP call count is not total workflow run count.'),
    ],
    expected: 'Each runner result: VerifiedEvents=7, Calls=3, Failures=0\nThe hybrid returns the child summary or explicit HTTP 502 on failure.',
    checks: ['Standalone and hybrid batch routes both pass', 'I can identify parent runs and child runs separately'],
    question: 'Does per-event hybrid versus batch hybrid isolate batching alone?',
    options: ['Yes, only run size changes', 'No, the child also changes Compose processing to Select'], answer: 1,
    explanation: 'Batch size and transformation style both change. Attribute observed effects carefully.',
    proven: 'Durable orchestration and in-memory batch mapping can be composed.',
    notProven: 'Which combined mechanism caused any observed speed or storage difference.',
    warning: 'Larger batches increase memory usage, latency, and failure scope. Replaying a pure mapping is not idempotency for external side effects.',
    sources: [source('workflows/wf-batch-select-stateless/workflow.json'), source('workflows/wf-batch-hybrid/workflow.json')],
  },
  {
    id: 'eventhubs', group: 'Part 2 / Batching', title: 'Observe the ingestion boundary', short: 'Event Hubs',
    intro: 'Both receivers are stateful. This comparison changes whether the received array becomes many runs or remains a batch.',
    duration: '20 min + receiver warm-up', decision: 'Trigger run boundary', diagram: 'eventhub-ingestion',
    diagramCaption: 'Historical Azure observation, 13 November 2026: 20 verified events produced 20 Split On runs versus two batch runs of ten. Your grouping can differ.',
    steps: [
      step('Inspect the trigger contracts', 'Split On uses @triggerOutputs()?[\'body\']. The batch receiver omits splitOn. Separate consumer groups can independently read retained history; enabling a consumer may replay backlog.'),
      step('Enable only Split On and stabilize', 'This setting change restarts the app. Wait for receiver startup and historical backlog to drain. The smoke check verifies HTTP health but does not itself prove the Event Hubs backlog is drained.', '.\\scripts\\set-eventhub-scenario.ps1 -Scenario SplitOn\n.\\scripts\\verify-live.ps1 -ResourceGroup $resourceGroup -Events 3'),
      step('Send and verify a fresh burst', 'If verification finds incomplete processing, wait and rerun only verify-live with the same $sent values. Do not resend blindly.', `$sent = .\\scripts\\send-eventhub.ps1 -ResourceGroup $resourceGroup -Events 20 -BatchSize 20 -TestId ('split-' + [guid]::NewGuid().ToString('N'))
.\\scripts\\verify-live.ps1 -ResourceGroup $resourceGroup -EventHubTestId $sent.TestId -EventHubScenario SplitOn -ExpectedEvents $sent.SentEvents -SinceUtc $sent.StartUtc`),
      step('Switch to batch and stabilize', 'Again wait for startup and old retained events to drain before sending a fresh batch test. Sender BatchSize controls REST transport, not receiver grouping.', '.\\scripts\\set-eventhub-scenario.ps1 -Scenario Batch\n.\\scripts\\verify-live.ps1 -ResourceGroup $resourceGroup -Events 3'),
      step('Send, verify, then disable', 'Verify every identity and record ObservedBatchSizes. Disable both consumers when finished, including after errors.', `$sent = .\\scripts\\send-eventhub.ps1 -ResourceGroup $resourceGroup -Events 20 -BatchSize 20 -TestId ('batch-' + [guid]::NewGuid().ToString('N'))
.\\scripts\\verify-live.ps1 -ResourceGroup $resourceGroup -EventHubTestId $sent.TestId -EventHubScenario Batch -ExpectedEvents $sent.SentEvents -SinceUtc $sent.StartUtc
# Run this cleanup even if verification failed:
.\\scripts\\set-eventhub-scenario.ps1 -Scenario Disabled`),
    ],
    expected: 'Both scenarios: VerifiedEvents=20, Status=Passed\nSplitOn: VerifiedRuns=20, each run processes one event\nBatch: record your actual VerifiedRuns and ObservedBatchSizes; no fixed grouping is guaranteed.',
    checks: ['I verified both bursts, not just successful sends', 'I recorded actual batch sizes', 'Both consumers are disabled again'],
    question: 'Does observing 20 runs versus 2 prove 90% lower total cost?',
    options: ['Yes, workflow runs determine total cost', 'No, compute and other costs remain and storage must be measured'], answer: 1,
    explanation: 'Fewer runs are an observed mechanism. They are not a measured monetary saving, and receiver batch size varies with arrivals and partitions.',
    proven: 'The trigger can change run boundaries while both workflows remain stateful.',
    notProven: 'Guaranteed batches of ten or a 90% reduction in total cost.',
    sources: [source('workflows/wf-eventhub-spliton/workflow.json'), source('workflows/wf-eventhub-batch/workflow.json'), source('scripts/send-eventhub.ps1'), source('scripts/set-eventhub-scenario.ps1')],
  },
  {
    id: 'producer', group: 'Part 2 / Batching', title: 'Reproduce the scheduled query producer', short: 'Query → Event Hubs',
    intro: 'The reference pattern is a producer: Recurrence → Run query and list results → For each row → Send event. The base module replaces the log query with synthetic Select and Recurrence with a request trigger. The optional working real-query variant uses HTTP + managed identity against a synthetic Log Analytics table. Managed-connector examples remain disabled after live authentication failure in Standard. HTTP results do not prove managed-connector overhead or production scale.',
    duration: '42+ min plus inspection; extensions extra', decision: 'Send granularity',
    steps: [
      step('Optional: deploy the real-query exercise', 'Adds a synthetic custom table, ingestion rule and HTTP + managed-identity query workflow to the existing lab. Extra Azure Monitor and ingestion charges apply; role-assignment permission and lab ownership tag required. Both managed-connector examples, including Recurrence, stay disabled because their managed identity auth failed live. Review the kit guide; never connect customer telemetry.', '.\\scripts\\deploy-real-query.ps1 -ResourceGroup $resourceGroup -SubscriptionId $subscriptionId -ApproveCosts'),
      step('Optional: seed and run synthetic query rows', 'Seeder returns TestId. Wait for Logs ingestion, then use that ID and seeded count with ProducerQueryHttp. HTTP 409 means incomplete/mismatched query results; no sends occurred. Events must not exceed Rows. Replaying a range after successful or partial sends can duplicate messages.', '$seed = .\\scripts\\seed-query-data.ps1 -ResourceGroup $resourceGroup -Rows 50\n# Wait a few minutes for ingestion.\n.\\scripts\\run-tests.ps1 -ResourceGroup $resourceGroup -SubscriptionId $subscriptionId -Scenario ProducerQueryHttp -Events $seed.Rows -BatchSize 50 -TestId $seed.TestId'),
      step('Predict per-row persistence', 'In a stateful For each, every iteration and every Send event action is persisted to the Storage account (Table, Queue, Blob). Predict how storage activity grows with rows per run. Batch sends one Send Multiple Events per chunk; hybrid sends per row inside a stateless child.'),
      step('Run the stateful per-row baseline', 'Events is total rows; BatchSize is rows per workflow run. PauseSec waits between runs: each per-row send opens about one outbound connection, and one instance stalls after about 128 open or recently closed connections until ports recycle (about 4 minutes after close); keep 50 rows per run and pause 7 minutes. The runner checks returned row count, sequence range and send-action count.', '.\\scripts\\run-tests.ps1 -ResourceGroup $resourceGroup -SubscriptionId $subscriptionId -Scenario ProducerForeach -Events 150 -BatchSize 50 -PauseSec 420'),
      step('Run the chunked stateful variant', 'Same rows and rows per run. Evaluate batching first when the destination supports Send Multiple Events and no independent per-row action is required. ChunkSize sets events per send action; keep each chunk under the Event Hubs batch size limit.', '.\\scripts\\run-tests.ps1 -ResourceGroup $resourceGroup -SubscriptionId $subscriptionId -Scenario ProducerBatch -Events 150 -BatchSize 50 -ChunkSize 25 -PauseSec 420'),
      step('Run the stateful orchestrator + stateless sender', 'Stateful parent keeps the query result and durable chunk outcomes; it calls a stateless child per chunk, which sends each row in memory. Evaluate this boundary when per-row work is required but durable per-row progress is not. Inspect failedChunks for seq ranges, invocationCode and child run/status/error code when available. ChunkSize is rows per child call; size by total content, elapsed time and concurrent memory, not row count alone.', '.\\scripts\\run-tests.ps1 -ResourceGroup $resourceGroup -SubscriptionId $subscriptionId -Scenario ProducerHybrid -Events 150 -BatchSize 50 -ChunkSize 25 -PauseSec 420'),
      step('Measure delivery and storage per row', 'Workflow success is not delivery proof. Measure each variant in its own baseline-matched window and add producer hub IncomingMessages. Choose using delivery evidence, adjusted storage transactions per row and acceptable replay scope; fewer actions alone do not prove savings. Keep stateful per-row processing when durable per-row progress is required.', ".\\scripts\\measure.ps1 -StartUtc '<experiment-start-UTC>' -EndUtc '<experiment-end-UTC>' -BaselineStartUtc '<baseline-start-UTC>' -BaselineEndUtc '<baseline-end-UTC>' -VerifiedEvents 150 -IncludeProducerDelivery"),
    ],
    expected: 'Each runner result: VerifiedEvents=150, Calls=3, Failures=0\nSendActions: Foreach=150, Batch=6, Hybrid=150 (in memory, 6 persisted child calls)\nEach hybrid parent run: 2 child calls of 25 rows.\nmeasure: ProducerIncomingMessages matches VerifiedEvents in an isolated window; this is an aggregate count, not per-event identity proof.',
    checks: ['All three producer variants verified the same rows', 'I recorded SendActions; independent delivery and storage measurement remain pending until Controlled measurement', 'I can explain what history and recovery each variant keeps or loses'],
    question: 'Which change keeps the workflow stateful but reduces persisted send actions?',
    options: ['Chunk rows and use Send Multiple Events', 'Raise For each concurrency'], answer: 0,
    explanation: 'Concurrency changes parallelism, not the number of persisted iterations. Chunking reduces send actions per row while keeping run history; resubmitting a run can resend chunks that already succeeded.',
    proven: 'Per-row and chunked sends can deliver the same rows with different action counts and persistence boundaries.',
    notProven: 'Production storage cost, Run query behavior or limits, or exactly-once delivery to Event Hubs.',
    warning: 'A parent does not checkpoint child sends. A failed or interrupted chunk may already be partly delivered; inspect it before re-requesting its seq range. Whole-parent resubmission can resend successful chunks too. Invocation retries are disabled, not necessarily connector-action retries. Consumers need duplicate handling keyed by testId + seq in this lab. Missing child diagnostics can mean no response was received, not that no sends occurred.',
    sources: [source('workflows/wf-producer-foreach-stateful/workflow.json'), source('workflows/wf-producer-batch-stateful/workflow.json'), source('workflows/wf-producer-hybrid/workflow.json'), source('workflows/wf-producer-send-stateless/workflow.json'), source('infra/real-query.bicep'), source('optional/real-query/connections.json'), source('optional/real-query/workflows/wf-producer-query-foreach/workflow.json'), source('optional/real-query/workflows/wf-producer-query-http/workflow.json'), source('scripts/deploy-real-query.ps1'), source('scripts/seed-query-data.ps1'), source('scripts/run-tests.ps1')],
  },
  {
    id: 'measure', group: 'Part 3 / Evidence', title: 'Measure the trade-off, not the diagram', short: 'Controlled measurement',
    intro: 'Advanced track. Functional success is a prerequisite. Isolate workloads and subtract duration-matched idle activity before interpreting storage.',
    duration: '60+ min baseline, plus experiments', decision: 'Evidence quality',
    steps: [
      step('Freeze the environment', 'Disable both Event Hubs receivers. Wait for restart stabilization. Keep SKU, workers, telemetry, retention, payload, and concurrency unchanged. Warm workflows before the capture windows. Do not deploy or edit settings during measurement.', '.\\scripts\\set-eventhub-scenario.ps1 -Scenario Disabled'),
      step('Capture one hour idle', 'Record minute-aligned UTC baseline start and end. Then run one HTTP scenario at a time, repeat it, and separate scenarios by at least 15 minutes. A new enabled-trigger configuration needs its own matching baseline.'),
      step('Run the selected workload', 'The runner is sequential, not a saturation benchmark. Retain the returned verified event count and test ID. Keep functional smoke tests outside this window.', `$run = ${run('BatchHybrid', 1000, 100)}\n$run | Format-List`),
      step('Collect completed windows', 'Replace all four placeholders with actual ISO UTC timestamps. Experiment window must include post-run storage activity; wait for telemetry ingestion. Missing metrics are an error, never zero.', `.\\scripts\\measure.ps1 -StartUtc '<experiment-start-UTC>' -EndUtc '<experiment-end-UTC>' -BaselineStartUtc '<baseline-start-UTC>' -BaselineEndUtc '<baseline-end-UTC>' -VerifiedEvents $run.VerifiedEvents -TestId $run.TestId -IncludeCompute`),
      step('Interpret the result', 'Adjusted transactions = raw experiment transactions - idle transactions x (experiment duration / baseline duration). Divide only by verified completed events. Preserve negative adjusted counts as noise. CPU and memory describe the shared plan; CurrentWorkerCount is a current snapshot, not historical scale evidence.'),
      step('Optional: estimate Storage transaction charges', 'Fetch EUR retail rates for your Storage account region (replace swedencentral if different). Fetcher saves individual meters and conservative per-service maximum operation rates for the base Standard_LRS configuration. Use the measurement EvidenceId and your projected monthly volume. This is a rate-bound Storage transaction estimate, not a weighted bill forecast.', ".\\scripts\\get-storage-rates.ps1 -Region swedencentral\n.\\scripts\\estimate-cost.ps1 -MeasurementId 'measurement-id' -MonthlyEvents 1000000 -RatesCsv .\\cost-rates.csv"),
      step('Compare history retention separately', 'Use fresh, isolated lab resource groups and a separate kit copy for each retention value (for example 7 and 30 days); each deployment overwrites its local lab-outputs.json. Keep plan SKU, worker limit, timeout, workflow, event count, payload and telemetry identical. Run and verify the same workload, record its TestId and storage baseline, then wait beyond each configured expiry before measuring cleanup activity and checking which run histories remain. Keep outputs private; never hand-edit or publish them. Cost continues while labs are provisioned. Retention is not comparable before expiry; this measures retention cleanup, not transactions per event.', '.\\scripts\\deploy.ps1 -SubscriptionId $subscriptionId -ResourceGroup $resourceGroup -Location $location -PlanSku WS1 -RetentionDays 7 -FlowRunTimeoutDays 90 -MaxWorkers 1 -ApproveCosts'),
      step('Compare plan sizing without mixing variables', 'For a plan-SKU comparison, use isolated lab groups and separate kit copies; each deployment overwrites its local lab-outputs.json. Change only WS1/WS2/WS3. Hold retention, run timeout, worker limit, workload, verified event count, telemetry and warm-up constant; collect a matching idle baseline and at least three repeated workload windows per SKU. Include plan pricing separately. MaxWorkers is an autoscale ceiling, not a pinned worker count: a worker-cap comparison is inconclusive unless scale observations throughout each test prove actual worker counts differed. CurrentWorkerCount is only a snapshot.', '.\\scripts\\deploy.ps1 -SubscriptionId $subscriptionId -ResourceGroup $resourceGroup -Location $location -PlanSku WS2 -RetentionDays 90 -FlowRunTimeoutDays 90 -MaxWorkers 1 -ApproveCosts'),
      step('Assemble the evidence pack', 'Run after runner and measurement CSVs contain the intended results. The script makes a local Markdown summary and platform data-request list. Review configurations, missing values, baselines, repeated windows and limitations before sharing; it does not calculate monetary savings or call Azure.', '.\\scripts\\export-evidence-pack.ps1'),
    ],
    expected: 'measurements.csv: raw and adjusted transactions, transactions per verified event, CPU/memory, SKU, retention, run-timeout and worker-limit settings.\nEvidence files: per-service and per-API metric details.\nWithout a baseline, adjusted fields deliberately remain blank.',
    checks: ['My baseline matches the experiment configuration', 'I used isolated completed UTC windows and verified event counts', 'I kept retention, timeout and sizing comparisons separate', 'I assembled and reviewed the evidence pack without claiming unmeasured savings'],
    question: 'Adjusted transactions are negative. What should you do?',
    options: ['Clip to zero and claim savings', 'Retain the noise result and repeat or increase the signal'], answer: 1,
    explanation: 'Below-idle signal is not proof of savings. Host-account metrics include background activity and cannot directly attribute operations to a workflow.',
    proven: 'A controlled capture can estimate incremental host-storage operation counts.',
    notProven: 'A total bill forecast or savings claim; the optional estimate covers Storage transactions only.',
    sources: [source('scripts/measure.ps1'), source('scripts/estimate-cost.ps1'), source('scripts/get-storage-rates.ps1'), source('cost-rates.template.csv'), source('scripts/export-evidence-pack.ps1'), source('queries/idle-baseline.kql'), source('queries/storage-ops-by-service.kql'), source('queries/workflow-runs.kql')],
  },
  {
    id: 'conclude', group: 'Part 3 / Evidence', title: 'Make a defensible recommendation', short: 'Conclude + clean up',
    intro: 'Choose a design for its operational requirements. Report what you verified, what you measured, and what remains a hypothesis.',
    duration: '10 min', decision: 'Decision record',
    steps: [
      step('Write your conclusion', 'Complete the Decision worksheet from the sidebar. Decide which telemetry paths should bypass Logic Apps, then justify the workflow type for work that remains. Record compared variants, equal-workload conditions, TestIds, verified events, runs, baseline windows, and confounders.'),
      step('Separate outcomes from extensions', 'Retention cleanup requires aged history. Sizing requires controlled throughput/saturation tests. Keyless hosting is not implemented. Portal resubmission, crash recovery, downstream idempotency, and Sentinel delivery are not established by this lab.'),
      step('Leave a deliberate resource state', 'On a shared environment, only the designated lab owner should change or delete resources. With approval, disable both consumers. Keeping WS compute and Event Hubs provisioned continues billing even without traffic.', '.\\scripts\\set-eventhub-scenario.ps1 -Scenario Disabled'),
      step('Preview cleanup, do not delete blindly', 'For an environment you own and are authorized to remove, first inspect this preview. It does not delete resources. Archive required evidence locally before any approved deletion.', '.\\scripts\\teardown.ps1 -SubscriptionId $subscriptionId -ResourceGroup $resourceGroup -WhatIf'),
      step('Optional owner-only deletion', 'Only after reviewing the preview and obtaining authorization: run teardown without -WhatIf and respond to its confirmation. It checks the lab tag. Deletion is asynchronous; confirm completion separately in Azure portal.'),
    ],
    deletion: '.\\scripts\\teardown.ps1 -SubscriptionId $subscriptionId -ResourceGroup $resourceGroup',
    expected: 'A conclusion that distinguishes verified behavior from cost hypotheses.\nConsumers disabled if authorized; resources either deliberately retained or deletion completion verified.',
    checks: ['I recorded evidence and limitations without inventing a savings percentage', 'The resource owner agreed the final resource state', 'I verified that agreed state, including deletion completion if requested'],
    question: 'Which conclusion is supported by the historical matched burst?',
    options: ['The batch design always costs 90% less', 'For that burst, the batch receiver used fewer runs for the same verified events'], answer: 1,
    explanation: 'Report the observed result with its conditions. Do not promote a run-count observation into a universal cost guarantee.',
    proven: 'You can explain persistence, run size, and transformation style independently.',
    notProven: 'A universally optimal design or any unmeasured production savings.',
    warning: 'Deletion permanently removes every resource in the target group and Azure-hosted evidence. Never delete a shared group or a group managed by another lab owner.',
    sources: [source('scripts/teardown.ps1')],
  },
];

const instruction = (where, actions, verify) => ({ where, actions, verify });
export const instructions = {
  prepare: [
    instruction('File Explorer > extracted kit\\scripts folder > PowerShell', ['Download and extract the complete kit, or ask the owner for its complete contents.', 'Choose existing or new lab above. Keep the owner-provided lab-outputs.json private if using a shared lab.', 'Run .\\start-lab.ps1 below. The launcher checks local prerequisites, signs in if needed, lets you choose an enabled subscription, and verifies the lab context.', 'For an existing lab, verify the displayed target and type RUN to send synthetic events. For a new lab, review the target and cost warning, then type DEPLOY only if you have approval. The launcher waits for workflow health and runs four synthetic stateful events.'], 'The terminal reports local checks, selected Azure context, and the first test outcome. A successful response is checked for event identity and transformation. The generated guided report stays in kit\\evidence.'),
  ],
  event: [
    instruction('The interactive event explorer in this instruction', ['Select Stateful, then choose input severity high.', 'Click HTTP event and read the payload. Predict the output before tracing it.'], 'seq, testId, source, and entity must survive. The lowercase severity should become HIGH.'),
    instruction('The interactive event explorer in this instruction', ['Click Next step until Normalize is selected, then once more for Enrich.', 'Repeat with info, then Missing field. Watch exactly which fields change.'], 'HIGH maps to sentinel-priority. INFO and missing severity map to sentinel-default. No message is sent to Sentinel.'),
    instruction('Inspect the source > scripts/lab-common.ps1', ['Open the reference link in the source panel.', 'Find New-LabEvent, then Assert-LabResponse. Identify the fields being validated.'], 'Verification checks event identity and transformed values, not only a 200 HTTP response.'),
  ],
  stateful: [
    instruction('Source reference + Azure portal > your Logic App > Workflows', ['Open wf-perevent-stateful/workflow.json from the source panel.', 'Find kind: Stateful and actions Normalize, Enrich, Response. Select the corresponding nodes in the explorer.'], 'Normalize and Enrich are inside the stateful workflow, not an external child.'),
    instruction('Your initialized kit PowerShell terminal', ['Reuse the successful four-event report from Prepare. Only run the command below if you still need that functional check.', 'Keep the returned TestId, StartUtc, and EndUtc so you can locate these runs.'], 'VerifiedEvents=4, Calls=4, Failures=0. Four sequential requests are a functional check, not a P95 benchmark.'),
    instruction('Azure portal > Workflows > wf-perevent-stateful > Run history', ['Refresh; locate a run in your command UTC interval. Account for the portal time zone.', 'Open the run and inspect Normalize, then Enrich, then Response inputs and outputs.', 'Find your TestId and sequence number in the returned event.'], 'The transformation actions have durable history and the event identity matches your test. Do not share signed callback URLs.'),
  ],
  stateless: [
    instruction('Source in this instruction > wf-perevent-stateless/workflow.json', [
      'Open the read-only JSON and find "kind": "Stateless". No Azure setup is needed.',
      'Under definition.actions, read each scope’s nested actions: Try runs Normalize and Enrich; Catch records failures or timeouts in Failure_details; Finally sends the HTTP Response. There is nothing to expand in the lab UI.',
      'Use the model below, select Stateless, and use Next step to follow the simulation.',
    ], 'The transformation matches the stateful baseline. The stateless workflow also handles errors and wraps the response differently.'),
    instruction('PowerShell in the kit folder, after Prepare', [
      'Copy and run the command below. It sends one request per event to the deployed stateless workflow, using the same four input severities as the stateful baseline: info, low, medium, HIGH.',
      'Check the terminal output. To inspect returned fields, use the report picker below and choose evidence\\guided-<TestId>.json from the kit folder.',
    ], 'VerifiedEvents=4, Calls=4, Failures=0. Severity and routing match the stateful baseline even though the HTTP response body has a different structure.'),
    instruction('Azure portal > Workflows > wf-perevent-stateless', ['Inspect the workflow type and available telemetry.', 'Contrast its durable history with the stateful baseline. Do not enable stateless debugging during a measured comparison.', 'Optional troubleshooting only, outside measurement: open the stateless workflow > Settings > Debug state, enable it temporarily, reproduce with synthetic input and inspect the available action details. Turn it off when finished and verify it is off before measuring. Debugging does not make the child durable or recover an earlier run.'], 'Missing durable internal history is expected with debugging off. The verified response is your functional evidence.'),
  ],
  hybrid: [
    instruction('Source reference > wf-perevent-hybrid/workflow.json', ['Find Invoke_transform and its target wf-perevent-stateless.', 'Check retryPolicy is none; find Response and Failure_response.', 'Select Hybrid in the explorer and follow the event through parent, child, and back.'], 'The parent waits on an in-app Workflow action. The child remains stateless and has its own run boundary.'),
    instruction('PowerShell, then Azure portal > wf-perevent-hybrid > Run history', ['Run the command below and note its TestId and UTC window.', 'Open a matching parent run. Inspect Invoke_transform inputs and outputs, then Response.', 'Confirm Failure_response is Skipped on a successful run.'], 'VerifiedEvents=4, Failures=0. The parent returns the child summary; child action checkpoints do not become durable.'),
    instruction('Your initialized kit PowerShell terminal', ['Keep this smoke check outside measurement windows.', 'Run verify-live below. It checks all ten HTTP scenarios, a deliberate batch-child failure, and replay.', 'Review its final PASS line and saved proof path in the kit evidence directory.'], 'The injected child failure must produce HTTP 502. Repeating pure mapping must return correct outputs twice; this is not crash-recovery proof.'),
  ],
  batch: [
    instruction('Browser > model in this instruction', ['In the model below, set Total events to 7 and Events per HTTP call to 3.', 'Compare ForEach and Select without changing either slider.', 'Count the last partial batch and read the mapping execution count.'], 'Both use 3 direct runs holding 3, 3, and 1 events. ForEach has 14 inner Compose executions; Select has 3 Select executions.'),
    instruction('Your initialized kit PowerShell terminal', ['Run BatchForeach below, then BatchSelect.', 'Record both TestIds and confirm each scenario verified all events, including the final partial batch.'], 'Each result has VerifiedEvents=7, Calls=3, Failures=0.'),
    instruction('Source references + matching Azure run history', ['Compare each workflow Response definition and action output.', 'ForEach exposes result() diagnostic records; Select exposes the transformed array.', 'Record this response-size difference before interpreting any storage comparison.'], 'Fewer workflow actions are a mechanism to investigate, not proof of a specific transaction or monetary saving.'),
  ],
  'batch-child': [
    instruction('Source references > batch child and batch parent', ['Find Transform_all in the stateless child Try scope.', 'Find the parent Invoke_transform target and whole events object.', 'Switch the explorer between Stateless Select and Hybrid at equal sizes.'], 'Both reuse the same child mapping. Hybrid adds a durable parent run to each child run.'),
    instruction('Your initialized kit PowerShell terminal', ['Run both seven-event commands below.', 'Verify every returned event and the final one-event partial batch.'], 'Each route reports VerifiedEvents=7, Calls=3, Failures=0.'),
    instruction('Batch explorer > Hybrid', ['Keep 7 events and a batch size of 3.', 'Read parent runs, additional child runs, and total workflow runs separately.', 'Compare this with seven per-event hybrid calls.'], 'Batch hybrid: 3 parents + 3 children = 6 runs. Per-event hybrid: 7 parents + 7 children = 14 runs. Neither number is a bill.'),
  ],
  eventhubs: [
    instruction('Source references > the two Event Hubs workflow triggers', ['Find splitOn in wf-eventhub-spliton. Confirm it is absent in wf-eventhub-batch.', 'Use the explorer to change assumed received grouping. This is hypothetical, not a receiver configuration.'], 'Both workflows are stateful. This comparison changes the trigger run boundary, not state persistence.'),
    instruction('PowerShell + Azure portal Event Hubs receiver histories', ['Enable SplitOn only with the block below.', 'Wait for host restart, receiver startup, and retained backlog to drain. The HTTP smoke check alone does not establish receiver readiness.'], 'Only the Split On consumer is enabled. Historical traffic has drained before you start the fresh test.'),
    instruction('The same PowerShell terminal; preserve $sent', ['Send the fresh burst once with the block below.', 'Run verification for that exact TestId. If incomplete, wait and rerun only the verification line.', 'Record VerifiedEvents, VerifiedRuns, and ObservedBatchSizes.'], '20 unique transformed events verified; 20 Split On runs. A successful send by itself is not processing evidence.'),
    instruction('PowerShell + receiver histories', ['Switch to Batch only with the block below.', 'Wait again for restart and retained backlog. Each consumer group can independently read old retained events.'], 'Only the batch consumer is active, and old work is outside your next proof window.'),
    instruction('The same PowerShell terminal; preserve the new $sent', ['Send one fresh batch test, then verify its identities and outputs.', 'Record actual observed grouping; do not require batches of ten.', 'Disable both consumers when finished, including after an error.'], '20 verified events with your actual run count and batch sizes. Both consumers are disabled again.'),
  ],
  producer: [
    instruction('Your initialized kit PowerShell terminal + kit guide', ['Review real-query limitations and Azure Monitor charges.', 'Preview with -ApproveCosts -WhatIf. Deploy only after approval and with resource/role assignment permissions.', 'Confirm both managed-connector examples remain disabled; HTTP query is a different implementation.'], 'Deployment targets the owned lab group and uses a synthetic table only.'),
    instruction('Your initialized kit PowerShell terminal', ['Seed a small synthetic row set with seed-query-data.ps1.', 'Wait several minutes for Azure Monitor Logs ingestion.', 'Run ProducerQueryHttp with the returned TestId and exact row count; keep Events at or below Rows.'], 'Runner confirms seeded sequence range and send count using HTTP query + managed identity, not the managed Logs connector.'),
    instruction('Source references > wf-producer-foreach-stateful', ['Find Query_rows: a synthetic Select standing in for Run query and list results.', 'Find For_each_row and Send_event. Note both run inside a stateful workflow.'], 'You can map each lab action to the reference Recurrence → Run query → For each → Send event flow.'),
    instruction('Your initialized kit PowerShell terminal', ['Run the per-row baseline below.', 'Record TestId, VerifiedEvents and SendActions.'], 'VerifiedEvents=150, Calls=3, SendActions=150, Failures=0.'),
    instruction('The same PowerShell terminal', ['Run the chunked variant below with the same rows.', 'Compare SendActions with the per-row baseline. Decide whether the destination supports batching without losing required per-row behavior.'], 'VerifiedEvents=150, Calls=3, SendActions=6, Failures=0.'),
    instruction('The same PowerShell terminal', ['Run the hybrid variant below.', 'In Azure portal, open the parent run: each 50-row parent calls two 25-row children; per-row sends are absent from durable history.', 'On failure, inspect failedChunks and its correlation/status/code fields in parent outputs. A missing child response leaves child fields null; do not assume nothing was sent. Re-requesting a failed range can duplicate its successful sends.'], 'VerifiedEvents=150, Calls=3, SendActions=150, Failures=0. Across three parent runs: six child calls. Successful response fields are unchanged.'),
    instruction('PowerShell after metric ingestion', ['Use a separate matched window and baseline per variant.', 'Replace the timestamps below and run measure.ps1 with -IncludeProducerDelivery, using 150 verified rows for these commands.', 'Compare adjusted storage transactions per verified row and producer hub IncomingMessages. This aggregate count cannot prove individual identities or absence of duplicates.', 'Record the decision: batching if supported and semantically equivalent; hybrid if per-row work is needed and chunk replay is acceptable; stateful per-row if durable per-row progress is required. Require measured evidence before claiming savings.'], 'Each variant has its own measurement row and explicit delivery limitations. The recommendation states storage evidence and recovery trade-offs, not just action counts.'),
  ],
  measure: [
    instruction('PowerShell + your experiment record', ['Disable Event Hubs receivers using the command below.', 'Let the host stabilize, warm the HTTP workflows, and drain background work.', 'Record fixed SKU, workers, telemetry, retention, payload, and concurrency.'], 'No deployment, settings change, or unrelated traffic will contaminate capture windows.'),
    instruction('A one-hour UTC capture window', ['Record a minute-aligned baseline start.', 'Leave the same configuration idle for one hour, then record its end.', 'Plan isolated repeated scenarios, with at least 15 minutes separation and no overlap with the baseline.'], 'You have actual completed baseline timestamps. Any changed enabled-trigger configuration requires a matching baseline.'),
    instruction('Your initialized kit PowerShell terminal', ['Record a minute-aligned experiment start before sending requests.', 'Run the workload below and preserve $run with its VerifiedEvents and TestId.', 'Wait for work and post-run storage activity to drain before recording experiment end.'], 'The workload is fully verified and the experiment window includes trailing storage activity.'),
    instruction('PowerShell after metric/log ingestion', ['Replace all four timestamp placeholders below with your actual UTC windows.', 'Run measure.ps1. If metrics are missing, wait for ingestion and retry; do not substitute zero.', 'Inspect measurements.csv and the per-service evidence files.'], 'Raw and idle-adjusted totals are present. Only verified completed events are used as the denominator.'),
    instruction('Browser > model in this instruction + your saved evidence', ['In the model below, change idle transactions until adjusted transactions become negative.', 'Observe that negative values stay negative, then compare with your real experiment.', 'Price operations separately by API/service and include compute and telemetry before any monetary claim.'], 'You can explain background subtraction, uncertainty, and why host-account totals are not per-workflow attribution.'),
    instruction('Your initialized kit PowerShell terminal + completed measurements', ['Run get-storage-rates.ps1 for the actual deployed Storage region.', 'Review cost-retail-meters.csv; generated rates use the highest applicable operation rate per service, not a workload-weighted price.', 'Run estimate-cost.ps1 with the selected EvidenceId and monthly volume; keep the local output private.'], 'The estimator labels the conservative rate bound and excludes capacity, compute, ingestion, Event Hubs and other bill components.'),
    instruction('Separate, isolated retention deployments', ['Select two supported retention values at least a week apart; use fresh dedicated lab resource groups.', 'Deploy each with the same PlanSku, MaxWorkers, and FlowRunTimeoutDays. Run the same verified workload and save TestIds and matching baselines.', 'Wait beyond each configured retention period. Check that old runs expire, then measure an equal cleanup window with VerifiedEvents 0. Record that storage transactions do not measure retained bytes or prove history deletion by themselves.'], 'Both variants differ only in retention; expiry has elapsed; observed history and cleanup-window evidence are recorded.'),
    instruction('Matched plan SKU comparison', ['Use separate approved lab groups for WS1, WS2 and WS3; hold retention, timeout, worker limit, workflow, payload, verified event count and telemetry fixed.', 'Capture a separate one-hour idle baseline and at least three isolated workload windows per SKU. Record TestId, actual verified events, CPU, memory and any observed scale data.', 'Compare transaction metrics and compute measurements. Add actual plan prices separately; do not infer savings from SKU names or a single run.'], 'Each SKU has matched repeated windows and its own baseline; cost and capacity claims are labelled separately.'),
    instruction('PowerShell after runner and measurement CSVs are complete', ['Run the local evidence-pack exporter below.', 'Review each row for configuration, completed UTC windows, event counts, baseline coverage and missing values.', 'Add only approved, sanitized platform data to the follow-up request; review before sharing.'], 'A local Markdown summary includes runner and measurement results, interpretation limits, and platform data requests. No Azure call or cost estimate is made.'),
  ],
  conclude: [
    instruction('Browser > worksheet in this instruction + your experiment notes', ['Use the worksheet below to name the exact variants and equal-workload conditions.', 'Record TestIds, verified counts, observed runs, baseline windows, and response-size confounders.', 'Write which operational requirement makes durability, batching, or Select useful.'], 'A reader can reproduce what you compared and distinguish measured results from recommendations.'),
    instruction('Your conclusion > limitations section', ['List untested recovery, retention, scale, identity, and downstream-delivery behavior.', 'Do not describe deterministic replay as exactly-once side effects or crash recovery.'], 'No unmeasured savings percentage or production readiness claim appears in your conclusion.'),
    instruction('Resource owner, then PowerShell if authorized', ['Agree whether the lab will be retained or removed. Shared labs remain under the designated owner.', 'If authorized, disable both consumers using the command below.', 'Remember WS compute and Event Hubs continue billing while provisioned.'], 'The owner explicitly agreed the retained resource state and continuing cost, or authorized cleanup.'),
    instruction('Owner-controlled PowerShell terminal', ['Archive required evidence.', 'Run teardown with -WhatIf. Check the subscription, resource group, and lab tag.', 'Do not remove -WhatIf until the owner has reviewed the exact target.'], 'The preview targets only your authorized lab group. Nothing has been deleted by this preview.'),
    instruction('Authorized owner only > PowerShell, then Azure portal', ['If retention was chosen, skip deletion and record that decision.', 'If deletion was approved, expand the destructive command, execute it, and confirm the target.', 'Deletion is asynchronous. Verify completion in Azure portal rather than trusting request acceptance.'], 'The agreed final state is verified. For a shared lab, record the owner handoff instead of deleting resources.'),
  ],
};

export const troubleshooting = [
  ['Authorization or policy failure', 'Confirm the subscription and assigned roles with the lab owner. Allow new role assignments to propagate. Do not add exemptions, ignore tags, or weaken policy to force deployment.'],
  ['Deployment context mismatch', 'The local lab-outputs.json must describe your assigned deployment. Reinitialize terminal variables after changing environments. Do not hand-edit outputs to target unrelated resources.'],
  ['No Event Hubs proof yet', 'Check receiver state and failed/in-flight runs. Wait, then rerun verification using the same TestId and SinceUtc. A successful send only means acceptance; do not resend blindly.'],
  ['No metrics or logs', 'Wait for ingestion and check completed UTC windows and diagnostic settings. Missing data is not zero. Run history is usually more immediate than Log Analytics.'],
  ['No stateless durable history', 'Expected with stateless debugging disabled. Inspect the verified response, parent invocation, and telemetry. Do not enable debugging during a measured comparison.'],
];
