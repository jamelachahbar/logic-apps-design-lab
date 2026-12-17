import { escapeHtml as e, stages } from './data.mjs';

const exerciseOrder = ['prepare', 'event', 'stateful', 'stateless', 'hybrid', 'batch', 'batch-child', 'producer', 'eventhubs', 'measure', 'conclude'];

export function labSequence(mode) {
  return exerciseOrder.filter(id => mode !== 'simulation' || id !== 'prepare')
    .map(id => stages.find(stage => stage.id === id));
}

export const exerciseGuidance = {
  prepare: {
    where: 'File Explorer + PowerShell', when: 'Once per lab setup',
    run: 'Download and extract the kit, then run .\\start-lab.ps1 from kit\\scripts. Choose existing or new lab in PowerShell; the website does not make that choice for the launcher.',
    skip: 'Already completed setup and kept its successful four-event report? Do not deploy again. Continue to The event.',
    ready: 'Local checks pass, the correct Azure lab is selected, runtime is healthy, and VerifiedEvents=4 with Failures=0.',
    stop: 'Runtime version Error, access denied, or KeyBasedAuthenticationNotPermitted? Stop live tests. Ask the owner to check runtime storage authentication and organizational policy. Resource status Running is not proof of a healthy workflow host.',
  },
  event: {
    where: 'Browser only', when: 'No script in this exercise',
    run: 'Trace the example below. Predict severity and routing; inspect the validator only if you want implementation detail.',
    skip: 'No terminal initialization, deployment, or Azure test needed here, even on the live track.',
    ready: 'You can explain HIGH versus INFO routing and which identity fields remain unchanged.',
    stop: 'This model returns a routing label. It does not send anything to Sentinel or verify Azure.',
  },
  stateful: {
    where: 'PowerShell, then Azure portal', when: 'One four-event test',
    run: 'Inspect the definition, run four events, then match their TestId and UTC window in durable run history.',
    skip: 'Prepare already ran this exact stateful check. Reuse its successful guided report and UTC window instead of sending another four events.',
    ready: 'VerifiedEvents=4, Calls=4, Failures=0; matching Normalize and Enrich actions are visible in run history.',
    stop: 'If runtime is unhealthy or the report has failures, stop here. Do not compare designs until baseline works.',
  },
  stateless: {
    where: 'PowerShell, then response / telemetry', when: 'One four-event test',
    run: 'Run the stateless command once and compare transformed fields with the stateful baseline.',
    skip: 'Do not redeploy, rerun setup, or enable stateless debugging merely to look for durable history.',
    ready: 'VerifiedEvents=4, Calls=4, Failures=0; transformed fields match baseline.',
    stop: 'No durable internal history is expected with debugging off. Use the verified response, not an empty history, to judge success.',
  },
  hybrid: {
    where: 'PowerShell + Azure portal', when: 'Hybrid test, then broader smoke check',
    run: 'Run the four-event hybrid command. Inspect the parent, then run the failure/replay verifier once.',
    skip: 'No new deployment. The verifier intentionally runs other HTTP and producer scenarios too; keep it outside measurement windows.',
    ready: 'Four hybrid events verified; full verifier passes HTTP 502 failure propagation and pure-transformation replay.',
    stop: 'Inspect a failure before retrying. Producer smoke tests send to Event Hubs; replay is not exactly-once proof.',
  },
  batch: {
    where: 'PowerShell + source / run history', when: 'Two commands, sequentially',
    run: 'Run BatchForeach, then BatchSelect with seven events and batch size three.',
    skip: 'Keep event count and batch size identical. Do not deploy or change concurrency.',
    ready: 'Each variant: VerifiedEvents=7, Calls=3, Failures=0, including the final one-event batch.',
    stop: 'Different response shapes are intentional. Compare event fields, not entire response envelopes or assumed storage transaction counts.',
  },
  'batch-child': {
    where: 'PowerShell + browser model', when: 'Two commands, sequentially',
    run: 'Run BatchSelectStateless, then BatchHybrid at the same seven-event / three-per-call settings.',
    skip: 'Reuse the deployed child and parent. No setup or deployment script needed.',
    ready: 'Each route: VerifiedEvents=7, Calls=3, Failures=0. Explain three parents plus three children for hybrid.',
    stop: 'HTTP call count is not total workflow run count. Interrupted child work does not gain durable checkpoints.',
  },
  producer: {
    where: 'PowerShell + Azure portal', when: 'Three producer runs; about 42+ minutes total',
    run: 'Use synthetic rows already included in the base kit. Run per-row, chunked, then hybrid variants once each. Keep the seven-minute pauses; each variant takes at least fourteen minutes.',
    skip: 'Real-query deployment and seeding are optional extensions, not prerequisites. Do not run measure.ps1 until Controlled measurement explains matching idle and workload windows.',
    ready: 'Each variant: VerifiedEvents=150, Calls=3, Failures=0. SendActions: 150 / 6 / 150; hybrid has six persisted child calls.',
    stop: 'These commands send messages. Do not blindly retry failed or partial sends; inspect failedChunks and correlation first. Workflow summaries are not independent delivery proof.',
    optional: [0, 1, 6],
  },
  eventhubs: {
    where: 'Owner-approved PowerShell + Azure portal', when: 'Enable, stabilize, send, verify, disable',
    run: 'Follow every receiver instruction in order. Send each fresh burst once and preserve $sent in the same terminal.',
    skip: 'Only one receiver at a time. If verification is incomplete, rerun the verification line with the same TestId, not the sender.',
    ready: 'Both twenty-event bursts verified; actual batch sizes recorded; both consumers disabled again.',
    stop: 'Settings changes restart the app. Wait for healthy runtime and backlog drain. Disable consumers even if verification fails.',
  },
  measure: {
    where: 'PowerShell + your UTC experiment record', when: 'After functional tests; 60+ minute idle baseline first',
    run: 'Freeze configuration, capture idle baseline, run one isolated workload, collect completed windows, interpret and export evidence.',
    skip: 'No deployment during capture. Pricing, retention and plan-sizing experiments are optional extensions; not part of the first measurement.',
    ready: 'Matched baseline and experiment windows, verified event counts, raw/adjusted metrics, and a reviewed local evidence pack.',
    stop: 'Missing metrics are not zero. Stop and wait for ingestion; retain negative adjusted counts as noise. New configuration requires a new matching baseline.',
    optional: [5, 6, 7],
  },
  conclude: {
    where: 'Browser worksheet, then owner-approved PowerShell / Azure portal', when: 'Finish once; deletion only if authorized',
    run: 'Record recommendation and limitations. Agree final resource state with the owner, then follow the matching cleanup instructions.',
    skip: 'Shared lab participants do not delete resources. Deletion is optional; the preview uses -WhatIf and changes nothing.',
    ready: 'Evidence saved and final state confirmed: deliberately retained with an owner, or deletion completion verified.',
    stop: 'Stopping the website or Logic App does not remove all charges. Deletion permanently removes every resource in the target group.',
  },
};

