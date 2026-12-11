import { kitArchive, stages, troubleshooting, escapeHtml } from './data.mjs';

const e = escapeHtml;
const kitDownload = `<a href="./${kitArchive}" download>Download the complete lab kit (ZIP)</a>`;

export const learningPaths = [
  {
    id: 'developer', audience: 'Logic Apps developers', title: 'Build and compare',
    description: 'Verify the event contract, compare persistence, then change batching and mapping independently.',
    outcome: 'Leave with verified outputs and an explanation of the parent / child boundary.',
    stages: ['prepare', 'event', 'stateful', 'stateless', 'hybrid', 'batch', 'batch-child', 'conclude'],
  },
  {
    id: 'operations', audience: 'Platform / operations engineers', title: 'Operate and investigate',
    description: 'Check the environment, establish a working baseline, investigate ingestion, and capture controlled evidence.',
    outcome: 'Leave with test identifiers, aligned measurement windows, and an agreed final resource state.',
    stages: ['prepare', 'event', 'stateful', 'producer', 'eventhubs', 'measure', 'conclude'],
  },
  {
    id: 'architecture', audience: 'Architects / technical leads', title: 'Evaluate the trade-offs',
    description: 'Compare durability, run boundaries, and mapping style. Separate measured behavior from design hypotheses.',
    outcome: 'Leave with a defensible decision record, including limitations and untested production concerns.',
    stages: ['prepare', 'event', 'stateful', 'stateless', 'hybrid', 'batch', 'batch-child', 'producer', 'eventhubs', 'measure', 'conclude'],
  },
];

export const workflows = [
  ['wf-perevent-stateful', 'stateful', 'Stateful', 'One event per run', 'Durable baseline; two Compose transformations.'],
  ['wf-perevent-stateless', 'stateless', 'Stateless', 'One event per run', 'Same transform in memory; explicit Try / Catch / Finally.'],
  ['wf-perevent-hybrid', 'hybrid', 'Stateful parent + stateless child', 'One parent and one child per event', 'Waits for the child; invocation retries disabled; parent failure returns HTTP 502.'],
  ['wf-batch-foreach-stateful', 'batch', 'Stateful', 'One request batch per run', 'Two inner Compose executions per item; up to 20 concurrent loop iterations.'],
  ['wf-batch-select-stateful', 'batch', 'Stateful', 'One request batch per run', 'One Select execution maps the whole array; not equivalent to one storage transaction.'],
  ['wf-batch-select-stateless', 'batch-child', 'Stateless', 'One request batch per run', 'In-memory Select mapping with explicit error handling.'],
  ['wf-batch-hybrid', 'batch-child', 'Stateful parent + stateless child', 'One parent and one child per batch', 'Passes the full batch to the stateless Select child and waits for its summary.'],
  ['wf-eventhub-spliton', 'eventhubs', 'Stateful', 'One received event per run', 'Split On expands the trigger array; its consumer group reads independently.'],
  ['wf-eventhub-batch', 'eventhubs', 'Stateful', 'One received array per run', 'Keeps receiver grouping; sender burst size does not guarantee received batch size.'],
  ['wf-producer-foreach-stateful', 'producer', 'Stateful', 'One query result per run', 'Approximates the reference loop: synthetic query rows, For each row, Send event. Every iteration is persisted.'],
  ['wf-producer-batch-stateful', 'producer', 'Stateful', 'One query result per run', 'chunk() rows, Send Multiple Events per chunk. Fewer persisted send actions; resubmission can duplicate.'],
  ['wf-producer-hybrid', 'producer', 'Stateful parent + stateless child', 'One parent; one child per chunk', 'Persists query result and one entry per chunk; calls the stateless sender per chunk with retries disabled and reports failed seq ranges.'],
  ['wf-producer-send-stateless', 'producer', 'Stateless', 'One chunk per run', 'Per-row Send event in memory; no per-row history, partial chunk possible on failure.'],
];

