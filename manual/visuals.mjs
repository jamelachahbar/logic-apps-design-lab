import { escapeHtml } from './data.mjs';

const icons = {
  event: '<path d="M5 4h10l4 4v12H5zM14 4v5h5M8 13h8M8 16h6"/>',
  transform: '<path d="M4 7h12l-3-3m3 3-3 3M20 17H8l3-3m-3 3 3 3"/>',
  storage: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 4 16 4 16 0V5M4 12c0 4 16 4 16 0"/>',
  app: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M8 14l-2 2 2 2m8-4 2 2-2 2"/>',
  cloud: '<path d="M7 18a5 5 0 0 1-1-10 7 7 0 0 1 13 1 5 5 0 0 1-1 9z"/>',
  chart: '<path d="M4 3v17h17M8 16v-5m5 5V6m5 10V9"/>',
  send: '<path d="m3 4 18 8-18 8 4-8zM7 12h14"/>',
};
const icon = name => name === 'app'
  ? '<img src="./logic-apps.svg" alt="" aria-hidden="true" width="24" height="24">'
  : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">${icons[name] || icons.app}</svg>`;
const e = escapeHtml;

export function transformDemoEvent(event) {
  const severity = (event.severity ?? 'info').toUpperCase();
  return { ...event, severity, routedTo: severity === 'HIGH' ? 'sentinel-priority' : 'sentinel-default' };
}

export function batchModel(events, batchSize, pattern) {
  if (!Number.isInteger(events) || !Number.isInteger(batchSize) || events < 1 || batchSize < 1) throw new RangeError('Event count and batch size must be positive integers.');
  if (!['foreach', 'select', 'stateless', 'hybrid', 'spliton', 'received'].includes(pattern)) throw new Error('Unknown batch pattern.');
  const groups = [];
  const size = pattern === 'spliton' ? 1 : batchSize;
  for (let offset = 0; offset < events; offset += size) groups.push(Math.min(size, events - offset));
  const childRuns = pattern === 'hybrid' ? groups.length : 0;
  return {
    groups,
    directRuns: groups.length,
    childRuns,
    totalRuns: groups.length + childRuns,
    mappingActions: pattern === 'foreach' ? events * 2 : pattern === 'spliton' || pattern === 'received' ? null : groups.length,
  };
}

export function measurementModel(raw, idle, idleMinutes, experimentMinutes, verifiedEvents) {
  if (![raw, idle, idleMinutes, experimentMinutes, verifiedEvents].every(Number.isFinite) || raw < 0 || idle < 0 || idleMinutes <= 0 || experimentMinutes <= 0 || verifiedEvents <= 0) throw new RangeError('Use nonnegative counts, positive durations, and a positive verified event count.');
  const expectedIdle = idle * experimentMinutes / idleMinutes;
  const adjusted = raw - expectedIdle;
  return { expectedIdle, adjusted, perEvent: adjusted / verifiedEvents };
}

const paths = {
  stateful: {
    label: 'Stateful', workflow: 'wf-perevent-stateful',
    boundary: 'One stateful run. Processing and durable history share a boundary.',
    nodes: [
      ['input', 'HTTP event', 'One input', 'event', 'caller', 'Receive the synthetic event. Its identity must survive every transformation.', 'input'],
      ['normalize', 'Normalize', 'Compose', 'transform', 'durable', 'Uppercase severity; default a missing or null severity to INFO. This action belongs to the durable workflow.', 'normalized'],
      ['enrich', 'Enrich', 'Compose', 'transform', 'durable', 'Add routedTo. HIGH receives sentinel-priority; all other severities receive sentinel-default.', 'enriched'],
      ['response', 'Response', 'HTTP response', 'send', 'durable', 'Return processed=1 and the transformed events array. Durable action history can be inspected in Azure.', 'enriched'],
    ],
  },
  stateless: {
    label: 'Stateless', workflow: 'wf-perevent-stateless',
    boundary: 'One stateless run. Try / Catch / Finally wraps the in-memory transformation.',
    nodes: [
      ['input', 'HTTP event', 'One input', 'event', 'caller', 'The same input and expected transformed event as the stateful route.', 'input'],
      ['normalize', 'Normalize', 'Inside Try', 'transform', 'memory', 'The same Compose normalization executes in memory. Stateless debugging is off in this lab.', 'normalized'],
      ['enrich', 'Enrich', 'Inside Try', 'transform', 'memory', 'The same routing rule executes in memory. Parent orchestration does not make these internal steps durable.', 'enriched'],
      ['response', 'Response', 'Inside Finally', 'send', 'memory', 'Return success, processed, events, error, and testId. A transformation error is captured by Catch and returns HTTP 422.', 'enriched'],
    ],
  },
  hybrid: {
    label: 'Hybrid', workflow: 'wf-perevent-hybrid',
    boundary: 'Two runs: one durable parent plus one stateless child. Only parent orchestration is durable.',
    nodes: [
      ['input', 'HTTP event', 'One input', 'event', 'caller', 'One HTTP event starts the stateful parent.', 'input'],
      ['invoke', 'Invoke child', 'Stateful parent', 'app', 'durable', 'Workflow Operations invokes wf-perevent-stateless inside the same app. The parent waits for its response; invocation retries are disabled.', 'input'],
      ['normalize', 'Normalize', 'Stateless child', 'transform', 'memory', 'Inside the child Try scope, normalize severity. Child internal action checkpoints are not persisted durably.', 'normalized'],
      ['enrich', 'Enrich', 'Stateless child', 'transform', 'memory', 'The child adds the routing label and returns its summary. This is a separate child run, not an inline durable parent action.', 'enriched'],
      ['response', 'Return summary', 'Stateful parent', 'send', 'durable', 'The parent returns the child result. Invocation failure or timeout follows Failure_response and returns explicit HTTP 502.', 'enriched'],
    ],
  },
};