export function coreInstructions(stage) {
  return stage.steps.map((_, index) => index).filter(index => !exerciseGuidance[stage.id].optional?.includes(index));
}

export function renderExerciseGuidance(stage, mode) {
  const guidance = exerciseGuidance[stage.id];
  if (mode === 'simulation') return `<section class="exercise-brief" aria-label="What to do here"><span class="execution-label">Browser only &middot; no scripts</span><h2>Your task</h2><p>Explore the model, then answer the quick check. Use Next exercise below to continue in order.</p><p class="fine">Skip all PowerShell and Azure portal steps on this track. Models produce no live evidence and do not stop charges on any existing Azure lab.</p></section>`;
  return `<section class="exercise-brief" aria-label="What to do here">
    <span class="execution-label">${e(guidance.where)} &middot; ${e(guidance.when)}</span>
    <h2>Your task</h2><p>${e(guidance.run)}</p>
    <p><strong>Do not repeat / not needed:</strong> ${e(guidance.skip)}</p>
    <p><strong>Ready to continue when:</strong> ${e(guidance.ready)}</p>
    <details class="step-help"><summary>If something fails</summary><p>${e(guidance.stop)}</p><p>Keep TestId, UTC window and error text. Do not advance on a failed prerequisite or retry side effects blindly.</p></details>
  </section>`;
}

