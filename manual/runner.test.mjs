import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { spawnSync } from 'node:child_process';
import { request } from 'node:http';
import { createRunnerServer } from './runner.mjs';
import { runnableTests, testPlans, renderTestPlan } from './test-plans.mjs';
import { stages } from './data.mjs';
import { createTestRunner } from './runner-ui.mjs';

const target = { subscriptionId: '11111111-1111-1111-1111-111111111111', resourceGroup: 'rg-synthetic-lab', logicAppName: 'synthetic-app' };
const outputs = Object.fromEntries(Object.entries(target).map(([key, value]) => [key, { value }]));

async function fixture(t) {
  const directory = await mkdtemp(path.join(tmpdir(), 'logicapps-runner-'));
  const root = path.join(directory, 'manual');
  const kit = path.join(directory, 'kit');
  await mkdir(path.join(root, 'dist'), { recursive: true });
  await mkdir(path.join(kit, 'evidence'), { recursive: true });
  await writeFile(path.join(root, 'dist', 'index.html'), '<html><head></head><body>Lab</body></html>');
  await writeFile(path.join(root, 'private.txt'), 'private local file');
  await writeFile(path.join(kit, 'lab-outputs.json'), JSON.stringify(outputs));
  const processes = [];
  const server = createRunnerServer({ root, spawnProcess(command, args, options) {
    const child = new EventEmitter();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.kill = () => { setImmediate(() => child.emit('close', null)); return true; };
    child.finish = (events, code = 0) => {
      child.stdout.write(events.map(value => JSON.stringify(value)).join('\n') + '\n');
      child.emit('close', code);
    };
    processes.push({ child, command, args, options });
    return child;
  } });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    await rm(directory, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const sessionResponse = await fetch(`${base}/api/session`, { headers: { 'X-Lab-Client': 'manual' } });
  assert.equal(sessionResponse.status, 200);
  const session = await sessionResponse.json();
  const api = async (endpoint, body, extraHeaders = {}) => {
    const response = await fetch(`${base}/api/${endpoint}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'X-Lab-Client': 'manual', 'X-Lab-Token': session.token,
        ...(body === undefined ? {} : { Origin: base, 'Content-Type': 'application/json' }), ...extraHeaders },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, value: await response.json() };
  };
  const finished = async () => {
    for (let attempt = 0; attempt < 50; attempt++) {
      const { value } = await api('jobs');
      if (value.jobs.every(job => job.status !== 'running')) return value.jobs;
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    assert.fail('Mocked job did not finish.');
  };
  return { root, kit, base, session, api, processes, finished };
}

test('every scenario has a concise test plan; only fixed functional tests are executable', () => {
  assert.deepEqual(Object.keys(testPlans).sort(), stages.map(stage => stage.id).sort());
  for (const stage of stages) {
    const html = renderTestPlan(stage.id);
    assert.ok(html.includes('What proves success?'));
    for (const id of testPlans[stage.id].tests) assert.ok(runnableTests[id]);
  }
  for (const value of Object.values(runnableTests)) {
    assert.ok(['offline', 'http', 'smoke'].includes(value.mode));
    if (value.mode === 'http') assert.ok(value.events <= 7 && value.batchSize <= 4);
  }
  assert.match(renderTestPlan('eventhubs'), /restart the app/);
  assert.match(renderTestPlan('measure'), /60\+ minutes/);
  assert.match(renderTestPlan('producer'), /optional real query/);
});

test('hosted test plans use terminal instructions without local execution controls', () => {
  for (const stage of stages) {
    const hosted = renderTestPlan(stage.id);
    assert.doesNotMatch(hosted, /data-local-test=|data-local-result=|id="local-test-connection"/);
    assert.match(hosted, /no local web server, Node\.js or Python is needed/);
    const local = renderTestPlan(stage.id, { localRunner: true });
    for (const id of testPlans[stage.id].tests) assert.ok(local.includes(`data-local-test="${id}"`));
    assert.match(local, /id="local-test-connection"/);
  }
});

test('static manual never starts a runner session or registers execution handlers', t => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: {
    querySelector: () => null,
    addEventListener: () => assert.fail('Static mode must not register runner handlers.'),
  } });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'document', original);
    else delete globalThis.document;
  });
  const fetch = t.mock.method(globalThis, 'fetch', () => assert.fail('Static mode must not contact a runner or API.'));
  const runner = createTestRunner({ onReport: () => assert.fail('Static mode has no runner reports.') });
  assert.equal(runner.enabled, false);
  runner.mount();
  assert.equal(fetch.mock.callCount(), 0);
});

test('local runner rejects foreign origins, missing tokens, unknown commands and private file requests', async t => {
  const f = await fixture(t);
  assert.equal((await fetch(`${f.base}/api/session`)).status, 403);
  assert.equal((await fetch(`${f.base}/api/session`, { headers: { 'X-Lab-Client': 'manual', Origin: 'https://example.com' } })).status, 403);
  const foreignHostStatus = await new Promise((resolve, reject) => {
    const req = request(`${f.base}/api/session`, { headers: { 'X-Lab-Client': 'manual', Host: 'attacker.example' } }, response => {
      response.resume();
      resolve(response.statusCode);
    });
    req.on('error', reject);
    req.end();
  });
  assert.equal(foreignHostStatus, 403);
  assert.equal((await f.api('jobs', undefined, { 'X-Lab-Token': 'wrong' })).status, 403);
  for (const body of [
    { test: 'deploy', target },
    { test: 'offline', target: null, command: 'anything' },
    { test: 'constructor', target: null },
    { test: 'stateful', target: { ...target, resourceGroup: 'another-group' } },
  ]) assert.ok([400, 409].includes((await f.api('jobs', body)).status));
  assert.equal(f.processes.length, 0);
  for (const url of ['/kit/lab-outputs.json', '/%2e%2e%5cprivate.txt', '/runner.mjs', '/run-local-test.ps1']) {
    const response = await fetch(`${f.base}${url}`);
    assert.notEqual(response.status, 200);
    assert.ok(!(await response.text()).includes('private local file'));
  }
  const html = await (await fetch(f.base)).text();
  assert.match(html, /lab-local-runner/);
  assert.ok(!html.includes(f.session.token));
});

test('runner serializes fixed tests, records expected counts and fails closed on process or protocol errors', async t => {
  const f = await fixture(t);
  let response = await f.api('jobs', { test: 'batch-select', target });
  assert.equal(response.status, 202);
  assert.equal((await f.api('jobs', { test: 'batch-foreach', target })).status, 409);
  const invocation = f.processes[0];
  assert.equal(invocation.command, 'powershell.exe');
  assert.equal(invocation.options.shell, false);
  assert.ok(invocation.args.includes('BatchSelect') && invocation.args.includes('-ExpectedSubscriptionId'));
  invocation.child.finish([{ type: 'result', message: 'Checked synthetic events.', events: 7, calls: 3, verifiedEvents: 7, failures: 0, sendActions: null }]);
  assert.equal((await f.finished())[0].status, 'passed');
  for (const [events, code] of [
    [[{ type: 'result', message: 'Wrong counts.', events: 7, calls: 3, verifiedEvents: 6, failures: 0, sendActions: null }], 0],
    [[], 1],
    [[{ type: 'error', message: 'Explicit failure.' }, { type: 'result', message: 'Not success.', events: 7, calls: 3, verifiedEvents: 7, failures: 0, sendActions: null }], 0],
  ]) {
    response = await f.api('jobs', { test: 'batch-select', target });
    assert.equal(response.status, 202);
    f.processes.at(-1).child.finish(events, code);
    assert.equal((await f.finished())[0].status, 'failed');
  }
});

test('per-event results require matching guided evidence, which is returned without raw terminal streams', async t => {
  const f = await fixture(t);
  const { value } = await f.api('jobs', { test: 'stateful', target });
  const id = value.job.id;
  const report = {
    schemaVersion: 1, evidenceType: 'http-functional', scenario: 'PerEventStateful', workflow: 'wf-perevent-stateful',
    testId: id, events: 4, calls: 4, verifiedEvents: 4, failures: 0,
    startUtc: '2026-01-15T10:00:00Z', endUtc: '2026-01-15T10:00:01Z', status: 'Passed',
    requests: ['info', 'low', 'medium', 'HIGH'].map((inputSeverity, sequence) => ({
      sequence, inputSeverity, verified: true, failureCode: null,
      output: { severity: inputSeverity.toUpperCase(), routedTo: sequence === 3 ? 'sentinel-priority' : 'sentinel-default' },
    })),
  };
  await writeFile(path.join(f.kit, 'evidence', `guided-${id}.json`), JSON.stringify(report));
  f.processes[0].child.stderr.write('https://private.example/?sig=secret');
  f.processes[0].child.finish([{ type: 'result', message: 'Verified.', events: 4, calls: 4, verifiedEvents: 4, failures: 0, sendActions: null }]);
  let jobs = await f.finished();
  assert.equal(jobs[0].status, 'passed');
  assert.deepEqual(jobs[0].report, report);
  assert.ok(!JSON.stringify(jobs).includes('sig=secret'));
  await f.api('jobs', { test: 'stateful', target });
  f.processes[1].child.finish([{ type: 'result', message: 'Missing evidence.', events: 4, calls: 4, verifiedEvents: 4, failures: 0, sendActions: null }]);
  jobs = await f.finished();
  assert.equal(jobs[0].status, 'failed');
  assert.match(jobs[0].messages.at(-1), /missing or invalid/);
});

test('offline checks remain available without deployment outputs, and context changes require reconfirmation', async t => {
  const f = await fixture(t);
  await rm(path.join(f.kit, 'lab-outputs.json'));
  assert.equal((await f.api('jobs', { test: 'batch-select', target })).status, 409);
  assert.equal((await f.api('jobs', { test: 'offline', target: null })).status, 202);
  assert.ok(!f.processes[0].args.includes('-ExpectedSubscriptionId'));
  f.processes[0].child.finish([{ type: 'result', message: 'Offline checks passed.' }]);
  assert.equal((await f.finished())[0].status, 'passed');
});

test('PowerShell wrapper executes mocked offline and HTTP contracts and reports explicit failures', { skip: process.platform !== 'win32' }, async t => {
  const f = await fixture(t);
  await mkdir(path.join(f.kit, 'scripts'));
  await writeFile(path.join(f.root, 'run-local-test.ps1'), await readFile(new URL('./run-local-test.ps1', import.meta.url)));
  await writeFile(path.join(f.kit, 'scripts', 'lab-common.ps1'), `function Invoke-LabAz { param($Arguments) '${target.subscriptionId}' }`);
  await writeFile(path.join(f.kit, 'scripts', 'test-local.ps1'), "Write-Host 'PASS: 4 local checks. No Azure operations.'");
  await writeFile(path.join(f.kit, 'scripts', 'run-tests.ps1'), `
param($ResourceGroup,$SubscriptionId,$Scenario,$Events,$BatchSize,$TestId,$ChunkSize,[switch]$Guided)
Write-Host 'private callback must never be streamed'
[pscustomobject]@{ Events=[int]$Events; Calls=3; VerifiedEvents=[int]$Events; Failures=0 }
`);
  const invoke = args => spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-File', path.join(f.root, 'run-local-test.ps1'),
    '-TestId', 'ui-11111111111111111111111111111111', ...args], { encoding: 'utf8' });
  const offline = invoke(['-Mode', 'offline']);
  assert.equal(offline.status, 0, offline.stderr);
  assert.equal(JSON.parse(offline.stdout.trim().split(/\r?\n/).at(-1)).type, 'result');
  const args = ['-Mode', 'http', '-Scenario', 'BatchSelect', '-Events', '7', '-BatchSize', '3',
    '-ExpectedSubscriptionId', target.subscriptionId, '-ExpectedResourceGroup', target.resourceGroup, '-ExpectedLogicAppName', target.logicAppName];
  const http = invoke(args);
  assert.equal(http.status, 0, http.stderr);
  assert.ok(!http.stdout.includes('private callback'));
  assert.equal(JSON.parse(http.stdout.trim().split(/\r?\n/).at(-1)).verifiedEvents, 7);
  await writeFile(path.join(f.kit, 'scripts', 'run-tests.ps1'), "throw 'private failure details'");
  const failed = invoke(args);
  assert.equal(failed.status, 1);
  assert.ok(!failed.stdout.includes('private failure details'));
  assert.equal(JSON.parse(failed.stdout.trim().split(/\r?\n/).at(-1)).type, 'error');
});