const resources = [
  { id: 'app', icon: 'app', label: 'Logic App', sub: '13 workflow variants', title: 'The application boundary', detail: 'One Logic Apps Standard app contains all 13 workflows. Open its Workflows list to inspect definitions. Parent/child calls stay within this app.', point: 'App > Workflows > select a workflow' },
  { id: 'plan', icon: 'cloud', label: 'WS1 plan', sub: 'Shared compute', title: 'Compute keeps billing while provisioned', detail: 'The Workflow Standard plan provides shared compute. Fewer actions or runs do not automatically reduce the fixed provisioned plan cost.', point: 'Resource group > App Service plan > Metrics' },
  { id: 'storage', icon: 'storage', label: 'Storage', sub: 'Runtime + history', title: 'Durability has a storage boundary', detail: 'Stateful checkpoints and host background activity use storage. Transactions span Blob, Table, Queue, and File. One action is not one storage transaction.', point: 'Storage account > Metrics / Logs' },
  { id: 'eventhubs', icon: 'event', label: 'Event Hubs', sub: '2 consumer groups', title: 'Independent receivers, shared source', detail: 'Split On and batch use separate consumer groups. Each can read retained history. Leave both disabled outside the ingestion experiment.', point: 'Event Hubs namespace > sec-telemetry > Consumer groups' },
  { id: 'telemetry', icon: 'chart', label: 'Observability', sub: 'Insights + logs', title: 'Telemetry is not durable run history', detail: 'Application Insights and Log Analytics expose traces and logs. Ingestion can lag. Diagnostic collection also contributes cost.', point: 'Application Insights / Log Analytics > Logs' },
];

export function createExplorer(stageId) {
  const kind = ['prepare', 'conclude'].includes(stageId) ? 'resources'
    : stageId === 'producer' ? 'producer'
    : ['batch', 'batch-child', 'eventhubs'].includes(stageId) ? 'batch'
      : stageId === 'measure' ? 'measure' : 'trace';
  return {
    kind, route: stageId === 'hybrid' ? 'hybrid' : stageId === 'stateless' ? 'stateless' : 'stateful',
    node: 0, playing: false, scenario: 'success', severity: 'high', resource: 'app',
    pattern: stageId === 'eventhubs' ? 'spliton' : stageId === 'batch-child' ? 'hybrid' : 'foreach',
    events: stageId === 'eventhubs' ? 20 : 7, batchSize: stageId === 'eventhubs' ? 10 : 3,
    raw: 5200, idle: 12000, idleMinutes: 60, experimentMinutes: 10, verifiedEvents: 1000,
  };
}

function choices(options, key, current, label) {
  return `<div class="segmented" role="group" aria-label="${e(label)}">${options.map(([value, name]) =>
    `<button data-explorer-choice="${key}" data-value="${value}" aria-pressed="${value === current}">${e(name)}</button>`).join('')}</div>`;
}

function header(kicker, title, description) {
  return `<div class="explorer-heading"><div><span class="eyebrow">${e(kicker)}</span><h2 id="explorer-title" tabindex="-1">${e(title)}</h2><p>${e(description)}</p></div><span class="demo-label"><span aria-hidden="true"></span>Illustration / not live Azure</span></div>`;
}

export function simulationModel(state) {
  if (!['trace', 'batch'].includes(state.kind)) throw new Error('This explorer has no execution simulation.');
  return state.kind === 'trace' ? traceSimulation(state) : batchSimulation(state);
}