export function renderJourneyNavigation(stage, mode) {
  const sequence = labSequence(mode);
  const index = sequence.indexOf(stage);
  if (index < 0) return '';
  return `<nav class="stage-nav" aria-label="Exercise navigation">${index > 0
    ? `<button data-stage="${sequence[index - 1].id}">&larr; Previous: ${e(sequence[index - 1].short)}</button>`
    : '<button data-page="home">&larr; Choose track</button>'}
    ${index < sequence.length - 1
      ? `<button class="primary" data-stage="${sequence[index + 1].id}">Next exercise: ${e(sequence[index + 1].short)} &rarr;</button>`
      : '<button data-page="home">Return to lab overview</button>'}</nav>`;
}

export const architecturePaths = [
  {
    id: 'landing', title: 'Preserve raw telemetry', candidate: 'Event Hubs Capture to storage',
    flow: ['Security sources', 'Event Hubs', 'Capture', 'Raw storage'],
    moves: 'Raw event stream goes to a landing account, not through workflow actions.',
    persists: 'Capture stores the raw stream. Retention and lifecycle belong on the landing account, not runtime storage.',
    recovery: 'Review capture failures, retention, replay access, and acceptable delivery delay. This lab does not test Capture.',
    gate: 'Confirm format, capture latency, retention, regional availability, and downstream processing requirements.',
    coverage: 'Design review / optional extension', stage: 'eventhubs',
  },
  {
    id: 'access', title: 'Give SOC analysts access', candidate: 'Delegated access or cross-workspace queries',
    flow: ['Security sources', 'Central security store', 'Authorized query', 'SOC analysts'],
    moves: 'Query results reach authorized analysts; this avoids building a separate raw-event replication pipeline.',
    persists: 'Source data remains in its existing store. Query access is not a new independent retained copy.',
    recovery: 'Review authorization, source availability, query limits, and audit requirements.',
    gate: 'Confirm residency, tenant boundaries, supported delegation, and whether analysts need access or their own copy.',
    coverage: 'Design review / not executed', stage: 'conclude',
  },
  {
    id: 'distribution', title: 'Distribute a raw stream', candidate: 'Independent Event Hubs consumers',
    flow: ['Security sources', 'Event Hubs', 'Consumer groups', 'Independent destinations'],
    moves: 'Consumers read the stream independently. A consumer group is a receiver view, not a copy or authorization boundary.',
    persists: 'Event Hubs retains events; each consumer manages its progress and any destination storage.',
    recovery: 'Design lag monitoring, checkpointing, replay, and duplicate handling per consumer. Retention bounds recovery.',
    gate: 'Confirm per-consumer authorization, throughput and egress costs, partitions, retention, and destination requirements.',
    coverage: 'Design review / optional extension', stage: 'eventhubs',
  },
  {
    id: 'transform', title: 'Perform short processing', candidate: 'Batched stateless transformation',
    flow: ['Selected events', 'Batch request', 'Stateless Select', 'Result to caller'],
    moves: 'Only events that require processing enter Logic Apps. Select maps each item; it does not skip work.',
    persists: 'Child processing stays in memory. This does not eliminate all host, logging, or upstream storage activity.',
    recovery: 'Interrupted child execution does not restore durable internal checkpoints. Caller retry ownership must be explicit.',
    gate: 'Confirm memory, payload and execution limits, latency budget, and whether durable coordination is actually needed.',
    coverage: 'Live exercise available / not automatically verified', stage: 'batch-child',
  },
  {
    id: 'hybrid', title: 'Coordinate durably, process briefly', candidate: 'Stateful parent and stateless child',
    flow: ['Selected events', 'Durable parent', 'Stateless child', 'Parent records result'],
    moves: 'Parent passes input to an in-app child, waits, and receives its result. Both are separate workflow runs.',
    persists: 'Parent orchestration and returned outcome are durable. Internal child action checkpoints are not inherited.',
    recovery: 'Lab disables invocation retries and exposes child failure as parent HTTP 502. The caller or operator must decide any subsequent retry; external writes would need duplicate protection. Repeated mapping is not crash-recovery or exactly-once proof.',
    gate: 'Name the durable coordination requirement. If none exists, compare direct stateless first: a parent adds runs and persistence.',
    coverage: 'Live exercise available / not automatically verified', stage: 'hybrid',
  },
  {
    id: 'durable', title: 'Wait or track durable progress', candidate: 'Stateful workflow',
    flow: ['Control event', 'Stateful workflow', 'Durable progress', 'Business outcome'],
    moves: 'A control event starts orchestration. Prefer references rather than unnecessarily forwarding large raw payloads.',
    persists: 'Workflow progress and history use external storage. Required history and retention need explicit ownership.',
    recovery: 'Review action retry, resubmission, downstream idempotency, and incident handling. This lab does not inject host outages.',
    gate: 'Confirm waits, approvals, audit and recovery needs. The small stateful baseline does not validate production long-running behavior.',
    coverage: 'Baseline live exercise / waits not tested', stage: 'stateful',
  },
];