const keywords = {
  prepare: 'setup prerequisites permissions authorization deployment subscription resource group policy approvals billable costs kit offline',
  event: 'payload schema contract severity normalize enrich routing Sentinel validation identity',
  stateful: 'durable history checkpoints storage transactions baseline',
  stateless: 'memory in memory limits debugging Try Catch Finally',
  hybrid: 'parent child failure errors 502 retry replay workflow operations',
  batch: 'for each foreach select arrays projection mapping loop concurrency partial batches',
  'batch-child': 'select arrays parent child memory failure 502',
  eventhubs: 'event hub eventhub spliton split on receiver ingestion consumer group backlog replay',
  producer: 'producer scheduled recurrence run query list results for each send event send multiple events chunk event hub sentinel defender rows',
  measure: 'cost costs storage transactions metrics logs CPU memory idle baseline noise evidence UTC',
  conclude: 'cleanup clean up teardown delete deletion ownership decision evidence recommendation costs retention idempotency',
};

export function searchStages(query) {
  const normalize = value => value.toLowerCase().replace(/[-_/]+/g, ' ').replace(/\s+/g, ' ').trim();
  const terms = normalize(query).split(' ').filter(Boolean);
  return stages.filter(stage => {
    const text = normalize([
      stage.title, stage.short, stage.group, stage.intro, stage.decision, keywords[stage.id],
      ...stage.steps.map(step => step.title),
      ...workflows.filter(([, id]) => id === stage.id).map(([name]) => name),
    ].join(' '));
    return terms.every(term => text.includes(term));
  });
}

const topicButton = id => {
  const stage = stages.find(stage => stage.id === id);
  return `<button class="text-button" data-stage="${id}">${e(stage.short)} &rarr;</button>`;
};

export function renderPatternVideo() {
  return `<aside class="notice" aria-label="Pattern inspiration">
    <strong>Pattern this lab is based on</strong>
    <p><a href="https://youtu.be/ivDRxomVD94?t=158" target="_blank" rel="noopener">Using Stateful and Stateless together in Logic Apps (Standard)</a> by Kent Weare. The YouTube link starts at 2:38, where the stateful parent / stateless child pattern is introduced.</p>
    <p class="fine">Keep orchestration durable and move suitable processing into a stateless child. This lab applies that boundary to synthetic query rows sent to Event Hubs, comparing hybrid against stateful per-row and batched sends. Choose using verified delivery, measured storage overhead and recovery needs, not the video's workload-specific performance figures.</p>
  </aside>`;
}

export const setupTasks = [
  ['kit', 'Extract the complete lab kit', 'Download the ZIP and use Extract All. Never run scripts inside the ZIP.'],
  ['tools', 'Check local tools', 'Use Windows PowerShell 5.1+ and Azure CLI. The launcher checks prerequisites.'],
  ['approval', 'Confirm access and cost approval', 'Use an approved subscription and lab. New deployments require explicit billable-resource approval.'],
  ['first-run', 'Review the first functional report', 'Run the guided launcher, inspect its result and keep deployment outputs private.'],
];

export function renderLabModes(mode, start = false) {
  return `<div class="lab-modes" role="group" aria-label="Choose your track">
    <button data-lab-mode="simulation" ${start ? 'data-start-stage="event"' : ''} aria-pressed="${mode === 'simulation'}"><strong>Browser simulation</strong><span>Explore patterns. No Azure, downloads or sign-in.</span></button>
    <button data-lab-mode="live" ${start ? 'data-start-stage="prepare"' : ''} aria-pressed="${mode === 'live'}"><strong>Live Azure lab</strong><span>Run PowerShell scripts. Approved Azure resources required; charges apply.</span></button>
  </div>`;
}