function traceSimulation(state) {
  const path = paths[state.route];
  const input = { seq: 3, testId: 'visual-demo', source: 'synthetic-lab', entity: 'host-3' };
  if (state.severity !== 'missing') input.severity = state.severity;
  const failure = state.scenario === 'failure';
  if (failure) input.severity = 42;
  const normalized = failure ? input : { ...input, severity: (input.severity ?? 'info').toUpperCase() };
  const transformed = failure ? input : transformDemoEvent(input);
  const payloads = { input, normalized, enriched: transformed };
  let nodes = path.nodes.map(([id, label, caption, symbol, mode, detail, output]) => ({
    id, label, caption, symbol, mode, detail, payload: payloads[output],
  }));
  const childError = { statusCode: 422, body: { success: false, processed: 0, events: [], error: [{ name: 'Normalize', status: 'Failed' }], testId: input.testId } };
  if (failure) {
    const normalize = nodes.find(node => node.id === 'normalize');
    normalize.failed = true;
    normalize.detail = 'A numeric severity makes toUpper fail. Enrich cannot run. Error text and response excerpts here are illustrative, not captured Azure diagnostics.';
    normalize.payload = { action: 'Normalize', status: 'Failed', input };
    nodes.find(node => node.id === 'enrich').skipped = true;
    if (state.route === 'stateful') {
      nodes.find(node => node.id === 'response').skipped = true;
    } else {
      nodes = [
        ...nodes.filter(node => node.id !== 'response'),
        { id: 'catch', label: 'Catch', caption: 'Stateless scope', symbol: 'transform', mode: 'memory', detail: 'Catch captures result(Try). The failed Normalize and skipped Enrich do not produce a transformed event.', payload: childError.body.error },
        { id: 'child-response', label: 'Return 422', caption: 'Finally / Response', symbol: 'send', mode: 'memory', detail: 'Finally returns success=false, processed=0, an empty events array, and failure details.', payload: childError },
      ];
      if (state.route === 'hybrid') {
        nodes.push(
          { id: 'response', label: 'Response', caption: 'Parent success path', symbol: 'send', mode: 'durable', detail: 'The normal parent Response is skipped on invocation failure.', skipped: true },
          { id: 'failure-response', label: 'Return 502', caption: 'Parent failure path', symbol: 'send', mode: 'durable', detail: 'Invoke_transform fails. Failure_response returns explicit HTTP 502; automatic invocation retries are disabled.', payload: { statusCode: 502, body: { success: false, error: 'Stateless transformation failed', childResponse: childError.body, testId: input.testId } } },
        );
      }
    }
  } else {
    nodes.at(-1).payload = { statusCode: 200, body: { ...(state.route === 'stateful' ? {} : { success: true, error: null, testId: input.testId }), processed: 1, events: [transformed] } };
  }
  const steps = nodes.filter(node => !node.skipped);
  const current = steps[state.node];
  if (!current) throw new RangeError('Invalid simulation step.');
  const complete = state.node === steps.length - 1;
  const errorReached = failure && state.node >= steps.findIndex(node => node.failed);
  const statuses = nodes.map(node => {
    const position = steps.indexOf(node);
    if (node.skipped) return errorReached && (node.id !== 'response' || complete) ? 'Skipped' : 'Pending';
    if (position > state.node) return 'Pending';
    if (node.failed) return 'Failed';
    if (node.id === 'invoke' && failure && state.node >= steps.findIndex(step => step.id === 'child-response')) return 'Failed';
    if (node.id === 'invoke' && !complete) return 'Waiting';
    return position === state.node && !complete ? 'Active' : 'Succeeded';
  });
  return {
    nodes, steps, current, statuses, complete, workflow: path.workflow, boundary: path.boundary,
    outcome: complete ? failure ? state.route === 'hybrid' ? 'HTTP 502 / parent failure response' : state.route === 'stateless' ? 'HTTP 422 / handled transformation error' : 'Workflow failed / no lab-defined HTTP response' : 'HTTP 200 / event transformed' : current.detail,
    failed: complete && failure,
  };
}