export const decisionFields = [
  ['requirements', 'Requirements and unknowns', 'Record volume and bursts, payload size, latency, retention, residency, destinations, and audit/recovery needs. Mark unknowns and discovery owners.'],
  ['prediction', 'Prediction before running', 'Predict correctness, run counts, persistence boundaries, and overhead. Keep predictions separate from observations.'],
  ['placement', 'Architecture placement', 'For raw landing, analyst access, distribution, and processing: keep or remove Logic Apps and explain why.'],
  ['design', 'Workflow and batch choice', 'Choose stateful, direct stateless, or hybrid. Justify any durable parent, mapping style, and batch-size trade-offs.'],
  ['evidence', 'Observed evidence', 'Record sanitized TestIds, variants, verified counts, failures, actual batch sizes, UTC windows, baseline, and adjusted metrics. Mark each claim tested, design review, or not covered.'],
  ['risks', 'Trade-offs and remaining validation', 'Document memory/latency/failure-scope trade-offs, measurement confounders, and required representative load or recovery tests.'],
  ['operations', 'Delivery and operational ownership', 'Who detects failure and retries? Which work repeats? Define duplicate protection, monitoring, rollback, and resource ownership.'],
  ['next', 'Recommendation and next steps', 'Give a conditional recommendation and a data-request list for the follow-up review: volumes/bursts, payload sizes, workflow definitions, retention, plan SKU/workers and cost breakdown. Name validation owners and acceptance criteria.'],
];