export function renderSetupChecklist(checks = []) {
  return `<details class="secondary-panel" id="setup-checklist"><summary>One-time setup <span id="setup-progress" role="status">${setupTasks.filter(([id]) => !checks.includes(id)).length} remaining</span></summary>
    <p class="fine">Self-reported reminders, reused across live topics. Marking these does not verify Azure, skip launcher checks or approve deployment.</p>
    <div class="setup-checks">${setupTasks.map(([id, title, detail]) => `<label class="check"><input type="checkbox" data-setup-check="${id}" ${checks.includes(id) ? 'checked' : ''}><span><strong>${title}</strong><small>${detail}</small></span></label>`).join('')}</div>
    <button data-stage="prepare">Open guided setup &rarr;</button></details>`;
}

export function renderHome(state) {
  const last = stages.find(stage => stage.id === state.lastStage);
  const path = learningPaths.find(path => path.id === state.activePath);
  const totalInstructions = stages.reduce((total, stage) => total + stage.steps.length, 0);
  return `
    <header class="handbook-heading">
      <span class="eyebrow">Azure Logic Apps Standard / Design lab</span>
      <h1>Compare workflow persistence and storage overhead</h1>
      <p class="lead">Follow synthetic security telemetry through stateful, stateless and hybrid designs. Learn what persists, then measure backing-storage transactions per verified event.</p>
      <div class="stage-meta"><span>Guided, self-paced</span><span>Simulation or live tests</span><span>No fixed savings claim</span></div>
    </header>
    <section aria-labelledby="track-title"><h2 id="track-title">Choose your track</h2>${renderLabModes(state.labMode, true)}</section>
    <div class="start-grid">
      <section class="card getting-started" aria-labelledby="first-visit-title">
        <h2 id="first-visit-title">What you'll do</h2>
        <ul><li>Follow one event and its durable storage boundary.</li><li>Compare workflow type, batching and loop design.</li><li>Separate predictions from verified delivery and measured storage overhead.</li></ul>
        <button data-page="mission">Why this scenario? &rarr;</button>
      </section>
      <section class="card getting-started" aria-labelledby="before-start-title">
        <h2 id="before-start-title">Before you start</h2>
        <p><strong>Simulation:</strong> only this browser. No download, subscription, sign-in or terminal.</p>
        <p><strong>Live tests:</strong> Windows PowerShell 5.1+, Azure CLI, an approved subscription and permission to use or deploy a billable lab.</p>
        <p class="fine">Use synthetic data only. Azure deployment time varies; controlled measurement needs a separate 60+ minute idle baseline.</p>
      </section>
    </div>
    <section class="card quick-start" aria-labelledby="quick-start-title">
      <h2 id="quick-start-title">One event, one first result</h2>
      <ol class="quick-start-steps"><li><strong>Explore</strong><p>Open the browser simulation, change severity and step through one event.</p></li><li><strong>Compare</strong><p>Switch stateful, stateless and hybrid. Inspect where progress persists and how a child failure returns.</p></li><li><strong>Explain</strong><p>Answer the quick check. A simulated outcome is not Azure verification or a storage measurement.</p></li></ol>
      <button class="primary" data-lab-mode="simulation" data-start-stage="event">Explore one event &rarr;</button>
    </section>
    ${state.labMode === 'live' ? `${renderSetupChecklist(state.setupChecks)}<details class="secondary-panel"><summary>Live quick start: setup, first test, compare</summary><ol class="journey-steps"><li>${kitDownload}, then choose <strong>Extract All</strong>. Open PowerShell in <code>kit\\scripts</code> and run <code>.\\start-lab.ps1</code>.</li><li>Choose an existing lab or explicitly approve a new billable one. Review the first result and import its report in <button class="text-button" data-stage="stateful">Stateful baseline</button>.</li><li>Compare <button class="text-button" data-stage="producer">producer variants</button>, collect <button class="text-button" data-stage="measure">controlled evidence</button>, then <button class="text-button" data-stage="conclude">clean up or hand off</button>.</li></ol><p class="fine">Keep this manual hosted. Only scripts run locally; no local web server, Node.js or Python is needed. Configure Your lab environment and initialize each new terminal for later manual commands.</p></details>` : ''}
    ${last ? `
      <section class="card resume-card" aria-labelledby="resume-title">
        <span class="eyebrow">Your place, in this browser</span><h2 id="resume-title">${last ? e(last.short) : 'Ready when you are'}</h2>
        <p>${last ? `Instruction ${(state.positions[last.id] ?? 0) + 1} of ${last.steps.length}${path ? ` / ${e(path.title)} route` : ''}.` : 'Your place is saved here as you go.'}</p>
        ${last ? '<button class="primary" data-resume>Resume where I stopped &rarr;</button>' : ''}
        <p class="progress-summary">${state.reviewedSteps.length}/${totalInstructions} instructions reviewed &middot; ${state.checks.length}/${stages.reduce((total, stage) => total + stage.checks.length, 0)} outcome checkpoints marked</p>
        <p class="fine">Instruction checkmarks are self-reported. Imported guided reports show consistency-checked output; they do not set checkpoints or authenticate independently against Azure.</p>
      </section>
    ` : ''}
    <p class="fine">Progress, setup reminders, environment names and worksheet notes stay in this browser's unencrypted localStorage. No account, upload or cross-device sync. Export notes you need to keep; never enter secrets or customer data. Imported reports stay in tab memory until reload unless you explicitly add their summary to the worksheet.</p>
    <details class="secondary-panel">
      <summary>Choose a role-based route</summary>
    <section aria-labelledby="paths-title" class="handbook-section">
      <h2 id="paths-title">Choose your focus</h2>
      <p class="section-intro">Optional routes start with setup. Previous / Next follows your route; developer and operations routes cover focused subsets.</p>
      <div class="path-grid">${learningPaths.map(path => `<section class="card path-card" aria-labelledby="path-${path.id}">
        <span class="audience-label">${e(path.audience)}</span><h3 id="path-${path.id}">${e(path.title)}</h3><p>${e(path.description)}</p>
        <button class="primary" data-path="${path.id}">Follow this route &rarr;</button>
        <details class="path-details"><summary>${path.stages.length} topics in this route</summary><ol>${path.stages.map(id => `<li>${topicButton(id)}</li>`).join('')}</ol></details>
        ${path.stages.includes('measure') ? '<p class="fine">Live measurement includes a 60+ minute idle baseline, plus separate experiment windows.</p>' : ''}
        <details class="path-details"><summary>Learning outcome</summary><p>${e(path.outcome)}</p></details>
      </section>`).join('')}</div>
    </section></details>
    <details class="secondary-panel">
      <summary>Find a specific answer</summary>
    <section aria-labelledby="questions-title" class="handbook-section">
      <h2 id="questions-title">Jump to a topic</h2>
      <div class="question-grid">
        <button data-page="reference"><strong>Choose a workflow pattern</strong><span>Compare all 13 workflows and their boundaries.</span></button>
        <button data-stage="hybrid"><strong>Understand a child failure</strong><span>Inspect invocation, explicit HTTP 502, and pure replay.</span></button>
        <button data-stage="batch"><strong>Compare ForEach and Select</strong><span>Keep event count and batch size equal.</span></button>
        <button data-stage="eventhubs"><strong>Explain unexpected run counts</strong><span>Check Split On, receiver grouping, and backlog.</span></button>
        <button data-stage="measure"><strong>Collect cost-related evidence</strong><span>Plan a 60+ minute idle baseline before experiments.</span></button>
        <button data-stage="conclude"><strong>Record a decision or clean up</strong><span>Preserve evidence and confirm resource ownership.</span></button>
      </div>
    </section></details>
    <details class="secondary-panel"><summary>Pattern inspiration</summary>${renderPatternVideo()}</details>
    <p class="fine">Synthetic lab, not a production runbook. No Sentinel delivery, automatic Azure execution or guaranteed savings. Follow your organization's approval and evidence-handling requirements.</p>`;
}