function batchSimulation(state) {
  const model = batchModel(state.events, state.batchSize, state.pattern);
  const eventHub = ['spliton', 'received'].includes(state.pattern);
  const hybrid = state.pattern === 'hybrid';
  const mode = state.pattern === 'stateless' ? 'memory' : 'durable';
  const nodes = [
    { id: 'input', label: 'Input events', caption: eventHub ? 'Received events' : 'HTTP caller', symbol: 'event', mode: 'caller' },
    { id: 'group', label: eventHub ? 'Trigger boundary' : 'Group requests', caption: eventHub ? 'Assumed grouping' : 'Batch size', symbol: 'event', mode: 'caller' },
    { id: 'map', label: hybrid ? 'Invoke child' : state.pattern === 'foreach' ? 'ForEach' : state.pattern === 'spliton' ? 'Process event' : 'Process batch', caption: hybrid ? 'Stateful parent waits' : 'Mapping phase', symbol: hybrid ? 'app' : 'transform', mode },
    ...(hybrid ? [{ id: 'child', label: 'Select', caption: 'Stateless child', symbol: 'transform', mode: 'memory' }] : []),
    { id: 'return', label: eventHub ? 'Record summary' : 'Return result', caption: eventHub ? 'Not an HTTP response' : 'Response', symbol: 'send', mode },
  ];
  const steps = [
    { id: 'input', label: `${state.events} synthetic events`, detail: 'These counts are simulated. No events are sent to Azure.', payload: { events: state.events }, run: -1, completedEvents: 0 },
    { id: 'group', label: `${model.directRuns} ${eventHub ? 'trigger runs' : 'HTTP requests'}`, detail: eventHub ? 'Split On creates one run per received event; keeping the array uses the hypothetical grouping supplied above. Actual receiver grouping can differ.' : 'The final request can contain fewer events than the configured batch size.', payload: { groups: model.groups }, run: -1, completedEvents: 0 },
  ];
  let completedEvents = 0;
  for (const [run, count] of model.groups.entries()) {
    const detail = state.pattern === 'foreach' ? `This batch executes ${count * 2} inner Compose actions for ${count} events. ForEach allows up to 20 concurrent iterations; this animation does not model their timing.`
      : hybrid ? 'The parent invokes a separate stateless child and waits. The child maps the entire batch with Select.'
        : state.pattern === 'spliton' ? 'Decode and transform one received event in a stateful run.'
          : `Process all ${count} events in this run. Select maps an array; it does not skip per-item work.`;
    steps.push({ id: 'map', label: `Run ${run + 1}: ${hybrid ? 'invoke child' : 'process events'}`, detail, payload: { run: run + 1, events: count }, run, completedEvents });
    if (hybrid) steps.push({ id: 'child', label: `Run ${run + 1}: child Select`, detail: 'One separate stateless child run maps this batch. The parent does not persist the internal child checkpoints.', payload: { parentRun: run + 1, childRun: run + 1, events: count }, run, completedEvents });
    completedEvents += count;
    steps.push({ id: 'return', label: `Run ${run + 1}: ${eventHub ? 'summary recorded' : 'result returned'}`, detail: eventHub ? 'The workflow records a summary; the Event Hubs trigger does not send an HTTP response.' : 'The simulated batch has returned. ForEach diagnostics and Select event arrays have different response shapes.', payload: { run: run + 1, processed: count, simulatedCompletedEvents: completedEvents }, run, completedEvents });
  }
  steps.push({ id: 'return', label: 'All simulated runs complete', detail: 'Run counts are not storage transactions or monetary cost. Use the real scripts and verified event identities for evidence.', run: model.groups.length - 1, completedEvents, payload: { simulatedCompletedEvents: completedEvents, parentOrDirectRuns: model.directRuns, childRuns: model.childRuns, totalRuns: model.totalRuns } });
  const current = steps[state.node];
  if (!current) throw new RangeError('Invalid simulation step.');
  const complete = state.node === steps.length - 1;
  const active = nodes.findIndex(node => node.id === current.id);
  return {
    nodes, steps, current, complete, failed: false,
    statuses: nodes.map((_, index) => complete || index < active ? 'Succeeded' : index === active ? 'Active' : 'Pending'),
    workflow: eventHub ? 'Event Hubs / hypothetical received grouping' : `HTTP batches / ${state.pattern}`,
    boundary: 'Illustrative schedule only: batches are shown in sequence for learning, not as a claim about Azure concurrency, timing, or delivery guarantees.',
    outcome: complete ? `${state.events} simulated events completed / ${model.totalRuns} total workflow runs` : current.detail,
  };
}

function simulationFlow(state, model) {
  return `<div class="flow-canvas"><div class="flow-label"><code>${e(model.workflow)}</code><span>Illustrative execution / click an available phase to inspect</span></div>
    <div class="flow-track ${state.playing ? 'is-playing' : ''}" style="--node-count:${model.nodes.length}">${model.nodes.map((node, index) => {
      const step = model.steps.indexOf(node) >= 0 ? model.steps.indexOf(node) : model.steps.findIndex(item => item.id === node.id);
      const active = node.id === model.current.id;
      const status = model.statuses[index];
      const next = model.nodes[index + 1];
      let connector = '';
      if (next) {
        const nextStatus = model.statuses[index + 1];
        const skipped = node.skipped || next.skipped;
        const connection = skipped ? 'skipped'
          : status === 'Failed' || nextStatus === 'Failed' ? 'failed'
            : !model.complete && (active || next.id === model.current.id || nextStatus === 'Waiting') ? 'active'
              : status === 'Succeeded' && nextStatus === 'Succeeded' ? 'complete' : 'pending';
        connector = `<span class="flow-connector is-${connection}" data-connector-from="${e(node.id)}" data-connector-to="${e(next.id)}" aria-hidden="true"><svg viewBox="0 0 44 32" fill="none" focusable="false"><path d="M3 16H38M29 7L38 16L29 25"/></svg>${active && state.playing && !model.complete && connection === 'active' ? '<span class="flow-packet"></span>' : ''}</span>`;
      }
      return `<button class="flow-node ${node.mode} ${active ? 'is-active' : ''} ${status === 'Succeeded' ? 'is-traced' : ''} ${status === 'Failed' ? 'is-failed' : ''} ${status === 'Skipped' ? 'is-skipped' : ''} ${status === 'Pending' ? 'is-pending' : ''} ${status === 'Waiting' ? 'is-waiting' : ''}" ${step < 0 ? 'disabled' : `data-explorer-node="${step}"`} aria-pressed="${active}" aria-label="Inspect ${e(node.label)} (${e(node.caption)}): ${status}"><span class="node-header"><span class="node-icon">${icon(node.symbol)}</span><span class="node-caption"><strong>${e(node.label)}</strong><small>${e(node.caption)}</small></span></span><span class="node-footer"><span class="node-status">${e(status)}</span><span>${node.mode === 'memory' ? 'In memory' : node.mode === 'durable' ? 'Durable' : 'Input'}</span></span><span class="node-order">${String(index + 1).padStart(2, '0')}</span></button>${connector}`;
    }).join('')}</div>
    <div class="flow-legend"><span class="durable-key">Durable workflow action</span><span class="memory-key">In-memory action</span><span>Statuses describe this simulation only</span></div>
    <div class="simulation-legend" aria-label="Simulation highlighting"><span class="active-key">Blue: current step / flow</span><span class="complete-key">Green: completed</span><span class="failed-key">Red: failed</span><span>Dashed links: skipped branch</span></div>
  </div>`;
}

