import { escapeHtml as e } from './data.mjs';
import { runnableTests, testPlans } from './test-plans.mjs';
import { parseGuidedReport, renderGuidedResult } from './guided.mjs';

export function createTestRunner({ onReport }) {
  const enabled = document.querySelector('meta[name="lab-local-runner"]')?.content === 'enabled';
  if (!enabled) return { enabled: false, mount() {} };
  let session = null;
  let failure = '';
  let pending = false;
  let polling = null;
  const jobs = new Map();
  const imported = new Set();
  const api = async (endpoint, body) => {
    const response = await fetch(`/api/${endpoint}`, {
      method: body ? 'POST' : 'GET', cache: 'no-store', signal: AbortSignal.timeout(10000),
      headers: { 'X-Lab-Client': 'manual', ...(session ? { 'X-Lab-Token': session.token } : {}),
        ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || `Local runner HTTP ${response.status}.`);
    return result;
  };
  const acceptJobs = values => {
    for (const job of values) {
      const test = runnableTests[job.test];
      if (!test) throw new Error('Unknown local test result. Reload the manual.');
      if (job.report) {
        job.report = parseGuidedReport(JSON.stringify(job.report), test.guidedStage);
        if (!imported.has(job.id)) { onReport(test.guidedStage, job.report); imported.add(job.id); }
      }
      jobs.set(job.test, job);
    }
  };
  const isRunning = () => [...jobs.values()].some(job => job.status === 'running');
  const paint = () => {
    const connection = document.querySelector('#local-test-connection');
    if (!connection) return;
    if (failure) {
      connection.innerHTML = `<p class="notice warning" role="alert">${e(failure)} Reload to reconnect. Any started Azure work may continue; inspect evidence before retrying.</p>`;
    } else if (!session) {
      connection.innerHTML = '<p role="status">Connecting to your local runner…</p>';
    } else {
      const context = session.context;
      const targetOpen = connection.querySelector('.runner-target')?.open;
      connection.innerHTML = `<p class="fine">Local runner connected. Kit comes from this repository, not the folder saved under Your environment. Azure CLI must already be signed in.</p>
        ${context.ready ? `<details class="runner-target"><summary>Azure target: ${e(context.resourceGroup)}</summary><dl><dt>Subscription</dt><dd><code>${e(context.subscriptionId)}</code></dd><dt>Logic App</dt><dd><code>${e(context.logicAppName)}</code></dd></dl><p>Read from private kit\\lab-outputs.json. Review before each live run.</p></details>` : `<p class="notice">${e(context.message)} Offline checks still work.</p>`}
        <p class="fine">Only fixed, small functional tests run here. Deployment, real-query setup, receiver changes, measurements and deletion remain deliberate manual steps.</p>`;
      if (targetOpen) connection.querySelector('.runner-target').open = true;
    }
    document.querySelectorAll('[data-local-test]').forEach(button => {
      const test = runnableTests[button.dataset.localTest];
      button.disabled = !session || Boolean(failure) || pending || isRunning() || test.mode !== 'offline' && !session.context.ready;
      button.textContent = isRunning() ? 'Test in progress…' : 'Run test here';
    });
    document.querySelectorAll('[data-local-result]').forEach(container => {
      const job = jobs.get(container.dataset.localResult);
      if (!job) return;
      const renderKey = `${job.id}:${job.status}:${job.messages.length}`;
      if (container.dataset.renderKey === renderKey) return;
      container.dataset.renderKey = renderKey;
      const test = runnableTests[job.test];
      container.innerHTML = `<div class="local-test-result ${job.status === 'failed' ? 'has-failures' : ''}">
        <p role="status"><strong>${job.status === 'running' ? 'RUNNING' : job.status === 'passed' ? 'PASS' : 'FAIL'}</strong> · ${test.mode === 'http' ? 'TestId' : 'Run ID'}: <code>${e(job.id)}</code></p>
        ${job.target ? `<p class="fine">Target for this attempt: ${e(job.target.resourceGroup)} / ${e(job.target.logicAppName)}. UTC ${e(job.startUtc)}${job.endUtc ? ` → ${e(job.endUtc)}` : ''}</p>` : ''}
        <ol>${job.messages.map(message => `<li>${e(message)}</li>`).join('')}</ol>
        ${job.result?.events ? `<div class="table-scroll"><table class="guided-table local-result-table"><caption>Expected versus verified</caption><thead><tr><th>Check</th><th>Expected</th><th>Actual</th></tr></thead><tbody>
          <tr><th>Verified events</th><td>${test.events}</td><td>${job.result.verifiedEvents}</td></tr>
          <tr><th>HTTP calls</th><td>${Math.ceil(test.events / test.batchSize)}</td><td>${job.result.calls}</td></tr>
          <tr><th>Failures</th><td>0</td><td>${job.result.failures}</td></tr>
          ${Number.isSafeInteger(job.result.sendActions) ? `<tr><th>Send actions (reported)</th><td>${job.test === 'producer-batch' ? 2 : 4}</td><td>${job.result.sendActions}</td></tr>` : ''}
        </tbody></table></div>` : ''}
        ${job.report ? `<details><summary>Inspect per-request evidence</summary>${renderGuidedResult(test.guidedStage, job.report)}</details>` : ''}
        ${job.status !== 'running' ? `<p><strong>Next:</strong> ${e(test.next)}</p>` : ''}
      </div>`;
    });
  };
  const schedule = () => {
    clearTimeout(polling);
    if (!isRunning()) return;
    polling = setTimeout(async () => {
      try { acceptJobs((await api('jobs')).jobs); paint(); schedule(); }
      catch (error) { failure = error.message; paint(); }
    }, 1000);
  };
  document.addEventListener('click', async event => {
    const button = event.target.closest('[data-local-test]');
    if (!button || button.disabled) return;
    const id = button.dataset.localTest;
    const test = runnableTests[id];
    const { subscriptionId, resourceGroup, logicAppName } = session.context;
    const target = test.mode === 'offline' ? null : { subscriptionId, resourceGroup, logicAppName };
    const confirmation = target
      ? `${test.title}\n\nSubscription: ${subscriptionId}\nResource group: ${resourceGroup}\nLogic App: ${logicAppName}\n\nThis executes in Azure and may incur charges.${test.mode === 'smoke' || test.scenario.startsWith('Producer') ? ' It sends synthetic messages to Event Hubs.' : ''}\nNo automatic retries. Confirm you have permission to run this test.`
      : 'Run mocked kit checks locally? No Azure operations will be performed.';
    if (!confirm(confirmation)) return;
    pending = true;
    paint();
    try {
      const { job } = await api('jobs', { test: id, target });
      acceptJobs([job]);
      schedule();
    } catch (error) {
      failure = `${error.message} No automatic retry was made.`;
    } finally { pending = false; paint(); }
  });
  if (enabled) {
    api('session').then(value => {
      session = value;
      acceptJobs(value.jobs);
      paint();
      schedule();
    }).catch(error => { failure = error.message; paint(); });
  }
  return { enabled: true, mount: paint };
}