export const setupChoices = [
  { id: 'existing', title: 'Somebody gave me an Azure lab', detail: 'Use an existing deployment. No deployment command needed.' },
  { id: 'new', title: 'I need to create my own Azure lab', detail: 'Requires permission and cost approval. Azure resources remain billable while idle.' },
];

export function renderSetupChoices(choice) {
  return `<div class="setup-choices" role="group" aria-label="Choose your Azure setup">${setupChoices.map(option => `<button data-setup-path="${option.id}" aria-pressed="${choice === option.id}"><strong>${e(option.title)}</strong><span>${e(option.detail)}</span></button>`).join('')}</div>`;
}

export function renderSetupStart(choice) {
  return `  <section class="card setup-start" id="setup-start" aria-labelledby="setup-start-title"><span class="eyebrow">Start here / choose one option</span><h2 id="setup-start-title">You do not need Azure to begin learning.</h2><p>Want to understand the diagrams first? Skip all setup for now.</p><button data-lab-mode="simulation" data-start-stage="event">Try one event in the browser / no setup &rarr;</button>
    <h3>Ready to run real tests? Choose your situation.</h3>${renderSetupChoices(choice)}
    <p class="setup-choice-status" role="status">${choice === 'existing' ? 'Existing lab selected. The launcher will validate the owner-provided outputs and will not deploy resources.' : choice === 'new' ? 'New lab selected. The launcher will show target and cost warning, then require you to type DEPLOY.' : 'Neither option creates anything. Choose one; the launcher will ask for any values it needs.'}</p>
    <p>${kitDownload}, then choose <strong>Extract All</strong>. Open the extracted <code>kit\\scripts</code> folder, type <code>powershell</code> in File Explorer's address bar, and press Enter. Do not run a script from inside the ZIP.</p>
    ${choice ? `<details class="setup-field-guide"><summary>What information will I need?</summary><dl><div><dt>Lab files</dt><dd>Extract the complete kit. Open PowerShell in <code>kit\\scripts</code>; the launcher locates the kit automatically.</dd></div><div><dt>Subscription</dt><dd>Select the approved subscription from the list shown by Azure CLI. For a shared lab, ask the owner which subscription and resource group to use.</dd></div><div><dt>Resource group and region</dt><dd>${choice === 'existing' ? 'The launcher reads these from the owner-provided deployment outputs.' : 'Enter an approved, dedicated resource group and allowed region when prompted.'}</dd></div></dl>
    <p>${choice === 'existing' ? '<strong>Ask the owner for lab-outputs.json.</strong> Keep it private. The launcher will ask for its location if it is not already in your kit folder.' : '<strong>The launcher creates lab-outputs.json.</strong> Never create, edit, or share this file.'}</p>
    <p>Live setup needs Windows PowerShell 5.1+ and <a href="https://learn.microsoft.com/cli/azure/install-azure-cli-windows" target="_blank" rel="noopener">Azure CLI</a>. The launcher explains missing prerequisites and stops until fixed.</p>
    </details><button class="primary" data-instruction="0">Continue to the guided launcher &rarr;</button>` : ''}
    <p class="fine">Browser = learn and copy commands. PowerShell = run commands yourself. Azure portal = inspect the real deployed workflows. The website never connects to your Azure subscription.</p></section>`;
}