function simulationControls(state, model) {
  return `<div class="simulation-controls">
    <div class="simulation-buttons"><button class="primary" data-simulation-action="play" aria-pressed="${state.playing}">${state.playing ? 'Pause' : model.complete ? 'Replay simulation' : state.node === 0 ? 'Run simulation' : 'Resume simulation'}</button><button data-simulation-action="next" ${model.complete ? 'disabled' : ''}>Next step &rarr;</button><button data-simulation-action="restart">Reset</button></div>
    <progress class="simulation-progress" aria-label="Simulation progress" max="${model.steps.length - 1}" value="${state.node}"></progress>
    <span class="simulation-status" role="status" aria-live="polite">${state.playing ? 'Playing' : model.complete ? 'Complete' : state.node === 0 ? 'Ready' : 'Paused'} / Step ${state.node + 1} of ${model.steps.length} / ${e(model.current.label)}</span>
  </div>`;
}

function simulationInspector(state, model) {
  const recent = model.steps.slice(0, state.node + 1).slice(-6);
  return `<div class="simulation-outcome ${model.failed ? 'is-error' : ''}"><strong>${model.complete ? 'Simulated outcome' : 'What is happening'}</strong><p>${e(model.outcome)}</p></div>
    <div class="inspector"><div class="inspector-explanation"><span class="eyebrow">Selected / ${e(model.current.caption || 'Simulation phase')}</span><h3>${e(model.current.label)}</h3><p>${e(model.current.detail)}</p><div class="boundary-pill">${e(model.boundary)}</div></div><div class="payload"><span class="payload-label">Illustrative payload / response excerpt</span><pre>${e(JSON.stringify(model.current.payload, null, 2))}</pre></div></div>
    <details class="simulation-log"><summary>Recent simulated steps / ${state.node + 1} visited</summary><ol start="${Math.max(1, state.node - 4)}">${recent.map(step => `<li><strong>${e(step.label)}</strong><span>${step.failed ? 'Failed' : step.id === 'invoke' && model.statuses[model.nodes.findIndex(node => node.id === 'invoke')] === 'Waiting' ? 'Parent waiting for child' : 'Simulated phase'}</span></li>`).join('')}</ol><p class="fine">Last six steps shown. This is not Azure run history, timing, or proof of execution.</p></details>`;
}

function tracePayloadJourney(state, model) {
  const input = model.nodes.find(node => node.id === 'input').payload;
  const normalize = model.nodes.find(node => node.id === 'normalize');
  const enrich = model.nodes.find(node => node.id === 'enrich');
  const statusOf = node => model.statuses[model.nodes.indexOf(node)];
  const inputSeverity = Object.hasOwn(input, 'severity') ? JSON.stringify(input.severity) : 'field absent';
  return `${state.route === 'hybrid' ? `<section class="run-boundaries" aria-label="Separate parent and child run boundaries"><div class="parent-boundary"><strong>Stateful parent / separate durable run</strong><p>Invoke child &rarr; wait for its result &rarr; Response or Failure_response</p><div class="child-boundary"><strong>Stateless child / separate in-memory run</strong><p>Normalize &rarr; Enrich, with Try / Catch / Finally</p><span>In-app call and returned result. This nested view shows coordination, not inherited durability.</span></div></div></section>` : ''}
    <section class="payload-journey" aria-label="Illustrative field changes"><h3>Watch the fields change</h3><p class="fine">Illustration / not live output. Identity stays seq=${input.seq}, testId=${e(input.testId)}. Future outputs are predictions until their illustrated phase is reached.</p><div class="payload-stages">
      <div class="${model.current.id === 'input' ? 'current-payload' : ''}"><strong>Input</strong><span>severity</span><code>${e(inputSeverity)}</code><small>Routing field not added yet</small></div>
      <div class="${model.current.id === 'normalize' ? 'current-payload' : ''}"><strong>Normalize</strong><small>${e(statusOf(normalize))}${statusOf(normalize) === 'Pending' ? ' / predicted output' : ''}</small>${normalize.failed ? '<span>No output: numeric severity fails normalization.</span>' : `<span>severity</span><code class="${input.severity !== normalize.payload.severity ? 'changed-field' : ''}">${e(JSON.stringify(normalize.payload.severity))}</code><small>${Object.hasOwn(input, 'severity') ? 'Uppercase the supplied severity' : 'Missing field defaults to INFO'}</small>`}</div>
      <div class="${model.current.id === 'enrich' ? 'current-payload' : ''}"><strong>Enrich</strong><small>${e(statusOf(enrich))}${statusOf(enrich) === 'Pending' ? ' / predicted output' : ''}</small>${enrich.skipped ? '<span>No output: this action is skipped on the failure path.</span>' : `<span>routedTo / new field</span><code class="changed-field">${e(enrich.payload.routedTo)}</code><small>Returned label only; no Sentinel delivery</small>`}</div>
    </div></section>`;
}

