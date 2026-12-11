import { escapeHtml as e } from './data.mjs';

const http = (title, scenario, events, batchSize, next, extra = {}) => ({
  title, mode: 'http', scenario, events, batchSize, next, ...extra,
});

export const runnableTests = {
  offline: { title: 'Check the kit offline', mode: 'offline', next: 'These are mocked checks. Complete Prepare before sending anything to Azure.' },
  stateful: http('Send four stateful events', 'PerEventStateful', 4, 1, 'Inspect Normalize, Enrich and Response in durable run history.', { guidedStage: 'stateful' }),
  stateless: http('Send four stateless events', 'PerEventStateless', 4, 1, 'Inspect returned fields. Missing durable internal history is expected by default.', { guidedStage: 'stateless' }),
  hybrid: http('Send four hybrid events', 'PerEventHybrid', 4, 1, 'Inspect Invoke_transform in the parent. Four parent + four child runs is a prediction; confirm separately.', { guidedStage: 'hybrid' }),
  smoke: { title: 'Run full smoke, failure and replay checks', mode: 'smoke', next: 'The verifier includes producer sends to Event Hubs. Review the saved HTTP proof locally; replay does not prove exactly-once delivery.' },
  'batch-foreach': http('Test ForEach: 3 + 3 + 1 events', 'BatchForeach', 7, 3, 'Inspect the diagnostic action records; compare with Select at the same event count.'),
  'batch-select': http('Test Select: 3 + 3 + 1 events', 'BatchSelect', 7, 3, 'Inspect the transformed array. Response shape differs from ForEach.'),
  'batch-stateless': http('Test stateless batches: 3 + 3 + 1', 'BatchSelectStateless', 7, 3, 'Check all seven identities, including the final one-event batch.'),
  'batch-hybrid': http('Test hybrid batches: 3 + 3 + 1', 'BatchHybrid', 7, 3, 'Three parent + three child runs is a prediction, not a collected metric.'),
  'producer-foreach': http('Send four synthetic producer rows', 'ProducerForeach', 4, 4, 'Expected send actions: 4. Check hub IncomingMessages separately; an HTTP summary is not delivery proof.'),
  'producer-batch': http('Send four rows in two chunks', 'ProducerBatch', 4, 4, 'Expected send actions: 2. Compare persistence and independently verify delivery.'),
  'producer-hybrid': http('Send four rows through two child calls', 'ProducerHybrid', 4, 4, 'Expected sends: 4, with 2 child calls. A partly sent chunk can duplicate messages on retry.'),
};

export const testPlans = {
  prepare: { goal: 'Check your laptop first; then use guided setup to select or deploy an approved Azure lab.', tests: ['offline'], inspect: 'The offline check must pass. The setup launcher remains terminal-only because it requires interactive sign-in and approval.' },
  event: { goal: 'Predict HIGH, INFO and missing-severity outputs before running live tests.', tests: [], inspect: 'Use Next step in the diagram. Only severity and routedTo change. No Azure test is required here.' },
  stateful: { goal: 'Prove all four event identities and transformations before inspecting durable history.', tests: ['stateful'], inspect: 'Pass: 4 verified events, 4 calls, 0 failures. Then inspect the matching TestId in Azure.' },
  stateless: { goal: 'Verify the same fields without assuming durable internal action history.', tests: ['stateless'], inspect: 'Pass: 4 verified events, 4 calls, 0 failures. Do not compare entire response envelopes.' },
  hybrid: { goal: 'Verify the parent result, then test explicit child failure and pure-mapping replay.', tests: ['hybrid', 'smoke'], inspect: 'First: 4 verified events, 0 failures. Full smoke also requires explicit HTTP 502 and two verified replay attempts. It exercises other HTTP and producer workflows too.' },
  batch: { goal: 'Run both tests at identical counts, including a partial final batch.', tests: ['batch-foreach', 'batch-select'], inspect: 'Each: 7 verified events, 3 calls, 0 failures. Inspect response differences before making performance claims.' },
  'batch-child': { goal: 'Compare the same seven events directly and through a durable parent.', tests: ['batch-stateless', 'batch-hybrid'], inspect: 'Each: 7 verified events, 3 calls, 0 failures. Confirm parent/child boundaries separately.' },
  eventhubs: { goal: 'Enable one receiver, send a fresh burst, verify it, then repeat with the other receiver.', tests: [], inspect: 'Follow Instructions in order: Split On → stabilize → send 20 → verify the same TestId; repeat for Batch; disable both. Record actual batch sizes. Receiver changes restart the app, so these steps stay owner-controlled in PowerShell.' },
  producer: { goal: 'Start with four synthetic rows per variant, not the longer measurement workload.', tests: ['producer-foreach', 'producer-batch', 'producer-hybrid'], inspect: 'Each: 4 verified rows, 1 call, 0 failures. Expected send actions: 4 / 2 / 4. Inspect hub delivery separately. These small tests do not exercise the optional real query. Repeated sends can exhaust outbound connections; do not loop or retry blindly.' },
  measure: { goal: 'Collect evidence only after functional checks pass.', tests: [], inspect: 'Use Instructions: freeze configuration → capture 60+ minutes idle → run an isolated workload → collect completed UTC windows. Timestamps, verified counts and matching baselines require deliberate input; measurement is not a one-click benchmark.' },
  conclude: { goal: 'Record your decision and agree the final resource state with its owner.', tests: [], inspect: 'Review evidence and limitations in the worksheet. Deployment, receiver changes and deletion are never run by the in-page runner. Use owner-approved cleanup instructions.' },
};

export function renderTestPlan(stageId, { localRunner = false } = {}) {
  const plan = testPlans[stageId];
  if (!plan) return '';
  return `<section class="card scenario-tests" id="scenario-tests" aria-labelledby="scenario-tests-title">
    <span class="eyebrow">Run &amp; understand</span><h2 id="scenario-tests-title">Tests for this scenario</h2>
    <p>${e(plan.goal)}</p>${localRunner ? '<div id="local-test-connection"></div>' : '<p class="fine">Run the matching PowerShell commands in Instructions on your computer. Keep this website open for guidance; no local web server, Node.js or Python is needed. Per-event guided reports can be imported below without uploading them.</p>'}
    <div class="scenario-test-list">${plan.tests.map(id => {
      const test = runnableTests[id];
      return `<article class="scenario-test"><h3>${e(test.title)}</h3>
        <p class="fine">${test.mode === 'http' ? `${e(test.scenario)} · ${test.events} events · ${Math.ceil(test.events / test.batchSize)} HTTP calls${test.scenario.startsWith('Producer') ? ' · sends to Event Hubs' : ''}` : test.mode === 'offline' ? 'Mocked checks. No Azure operations.' : 'Live suite, including producer sends. Not just this workflow.'}</p>
        ${localRunner ? `<button data-local-test="${id}" disabled>Run test here</button><div data-local-result="${id}"></div>` : '<p class="fine">Use Instructions below for the command and expected result.</p>'}</article>`;
    }).join('')}</div>
    <div class="look-for"><div><h3>What proves success?</h3><p>${e(plan.inspect)}</p></div></div>
    <p class="fine">Functional evidence, not a cost benchmark or live internal action trace. Results do not mark checkpoints automatically.</p>
  </section>`;
}