export function renderSetupTask(choice, stage, codeBlock) {
  const chooser = renderSetupChoices(choice);
  if (!setupChoices.some(option => option.id === choice)) return `${chooser}<p class="notice">Choose one option above. No deployment or file-check command is shown until you choose. If you have no Azure access, <button data-lab-mode="simulation" data-start-stage="event">start with the browser simulation</button>.</p>`;
  const command = codeBlock('.\\start-lab.ps1', 'PowerShell / guided setup');
  if (choice === 'existing') return `${chooser}<h3>Use the shared lab / no deployment</h3><ol class="action-list"><li>Ask the owner for the private <code>lab-outputs.json</code> matching your approved subscription.</li><li>If it is not already in the kit folder, the launcher asks for its full path and copies it into the kit. Do not paste or edit its contents.</li><li>Open PowerShell in <code>kit\\scripts</code> and run the guided launcher below. It checks context, then shows the target. Type <code>RUN</code> only after confirming that is the correct shared lab.</li></ol>${command}<p><strong>Expected:</strong> local checks pass, selected subscription and Logic App are shown, and the runner reports four verified events. A failed test includes a TestId and UTC window; inspect before retrying.</p><p class="fine">The launcher does not deploy or delete resources. It saves the generated guided report under <code>kit\\evidence</code>. Import it in Stateful baseline.</p>`;
  return `${chooser}<h3>Create a new lab / only with approval</h3><ol class="action-list"><li>Use an approved subscription and a dedicated lab resource group. Review <code>kit\\README.md</code> and the infrastructure before starting.</li><li>Expect billable Logic Apps Standard, Storage, Event Hubs and monitoring resources. Charges continue while idle.</li><li>Open PowerShell in <code>kit\\scripts</code> and run the guided launcher below. It prints the target and warning, then requires you to type <code>DEPLOY</code>.</li><li>After deployment, the launcher runs a four-event functional check. It does not retry failures or delete resources.</li></ol><p class="notice warning">Non-production lab: public endpoints, Entra-only Event Hubs (managed identity/RBAC) and a shared-key storage connection. If your organization blocks this design, stop and ask for an approved alternative. Do not disable policies.</p>${command}<p><strong>Expected:</strong> deployment completes, the selected Logic App is displayed, and the runner verifies four synthetic events. No billing or production-savings claim is generated.</p><p class="fine">The launcher saves private deployment outputs and a guided report inside the kit. Import the report in Stateful baseline. Use the manual cleanup stage when authorized.</p>`;
}