function traceView(state) {
  const model = simulationModel(state);
  const severityHelp = state.scenario === 'failure'
    ? 'Transform error supplies numeric severity=42; severity selection is disabled.'
    : `Expected severity path: ${state.severity === 'missing' ? 'missing field (valid)' : e(state.severity)} &rarr; ${e(model.nodes.find(node => node.id === 'normalize').payload.severity)} &rarr; ${e(model.nodes.find(node => node.id === 'enrich').payload.routedTo)}. Changing severity restarts simulation.`;
  return `${header('01 / Interactive simulation', 'Follow the event. Watch the outcome.', 'Choose a design and scenario, then run, pause, replay, or step through the diagram.')}
    <div class="explorer-toolbar">${choices(Object.entries(paths).map(([id, path]) => [id, path.label]), 'route', state.route, 'Workflow design')}
      ${choices([['success', 'Success'], ['failure', 'Transform error']], 'scenario', state.scenario, 'Simulation scenario')}
      <label class="inline-field">Input severity<select data-explorer-input="severity" aria-describedby="severity-help" ${state.scenario === 'failure' ? 'disabled' : ''}><option value="high" ${state.severity === 'high' ? 'selected' : ''}>high</option><option value="info" ${state.severity === 'info' ? 'selected' : ''}>info</option><option value="missing" ${state.severity === 'missing' ? 'selected' : ''}>Missing field</option></select></label></div>
    ${simulationControls(state, model)}
    <div class="explorer-result"><p class="explorer-footnote" id="severity-help">${severityHelp}</p>${simulationFlow(state, model)}${tracePayloadJourney(state, model)}${simulationInspector(state, model)}</div>
    <p class="explorer-footnote">No workflow executes here. Transform error supplies numeric severity=42 to illustrate Normalize failure, skipped actions, and the defined error paths. Live Azure lab provides the scripts for real evidence.</p>`;
}

function resourceView(state) {
  const resource = resources.find(item => item.id === state.resource);
  return `${header('01 / Orient yourself', 'One app. A small ecosystem.', 'Click a resource to learn where it fits and where to find it in Azure.')}
    <div class="resource-canvas"><div class="resource-center">${icon('app')}<strong>Logic Apps Standard lab</strong><small>Shared host / synthetic security events</small></div>
      <div class="resource-grid">${resources.map(item => `<button class="resource-node ${item.id === state.resource ? 'is-active' : ''}" data-explorer-choice="resource" data-value="${item.id}" aria-pressed="${item.id === state.resource}">${icon(item.icon)}<strong>${e(item.label)}</strong><small>${e(item.sub)}</small></button>`).join('')}</div>
    </div><div class="resource-detail"><span class="eyebrow">Resource spotlight</span><h3>${e(resource.title)}</h3><p>${e(resource.detail)}</p><span class="portal-trail">${e(resource.point)}</span></div>
    <p class="explorer-footnote">Conceptual dependencies, not a network topology or a live resource inventory. Your resource names come from your own deployment outputs.</p>`;
}