export function parseDecisionDraft(value) {
  if (value === undefined) return {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid saved decision worksheet.');
  return Object.fromEntries(decisionFields.filter(([id]) => {
    if (value[id] === undefined) return false;
    if (typeof value[id] !== 'string' || value[id].length > 10000) throw new Error(`Invalid decision worksheet field: ${id}`);
    return true;
  }).map(([id]) => [id, value[id]]));
}

export function decisionMarkdown(draft) {
  const clean = parseDecisionDraft(draft);
  return '# Security telemetry architecture decision\n\nDraft / self-reported, not deployment verification. Review and sanitize before sharing.\n\n' +
    decisionFields.map(([id, title]) => `## ${title}\n\n${clean[id]?.trim() || 'Not recorded.'}`).join('\n\n') + '\n';
}

export function renderArchitecturePath(id) {
  const path = architecturePaths.find(path => path.id === id);
  if (!path) throw new RangeError('Unknown architecture path.');
  return `<div class="architecture-flow" role="list" aria-label="Selected candidate data path">${path.flow.map((label, index) =>
    `${index ? '<span class="architecture-arrow" aria-hidden="true">&rarr;</span>' : ''}<div role="listitem" class="${index === 2 ? 'selected-component' : ''}">${e(label)}</div>`).join('')}</div>
    <span class="coverage-label">${e(path.coverage)}</span><h3 tabindex="-1" id="candidate-title">${e(path.candidate)}</h3>
    <dl class="architecture-facts">${[['What moves', path.moves], ['What persists', path.persists], ['Who must recover', path.recovery], ['Decision gate', path.gate]].map(([label, text]) => `<div><dt>${label}</dt><dd>${e(text)}</dd></div>`).join('')}</dl>
    <button data-stage="${path.stage}">Related lab topic &rarr;</button>`;
}

export function renderMission(selected = 'landing') {
  return `<header class="handbook-heading"><span class="eyebrow">Security telemetry / example scenario</span><h1>Why does workflow processing cost what it does?</h1>
    <p class="lead">Imagine a platform that processes and distributes security telemetry. Use Logic Apps Standard and its backing Storage account to see which design choices affect storage activity.</p></header>
    <section class="handbook-section"><h2>Customer issue in plain language</h2><div class="decision-grid">
      <section class="card"><h3>Observed issue</h3><p>A high-volume producer pattern can reduce connector charges but increase runtime Storage transactions in Logic Apps Standard.</p><p>The risk is moving cost from connector calls to backing Storage operations without reducing total spend.</p></section>
      <section class="card"><h3>What this lab tests</h3><ul><li>Same business transformation, different run boundaries and action granularity.</li><li>Per-event, batch, and hybrid producer variants at equal workload windows.</li><li>Storage transactions per verified event with baseline-adjusted evidence.</li></ul></section>
      <section class="card"><h3>What this lab does not claim</h3><ul><li>No real Sentinel extraction or customer data handling.</li><li>No automatic production recommendation from one small run.</li><li>No fixed savings claim without representative load and platform data.</li></ul></section>
    </div></section>
    <section class="handbook-section"><h2>Three lab goals</h2><ol class="journey-steps"><li><strong>Measure storage activity:</strong> measure storage transactions per verified event in an isolated Azure lab.</li><li><strong>Compare workflow designs:</strong> test stateful versus stateless, per-event runs versus batches, and ForEach versus Select. Retention and plan sizing need separate controlled experiments.</li><li><strong>Document the results:</strong> assemble an evidence pack and a data-request list for any follow-up tests.</li></ol></section>
    <section class="handbook-section"><h2>Testing journey (run in order)</h2><ol class="journey-steps"><li><strong>Prepare:</strong> guided setup and first functional run; capture TestId and UTC window.</li><li><strong>Stateful baseline:</strong> prove transformation and durable history boundary.</li><li><strong>Stateless + hybrid:</strong> prove equivalent transformation and explicit parent/child failure path.</li><li><strong>Producer variants:</strong> compare per-row, chunked, and hybrid sender patterns for equal rows.</li><li><strong>Controlled measurement:</strong> run idle baseline, repeated workload windows, and export evidence pack.</li><li><strong>Decision + cleanup:</strong> publish a conditional recommendation and finalize resource ownership.</li></ol></section>
    <p class="fine">Use only synthetic data in an approved test environment. This is not a throughput test. The lab does not connect to Sentinel or test end-to-end raw-data delivery.</p>
    <section class="handbook-section scenario-flow-comparison" aria-labelledby="scenario-flow-title"><h2 id="scenario-flow-title">Reference pattern and lab test</h2><p class="section-intro">The reference is a scheduled producer workflow; confirm its actual query, row counts and connector details. The producer module reproduces that shape with synthetic rows. The receiver module is a secondary comparison.</p><div class="scenario-flow-grid">
      <article class="card"><h3>Reference pattern to validate</h3><div class="architecture-flow" role="list" aria-label="Reference security telemetry flow"><div role="listitem">Recurrence + log query (Sentinel / Defender)</div><span class="architecture-arrow" aria-hidden="true">&rarr;</span><div role="listitem">Stateful For each row</div><span class="architecture-arrow" aria-hidden="true">&rarr;</span><div role="listitem">Send event to Event Hubs</div><span class="architecture-arrow" aria-hidden="true">&rarr;</span><div role="listitem">Independent consumers / destinations</div></div><p>This is a scenario reference, not a deployed or validated integration in this lab.</p></article>
      <article class="card"><h3>Lab producer module</h3><div class="architecture-flow" role="list" aria-label="Synthetic lab producer flow"><div role="listitem">HTTP trigger + synthetic query rows</div><span class="architecture-arrow" aria-hidden="true">&rarr;</span><div role="listitem">Per-row, chunked or stateless-child send</div><span class="architecture-arrow" aria-hidden="true">&rarr;</span><div role="listitem">Event Hubs producer-out</div><span class="architecture-arrow" aria-hidden="true">&rarr;</span><div role="listitem">Verified rows + delivery count</div></div><p>Isolated approximation, not the same workflow: it keeps the stateful For each → Send event loop, but an HTTP trigger replaces Recurrence and a synthetic Select replaces Run query and list results. Validate trigger and query overhead separately; no Sentinel connection or end-to-end raw-data delivery is tested.</p></article>
      <article class="card"><h3>Secondary: receiver module</h3><div class="architecture-flow" role="list" aria-label="Synthetic lab receiver flow"><div role="listitem">Synthetic sender</div><span class="architecture-arrow" aria-hidden="true">&rarr;</span><div role="listitem">Event Hubs</div><span class="architecture-arrow" aria-hidden="true">&rarr;</span><div role="listitem">Logic Apps Standard receives events</div><span class="architecture-arrow" aria-hidden="true">&rarr;</span><div role="listitem">Verified test result</div></div><p>Opposite direction to the reference. Use it for downstream consumer and trigger-grouping questions.</p></article>
    </div></section>
    <details class="secondary-panel"><summary>Architecture alternatives / secondary design review</summary><p><strong>Raw landing:</strong> evaluate Event Hubs Capture. <strong>SOC access:</strong> consider delegated queries or independent consumers. <strong>Raw stream distribution:</strong> evaluate independent Event Hubs consumers. <strong>Workflow processing:</strong> justify durability and measure overhead. These are design options, not the topology deployed by this lab.</p></details>
    <section class="card" aria-labelledby="architecture-title"><h2 id="architecture-title">Select a need</h2><p>Candidates to evaluate, not automatic recommendations.</p>
    <div class="architecture-options" role="group" aria-label="Architecture requirement">${architecturePaths.map(path => `<button data-architecture="${path.id}" aria-pressed="${path.id === selected}">${e(path.title)}</button>`).join('')}</div>
    <div id="architecture-detail" class="architecture-detail" aria-live="polite">${renderArchitecturePath(selected)}</div></section>
    <details class="secondary-panel"><summary>Evidence pack &amp; platform data to request</summary><ul><li><strong>Evidence pack:</strong> tested variant/configuration, TestId, verified events, failures, actual batch sizes, UTC experiment and idle-baseline windows, raw/adjusted storage metrics, CPU/memory, confounders and limitations.</li><li><strong>Data-request list:</strong> event volumes and bursts, payload sizes, workflow definitions and trigger grouping, history retention, plan SKU/workers, Storage service/API activity and Logic Apps/Storage cost breakdown.</li><li><strong>Follow-up:</strong> compare the measured mechanisms with platform requirements; assign owners for retention, sizing and representative-load validation. Metrics alone are not a monetary saving.</li></ul></details>
    <div class="home-actions"><button class="primary" data-stage="event">Try one event &rarr;</button><button data-stage="prepare">Set up live tests</button><button data-page="decision">Record your choice</button></div>
    <details class="secondary-panel"><summary>Coverage and production follow-up</summary>${renderScope()}</details>
    <details class="secondary-panel"><summary>Pattern video and design references</summary><p>Kent Weare's <a href="https://youtu.be/ivDRxomVD94?t=158" target="_blank" rel="noopener">stateful / stateless pattern</a> motivates hybrid coordination, not a universal performance result. A parent needs a durable requirement; it does not make child checkpoints durable.</p><ul><li><a href="https://learn.microsoft.com/azure/event-hubs/event-hubs-capture-overview" target="_blank" rel="noopener">Event Hubs Capture</a></li><li><a href="https://learn.microsoft.com/azure/event-hubs/event-hubs-features" target="_blank" rel="noopener">Event Hubs consumers and retention</a></li><li><a href="https://learn.microsoft.com/azure/lighthouse/overview" target="_blank" rel="noopener">Delegated access</a></li><li><a href="https://learn.microsoft.com/azure/logic-apps/single-tenant-overview-compare" target="_blank" rel="noopener">Workflow types</a></li></ul></details>`;
}

export function renderScope() {
  return `<section class="handbook-section"><h2>Know what is tested and what remains</h2><div class="decision-grid">
    <section class="card"><span class="coverage-label">Live exercises available</span><h3>Core comparisons</h3><p>Thirteen workflows cover transformation correctness, persistence boundaries, direct versus hybrid calls, action granularity, trigger grouping, explicit failure propagation, and controlled storage measurement.</p><p>Only your recorded live results support verification. Browser diagrams are illustrations, not evidence.</p></section>
    <section class="card"><span class="coverage-label">Design review / not executed</span><h3>Production readiness</h3><ul><li>Managed identities, least privilege, secret removal, private networking.</li><li>History retention and plan sizing: separate controlled experiments, not automated comparisons here.</li><li>Telemetry sampling, payload/memory limits, backpressure, downstream throttling, duplicate protection, monitoring and rollback.</li></ul><p>Lab uses managed identity for Event Hubs but retains a shared-key storage connection and public endpoints. Do not treat it as a production template.</p></section>
    <section class="card"><span class="coverage-label">Optional live extensions / not included</span><h3>Architecture alternatives</h3><p>Separately implement Capture/raw landing or authorized independent destination consumers. Verify event identity, access isolation, retained counts, lag, recovery, and cost for each path.</p><p>Consumer groups alone do not provide authorization isolation or fixed total cost.</p></section>
    <section class="card"><span class="coverage-label">Not covered / separate test plan</span><h3>Load, outages and real delivery</h3><p>Use approved representative payloads and bursts; measure p95 latency, errors, memory and storage throttling. Controlled interruption tests need defined recovery and duplicate criteria.</p><p>No real Sentinel delivery, host-outage recovery, exactly-once guarantee, or fixed saving is established here.</p></section>
    </div></section>`;
}

const experiments = {
  prepare: ['Is the environment ready for a safe live test?', 'Offline contracts pass, but deployment alone does not establish processing.', 'Validate sources and assigned Azure context; obtain approval before billable deployment.', 'Offline PASS plus separate live runtime verification; record any deployment blockers.'],
  event: ['What event contract must every design preserve?', 'Identity remains stable; missing severity becomes INFO, HIGH gets priority routing.', 'Inspect input and expected output in the simulator, then use the live comparisons.', 'Simulation is illustrative. Later live output checks establish identity, severity and routing correctness.'],
  stateful: ['What does a durable baseline return and record?', 'The mapping succeeds and durable action history is available.', 'Run the stateful scenario and inspect a matching run.', 'VerifiedEvents, failures, TestId and parent/action history; not a crash-recovery test.'],
  stateless: ['Can the same mapping run without durable internal checkpoints?', 'Correct event values match while default durable child action history is absent.', 'Run the same event count; compare output values and available telemetry.', 'Verified events and history boundary. Error scopes differ, so this is not a kind-only benchmark.'],
  hybrid: ['Is durable coordination justified, and where does it stop?', 'Parent records the child result; child internals remain stateless. Parent adds a separate run.', 'Compare direct stateless and hybrid at equal event counts. Inspect invocation and execute defined failure checks.', 'Verified results, parent/child runs and HTTP 502 propagation. Identify retry owner; pure replay is not outage recovery.'],
  batch: ['Does batch size differ from mapping granularity?', 'Equal batches can use different action counts while producing the same logical event values.', 'Compare ForEach and Select at equal event count and batch size, including a partial batch.', 'Verified events and action/run counts. Different response shapes confound overhead comparisons.'],
  'batch-child': ['Does adding a durable parent improve a requirement or only add work?', 'Direct stateless and hybrid share mapping; hybrid adds a parent per batch.', 'Compare both routes at equal sizes. Record why a parent is or is not needed.', 'Verified values and separate parent/child counts; benchmark overhead only with matching measurement windows.'],
  eventhubs: ['How does Split On change the received-event run boundary?', 'Split On expands events; batch mode keeps actual received grouping, not a promised sender grouping.', 'Run each stateful consumer separately after backlog drains; verify fresh identities.', 'Actual VerifiedRuns, ObservedBatchSizes, event counts and lag. This does not validate raw distribution architecture.'],
  producer: ['Does per-row sending inside a stateful For each drive storage activity per event?', 'Per-row stateful sends persist every iteration; chunked sends and a stateless sender persist fewer actions.', 'Run per-row, chunked and hybrid producers with equal rows; measure each in a baseline-matched window with producer delivery.', 'Verified rows, SendActions, producer IncomingMessages and adjusted storage per row. Synthetic Select replaces the log query; no Sentinel connection.'],
  measure: ['Did a design change measured overhead per completed event?', 'Results may differ; idle activity and workload shape can dominate a tiny transformation.', 'Capture matching idle baseline, isolated repeated workloads and aligned completed UTC windows.', 'Raw/adjusted per-service storage metrics per verified event, CPU/memory, confounders and noise; not a complete bill.'],
  conclude: ['What architecture recommendation does the evidence support?', 'A conditional decision is stronger than declaring one workflow universally best.', 'Complete the worksheet, label claims, name operational owners and agree resource handoff or cleanup.', 'Sanitized decision record with evidence, unknowns, rollback and production-validation criteria.'],
};

export const scenarioGoals = {
  prepare: 'Use an approved lab for real tests, then capture the first TestId/UTC evidence window before deeper comparisons.',
  event: 'Follow one security event: preserve its identity, normalize severity, and add a routing label. No Sentinel delivery.',
  stateful: 'See what is persisted when every security event starts a durable workflow.',
  stateless: 'Check the same output without durable internal action checkpoints by default.',
  hybrid: 'Keep coordination durable only where needed; the short-lived child remains stateless.',
  batch: 'Reduce per-event action overhead: compare ForEach and Select using the same batches.',
  'batch-child': 'Optional deeper comparison: does a durable parent add value to batched stateless processing?',
  eventhubs: 'Check whether Split On creates unnecessary per-event runs. Observe actual receiver grouping, not sender batch assumptions.',
  producer: 'Reproduce the reference producer shape: query rows, For each row, send to Event Hubs. Compare per-row, chunked and stateless-sender variants.',
  measure: 'Test the core issue directly: compare storage activity per verified event. Fewer actions alone do not prove a lower bill.',
  conclude: 'Prepare an evidence pack, a platform data-request list and a conditional workflow recommendation. Keep architecture alternatives separate from tested results.',
};

export function renderExperiment(stageId) {
  const values = experiments[stageId];
  if (!values) throw new RangeError('Unknown experiment stage.');
  return `<section class="experiment-brief card" aria-label="Experiment objective"><h2>Question to evidence</h2><dl>${['Question', 'Prediction to challenge', 'Experiment', 'Evidence and limits'].map((label, index) => `<div><dt>${label}</dt><dd>${e(values[index])}</dd></div>`).join('')}</dl><div class="home-actions"><button data-page="mission">Architecture context</button><button data-page="decision">Record prediction / evidence</button></div></section>`;
}

export function renderDecision(draft, { focused = false } = {}) {
  const clean = parseDecisionDraft(draft);
  const core = [
    ['placement', '1. What needs to move?', 'Raw landing, SOC query access, independent streams, or selected workflow events?'],
    ['design', '2. Which workflow fits?', 'Stateful, stateless or hybrid; batch size; reason for any durable parent.'],
    ['evidence', '3. What did you verify?', 'TestId, verified events, failures and measured overhead. Separate observations from predictions.'],
    ['next', '4. Recommendation and follow-up data', 'Conditional choice, failure/retry owner, missing platform data and next controlled test. Request volumes, payload sizes, workflow definitions, retention, plan sizing and cost breakdown.'],
  ];
  const field = ([id, title, help]) => `<label for="decision-${id}"><strong>${e(title)}</strong><span id="decision-help-${id}">${e(help)}</span><textarea id="decision-${id}" data-decision-field="${id}" maxlength="10000" rows="3" aria-describedby="decision-help-${id}">${e(clean[id] || '')}</textarea></label>`;
  return `<header class="handbook-heading"><span class="eyebrow">Lab worksheet</span><h1>Record your decision</h1><p class="lead">Four answers: what moves, which design, what evidence, what next.</p></header>
    <p class="notice">Browser-local, unencrypted draft. Use synthetic data only; do not enter real telemetry, credentials or private evidence. Nothing is uploaded.</p>
    <form id="decision-form" class="decision-form">${core.map(field).join('')}<details class="secondary-panel" id="decision-advanced"><summary>Requirements, predictions and operational detail</summary>${decisionFields.filter(([id]) => !core.some(([key]) => key === id)).map(field).join('')}</details></form>
    <p id="decision-status" role="status">Draft, not runtime verification. Review before sharing.</p>
    <div class="home-actions"><button class="primary" data-download-decision>Download decision (.md)</button><button data-copy-decision>Copy Markdown</button><button data-clear-decision>Clear worksheet</button></div>
    <details id="decision-preview"><summary>Preview Markdown / manual copy if downloads are blocked</summary><label for="decision-markdown">Sanitized draft for review and manual copying</label><textarea id="decision-markdown" readonly rows="12">${e(decisionMarkdown(clean))}</textarea></details>
    <details class="secondary-panel"><summary>Before recommending production</summary><ul><li>Justify placement and any durable parent with an actual requirement.</li><li>Verify representative load, recovery, authorization and duplicate protection; name owners and acceptance criteria.</li><li>Agree rollback and resource ownership or cleanup.</li></ul></details>${focused ? '' : '<div class="home-actions"><button data-page="mission">Review data paths</button><button data-stage="conclude">Cleanup or handoff &rarr;</button></div>'}`;
}