const glossary = [
  ['Stateful', 'Workflow execution with durable progress and action history. Useful when persistence and waits matter.', 'stateful'],
  ['Stateless', 'Short, memory-bounded execution without durable internal checkpoints by default. A durable parent does not change this.', 'stateless'],
  ['Hybrid', 'A stateful parent waits for a separate stateless child run and records the returned outcome.', 'hybrid'],
  ['Select', 'An array mapping action for pure field projection. It still processes every item.', 'batch'],
  ['ForEach', 'A loop for per-item actions, connector calls, or branching. Its concurrency is separate from batch size.', 'batch'],
  ['Split On', 'A trigger setting that expands a received array into separate workflow runs.', 'eventhubs'],
  ['Consumer group', 'An independent Event Hubs receiver view. Enabling a receiver can read retained backlog.', 'eventhubs'],
  ['TestId', 'An identifier carried through a test so returned events, runs, and evidence can be correlated.', 'event'],
  ['VerifiedEvents', 'Completed events checked for identity and transformed values, not just accepted requests or HTTP status.', 'stateful'],
  ['Idle baseline', 'A separate, matching no-load interval used to estimate host background activity. Duration adjustment is required.', 'measure'],
];

export function renderReference() {
  return `
    <header class="handbook-heading"><button class="breadcrumb" data-page="home">&larr; Start here</button>
      <span class="eyebrow">Azure Logic Apps / Quick reference</span><h1>Workflow and operations reference</h1>
      <p class="lead">A practical reference for this lab's developers, operators, and technical leads. Open a topic for exact commands, expected outputs, and its interactive explanation.</p>
    </header>
    <nav class="page-sections reference-sections" aria-label="On this page"><span>Jump to</span><button data-jump="workflow-matrix">Workflows</button><button data-jump="decision-guide">Decisions</button><button data-jump="lab-glossary">Glossary</button><button data-jump="team-evidence">Evidence</button><button data-jump="reference-help">Troubleshooting</button></nav>
    <section id="workflow-matrix" class="handbook-section" aria-labelledby="matrix-title"><h2 id="matrix-title">The 13 workflows, side by side</h2>
      <p class="section-intro">These are lab implementations, not interchangeable production templates. On a narrow screen, scroll the table horizontally.</p>
      <div class="table-scroll" role="region" aria-labelledby="matrix-title" tabindex="0"><table class="workflow-table"><thead><tr><th scope="col">Workflow / definition</th><th scope="col">Persistence</th><th scope="col">Run boundary</th><th scope="col">What to inspect</th><th scope="col">Exercise</th></tr></thead><tbody>${workflows.map(([name, stage, kind, boundary, detail]) => `<tr><th scope="row"><a href="reference/workflows/${name}/workflow.json" target="_blank" rel="noopener">${e(name)}</a></th><td>${e(kind)}</td><td>${e(boundary)}</td><td>${e(detail)}</td><td>${topicButton(stage)}</td></tr>`).join('')}</tbody></table></div>
    </section>
    <section id="decision-guide" class="handbook-section" aria-labelledby="decision-title"><h2 id="decision-title">Keep the decisions separate</h2>
      <div class="decision-grid">
        <section class="card"><h3>Need durable progress?</h3><p>Compare stateful and stateless execution. Consider waits, memory limits, failure handling, and required evidence. Hybrid keeps parent orchestration durable, not child checkpoints.</p>${topicButton('hybrid')}</section>
        <section class="card"><h3>Need fewer actions or fewer runs?</h3><p>Select changes mapping style. Batching changes events per run. Split On changes trigger expansion. None of these counts is a storage transaction or a bill.</p>${topicButton('batch')}</section>
        <section class="card"><h3>Need to explain ingestion?</h3><p>Check actual received grouping, separate consumer groups, and retained backlog. A successful send does not prove completed processing.</p>${topicButton('eventhubs')}</section>
        <section class="card"><h3>Need a cost recommendation?</h3><p>Use matching idle baselines, isolated completed windows, and verified events. Account for provisioned WS compute, storage, Event Hubs, and telemetry. Retain negative adjusted results as noise.</p>${topicButton('measure')}</section>
      </div>
    </section>
    <section id="lab-glossary" class="handbook-section" aria-labelledby="glossary-title"><h2 id="glossary-title">Terms used in this lab</h2>
      <dl class="glossary">${glossary.map(([term, meaning, stage]) => `<div><dt>${e(term)}</dt><dd>${e(meaning)} ${topicButton(stage)}</dd></div>`).join('')}</dl>
    </section>
    <section id="team-evidence" class="handbook-section card" aria-labelledby="evidence-title"><h2 id="evidence-title">Bring useful evidence back to the team</h2>
      <ul class="evidence-list"><li>Record the variants compared, event count, batch size, TestIds, and completed UTC windows.</li><li>Keep the runner's VerifiedEvents, Calls, and Failures separate from observed parent / child run counts.</li><li>For measurement, preserve the idle baseline, configuration, per-service / API detail, verified-event denominator, and known confounders.</li><li>State the conclusion and its limits: replay of pure mapping is not exactly-once external delivery or crash-recovery proof.</li><li>Share through your team's approved channels. Never share keys, signed callback URLs, or connection strings. This website does not synchronize team evidence.</li></ul>
      ${topicButton('conclude')}
    </section>
    <section id="reference-help" class="handbook-section" aria-labelledby="help-title"><h2 id="help-title">Troubleshooting starting points</h2>
      ${troubleshooting.map(([title, text]) => `<details class="reference-help"><summary>${e(title)}</summary><p>${e(text)}</p></details>`).join('')}
      <p class="fine">Need a new terminal? Open any exercise's References section and expand New terminal for its generated context block.</p>
    </section>`;
}