function batchView(state, stageId) {
  const isEventHub = stageId === 'eventhubs';
  const options = isEventHub ? [['spliton', 'Split On'], ['received', 'Keep received batch']]
    : [['foreach', 'ForEach'], ['select', 'Select'], ['stateless', 'Stateless Select'], ['hybrid', 'Hybrid']];
  const model = batchModel(state.events, state.batchSize, state.pattern);
  const simulation = simulationModel(state);
  const firstTile = Math.max(0, Math.min(simulation.current.run - 9, model.groups.length - 20));
  const tiles = model.groups.slice(firstTile, firstTile + 20);
  return `${header('01 / Interactive simulation', isEventHub ? 'Watch received events become workflow runs.' : 'Watch a batch move through the design.', isEventHub ? 'Explore hypothetical receiver grouping. Sender burst size does not guarantee received batch size.' : 'Change event count and batch size, then run or step through the same work across implementations.')}
    <div class="explorer-toolbar">${choices(options, 'pattern', state.pattern, 'Processing pattern')}</div>
    <div class="batch-inputs">
      <label for="demo-events">Total events <output for="demo-events" aria-hidden="true">${state.events}</output><input id="demo-events" type="range" min="1" max="100" value="${state.events}" data-explorer-input="events"></label>
      <label for="demo-batch">${isEventHub ? 'Assumed received batch size' : 'Events per HTTP call'} <output for="demo-batch" aria-hidden="true">${state.batchSize}</output><input id="demo-batch" type="range" min="1" max="25" value="${state.batchSize}" data-explorer-input="batchSize"></label>
    </div>
    ${simulationControls(state, simulation)}
    <div class="explorer-result">${simulationFlow(state, simulation)}
    <div class="batch-canvas"><div class="flow-label"><span>${state.events} events <span aria-hidden="true">&rarr;</span> ${isEventHub ? 'receiver grouping' : 'HTTP grouping'} <span aria-hidden="true">&rarr;</span> runs</span><span>Runs ${firstTile + 1}&ndash;${firstTile + tiles.length} of ${model.groups.length}</span></div>
      <div class="run-tiles">${tiles.map((count, offset) => {
        const i = firstTile + offset;
        const done = simulation.complete || i < simulation.current.run || i === simulation.current.run && simulation.current.id === 'return';
        const active = i === simulation.current.run && !done;
        return `<div class="run-tile ${state.pattern === 'stateless' ? 'memory' : 'durable'} ${active ? 'is-active' : ''} ${done ? 'is-complete' : ''}"><small>${model.childRuns ? 'Parent' : 'Run'} ${String(i + 1).padStart(2, '0')} / ${done ? 'Complete' : active ? 'Processing' : 'Queued'}</small><div class="event-dots" aria-hidden="true">${Array.from({ length: Math.min(count, 12) }, () => '<i></i>').join('')}</div><strong>${count} ${count === 1 ? 'event' : 'events'}</strong>${count > 12 ? '<small>Dots abbreviated</small>' : ''}${model.childRuns ? '<span class="child-chip">+ 1 stateless child</span>' : ''}</div>`;
      }).join('')}</div>
      ${model.groups.length > 20 ? `<p class="fine">+ ${model.groups.length - 20} more runs. Totals below include them.</p>` : ''}
    </div>
    <p class="simulation-count">${simulation.current.completedEvents} / ${state.events} events completed in this simulation</p>
    ${simulationInspector(state, simulation)}</div>
    <div class="metric-strip">
      <div><strong>${model.directRuns}</strong><span>${model.childRuns ? 'Parent runs' : 'Direct workflow runs'}</span></div>
      <div><strong>${model.childRuns}</strong><span>Additional child runs</span></div>
      <div><strong>${model.totalRuns}</strong><span>Total workflow runs</span></div>
      <div><strong>${model.mappingActions === null ? 'Not priced' : model.mappingActions}</strong><span>${state.pattern === 'foreach' ? 'Inner Compose executions' : model.mappingActions === null ? 'Storage / monetary cost' : 'Select executions'}</span></div>
    </div>
    <p class="explorer-footnote">${isEventHub ? 'Assumption, not a prediction: the slider supplies hypothetical received grouping; real arrivals and partitions determine actual grouping. Both receivers are stateful. This is not a cost calculator.' : 'Arithmetic illustration: direct HTTP calls = ceiling(events / batch size). A hybrid adds one child run per parent. Mapping counts exclude control, response, and error-handling work; they are not storage transactions.'}</p>`;
}

function measureView(state) {
  const model = measurementModel(state.raw, state.idle, state.idleMinutes, state.experimentMinutes, state.verifiedEvents);
  const maximum = Math.max(state.raw, model.expectedIdle, 1);
  const fields = [['raw', 'Raw experiment transactions', 100, 10000, 100], ['idle', 'Idle baseline transactions', 0, 60000, 1000], ['idleMinutes', 'Baseline duration (minutes)', 10, 120, 10], ['experimentMinutes', 'Experiment duration (minutes)', 1, 30, 1], ['verifiedEvents', 'Verified completed events', 100, 2000, 100]];
  return `${header('01 / Understand the arithmetic', 'Subtract the idle work. Keep the noise.', 'These are editable example numbers, not measurements from your environment.')}
    <div class="measurement-playground"><div class="measurement-inputs">${fields.map(([key, label, min, max, step]) => `<label for="demo-${key}">${label}<output for="demo-${key}" aria-hidden="true">${state[key].toLocaleString('en-US')}</output><input id="demo-${key}" type="range" min="${min}" max="${max}" step="${step}" value="${state[key]}" data-explorer-input="${key}"></label>`).join('')}</div>
    <div class="measurement-chart"><div class="chart-row"><span>Raw experiment</span><div><i style="width:${state.raw / maximum * 100}%"></i></div><strong>${state.raw.toLocaleString('en-US')}</strong></div><div class="chart-row baseline-bar"><span>Expected idle</span><div><i style="width:${model.expectedIdle / maximum * 100}%"></i></div><strong>${model.expectedIdle.toLocaleString('en-US', { maximumFractionDigits: 1 })}</strong></div>
    <div class="formula">Expected idle = ${state.idle.toLocaleString('en-US')} &times; (${state.experimentMinutes} / ${state.idleMinutes})</div>
    <div class="adjusted-result ${model.adjusted <= 0 ? 'is-noise' : ''}"><span>Adjusted transactions</span><strong>${model.adjusted.toLocaleString('en-US', { maximumFractionDigits: 2 })}</strong><small>${model.perEvent.toFixed(3)} / verified event</small></div>
    <p class="measurement-note">${model.adjusted <= 0 ? 'At or below idle noise. Retain the negative or zero result; repeat with a stronger signal. Do not claim savings.' : 'An incremental operation estimate, not a monetary bill or per-workflow attribution. Repeat controlled experiments before drawing conclusions.'}</p></div></div>
    <p class="explorer-footnote">Plan compute, Event Hubs, telemetry, service/API pricing, and measurement confounders remain outside this arithmetic model.</p>`;
}

function producerView() {
  return `${header('Producer / browser walkthrough', 'Follow rows from query to Event Hubs', 'Compare send granularity, not ForEach versus Select transformation. These are predicted counts for the core exercise, not observed Azure results.')}
    <div class="exercise-brief"><p><strong>Same input for each variant:</strong> 150 synthetic rows, 50 per HTTP request, three parent runs. Chunked and hybrid variants use 25 rows per chunk: six chunks in total.</p>
    <div class="architecture-flow" role="list" aria-label="Producer data path"><div role="listitem">HTTP request</div><span aria-hidden="true">&rarr;</span><div role="listitem">Synthetic query rows</div><span aria-hidden="true">&rarr;</span><div role="listitem">Send variant</div><span aria-hidden="true">&rarr;</span><div role="listitem">Event Hubs producer-out</div></div></div>
    <div class="table-scroll"><table class="workflow-table"><caption>Predicted work for the same 150 rows</caption><thead><tr><th>Variant</th><th>Send actions</th><th>Workflow runs</th><th>Durable boundary</th></tr></thead><tbody>
      <tr><th>Stateful per-row</th><td>150 Send event</td><td>3 stateful</td><td>Each per-row send in the stateful loop.</td></tr>
      <tr><th>Stateful chunked</th><td>6 Send Multiple Events</td><td>3 stateful</td><td>Each 25-row batch send; fewer persisted send actions.</td></tr>
      <tr><th>Hybrid sender</th><td>150 Send event in memory</td><td>3 parents + 6 children</td><td>Parent query and six child calls; not internal child sends.</td></tr>
    </tbody></table></div>
    <div class="exercise-brief"><h3>What to explain before continuing</h3><ul><li>Chunking reduces persisted send actions without making the workflow stateless.</li><li>Hybrid keeps per-row sends but moves them into stateless children. It does not reduce send-action count.</li><li>A failed chunk can be partially delivered; retries need duplicate handling. Whole-parent resubmission can repeat successful chunks.</li></ul><p>Input is synthetic; no query or send runs in this browser. Live runner summaries do not independently prove delivery. Measure hub IncomingMessages and matched storage windows separately; action counts are not storage transactions or guaranteed savings.</p></div>`;
}

export function renderExplorer(stageId, state) {
  return `<section class="explorer" aria-labelledby="explorer-title">${state.kind === 'resources' ? resourceView(state) : state.kind === 'trace' ? traceView(state) : state.kind === 'batch' ? batchView(state, stageId) : state.kind === 'producer' ? producerView() : measureView(state)}</section>`;
}

export function updateExplorer(state, key, value) {
  if (key === 'route' && Object.hasOwn(paths, value)) { state.route = value; state.node = 0; }
  else if (key === 'resource' && resources.some(item => item.id === value)) state.resource = value;
  else if (key === 'pattern' && ['foreach', 'select', 'stateless', 'hybrid', 'spliton', 'received'].includes(value)) state.pattern = value;
  else if (key === 'severity' && ['high', 'info', 'missing'].includes(value)) state.severity = value;
  else if (key === 'scenario' && ['success', 'failure'].includes(value)) state.scenario = value;
  else {
    const bounds = { events: [1, 100], batchSize: [1, 25], raw: [100, 10000], idle: [0, 60000], idleMinutes: [10, 120], experimentMinutes: [1, 30], verifiedEvents: [100, 2000] };
    const number = Number(value);
    if (!Object.hasOwn(bounds, key) || !Number.isInteger(number) || number < bounds[key][0] || number > bounds[key][1]) throw new RangeError(`Invalid explorer input: ${key}`);
    state[key] = number;
  }
  if (['trace', 'batch'].includes(state.kind)) { state.node = 0; state.playing = false; }
}

export function traceAction(state, action) {
  const last = simulationModel(state).steps.length - 1;
  const next = action === 'restart' ? 0 : action === 'next' ? Math.min(last, state.node + 1) : Number(action);
  if (!Number.isInteger(next) || next < 0 || next > last) throw new RangeError('Invalid trace operation.');
  state.node = next;
}
