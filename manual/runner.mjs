import http from 'node:http';
import path from 'node:path';
import { readFile, realpath } from 'node:fs/promises';
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runnableTests } from './test-plans.mjs';
import { parseGuidedReport } from './guided.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const guid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const mime = { '.html': 'text/html', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.zip': 'application/zip' };

class RequestError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

async function deploymentContext(kit) {
  try {
    const outputs = JSON.parse(await readFile(path.join(kit, 'lab-outputs.json'), 'utf8'));
    const context = Object.fromEntries(['subscriptionId', 'resourceGroup', 'logicAppName'].map(key => [key, outputs[key]?.value]));
    if (!guid.test(context.subscriptionId) || /^0{8}-/.test(context.subscriptionId) ||
        typeof context.resourceGroup !== 'string' || !/^[\w().-]{1,90}$/.test(context.resourceGroup) ||
        typeof context.logicAppName !== 'string' || !/^[a-zA-Z0-9-]{1,60}$/.test(context.logicAppName)) {
      return { ready: false, message: 'Deployment outputs are incomplete. Complete Prepare first.' };
    }
    return { ready: true, ...context };
  } catch (error) {
    if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error;
    return { ready: false, message: 'No usable kit\\lab-outputs.json. Complete Prepare first; never paste its contents into the website.' };
  }
}

function sameTarget(left, right) {
  return left && right && Object.keys(left).length === 3 &&
    ['subscriptionId', 'resourceGroup', 'logicAppName'].every(key => left[key] === right[key]);
}

async function requestJson(request) {
  let body = '';
  for await (const chunk of request) {
    body += chunk;
    if (Buffer.byteLength(body) > 4096) throw new RequestError(413, 'Request too large.');
  }
  try { return JSON.parse(body); }
  catch { throw new RequestError(400, 'Expected a JSON request.'); }
}

export function createRunnerServer({ root = here, spawnProcess = spawn, timeoutMs = 20 * 60 * 1000 } = {}) {
  const kit = path.resolve(root, '..', 'kit');
  const dist = path.join(root, 'dist');
  const token = randomBytes(32).toString('hex');
  const jobs = new Map();
  let active = null;
  let child = null;
  const json = (response, status, value) => {
    response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    response.end(JSON.stringify(value));
  };
  const server = http.createServer(async (request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('X-Frame-Options', 'DENY');
    response.setHeader('Referrer-Policy', 'no-referrer');
    try {
      const host = `127.0.0.1:${server.address().port}`;
      const origin = `http://${host}`;
      if (request.headers.host !== host || request.headers.origin && request.headers.origin !== origin ||
          request.headers['sec-fetch-site'] === 'cross-site') {
        throw new RequestError(403, 'Use this runner directly at its 127.0.0.1 address.');
      }
      const url = new URL(request.url, origin);
      if (url.pathname.startsWith('/api/')) {
        if (request.headers['x-lab-client'] !== 'manual') throw new RequestError(403, 'Local manual client required.');
        if (url.pathname === '/api/session' && request.method === 'GET') {
          json(response, 200, { token, context: await deploymentContext(kit), jobs: [...jobs.values()] });
          return;
        }
        const supplied = Buffer.from(request.headers['x-lab-token'] || '');
        const expected = Buffer.from(token);
        if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) throw new RequestError(403, 'Runner session expired. Reload the local manual.');
        if (url.pathname === '/api/jobs' && request.method === 'GET') {
          json(response, 200, { jobs: [...jobs.values()] });
          return;
        }
        if (url.pathname !== '/api/jobs' || request.method !== 'POST') throw new RequestError(404, 'Unknown runner operation.');
        if (request.headers.origin !== origin || request.headers['content-type'] !== 'application/json') throw new RequestError(403, 'Same-origin JSON confirmation required.');
        const body = await requestJson(request);
        if (!body || Array.isArray(body) || Object.keys(body).sort().join(',') !== 'target,test' ||
            typeof body.test !== 'string' || !Object.hasOwn(runnableTests, body.test)) {
          throw new RequestError(400, 'Choose a predefined test. Commands and custom parameters are not accepted.');
        }
        const test = runnableTests[body.test];
        const context = test.mode === 'offline' ? null : await deploymentContext(kit);
        if (test.mode === 'offline' ? body.target !== null : !context.ready || !sameTarget(body.target, context)) {
          throw new RequestError(409, 'Deployment target changed or is unavailable. Reload and confirm the target again.');
        }
        if (active) throw new RequestError(409, 'Another test is running. Wait for its result; do not send duplicate requests.');
        const job = {
          id: `ui-${randomUUID().replaceAll('-', '')}`, test: body.test, target: body.target,
          status: 'running', startUtc: new Date().toISOString(),
          messages: ['Starting a predefined test. Raw terminal output is not sent to the browser.'],
        };
        active = job;
        jobs.set(body.test, job);
        run(job, test, context);
        json(response, 202, { job });
        return;
      }
      if (!['GET', 'HEAD'].includes(request.method)) throw new RequestError(405, 'Read-only static files.');
      const requested = decodeURIComponent(url.pathname);
      const candidate = path.resolve(dist, `.${requested === '/' ? '/index.html' : requested}`);
      const base = await realpath(dist);
      let file;
      try { file = await realpath(candidate); }
      catch (error) { if (error.code === 'ENOENT' || error.code === 'ENOTDIR') throw new RequestError(404, 'File not found.'); throw error; }
      if (!file.startsWith(`${base}${path.sep}`)) throw new RequestError(403, 'File outside published manual.');
      let content = await readFile(file);
      if (path.basename(file) === 'index.html') {
        content = Buffer.from(content.toString('utf8').replace('</head>', '<meta name="lab-local-runner" content="enabled"></head>'));
      }
      response.writeHead(200, { 'Content-Type': `${mime[path.extname(file)] || 'text/plain'}; charset=utf-8` });
      response.end(request.method === 'HEAD' ? undefined : content);
    } catch (error) {
      if (!(error instanceof RequestError)) console.error('Local runner request failed:', error.code || error.name);
      json(response, error instanceof RequestError ? error.status : 500,
        { error: error instanceof RequestError ? error.message : 'Local runner could not complete the request. Check local file access and restart it.' });
    }
  });

  function run(job, test, context) {
    const args = ['-NoLogo', '-NoProfile', '-NonInteractive', '-File', path.join(root, 'run-local-test.ps1'),
      '-Mode', test.mode, '-TestId', job.id];
    if (context) args.push('-ExpectedSubscriptionId', context.subscriptionId, '-ExpectedResourceGroup', context.resourceGroup, '-ExpectedLogicAppName', context.logicAppName);
    if (test.mode === 'http') args.push('-Scenario', test.scenario, '-Events', String(test.events), '-BatchSize', String(test.batchSize));
    let process;
    let timer;
    let buffer = '';
    let bytes = 0;
    let result = null;
    let reportedFailure = null;
    let settled = false;
    const finish = async (code, failure) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      failure ||= reportedFailure;
      if (test.guidedStage) {
        try {
          const raw = await readFile(path.join(kit, 'evidence', `guided-${job.id}.json`), 'utf8');
          const report = parseGuidedReport(raw, test.guidedStage);
          if (report.testId !== job.id || report.events !== test.events) throw new Error('Report identity or workload mismatch.');
          job.report = report;
        } catch (error) {
          if (code === 0 || error.code !== 'ENOENT') failure = 'Guided evidence is missing or invalid. Do not treat this attempt as verified.';
        }
      }
      job.status = code === 0 && result && !failure ? 'passed' : 'failed';
      job.endUtc = new Date().toISOString();
      if (result) job.result = result;
      if (job.status === 'failed') job.messages.push(failure || 'Test failed or returned no verified result. Inspect the matching TestId and private evidence before retrying.');
      if (job.report?.failures && job.status === 'passed') {
        job.status = 'failed';
        job.messages.push('Guided evidence reports failed requests. Inspect the request details.');
      }
      active = null;
      child = null;
    };
    try {
      process = spawnProcess('powershell.exe', args, { cwd: kit, windowsHide: true, shell: false, stdio: ['ignore', 'pipe', 'pipe'] });
      child = process;
      timer = setTimeout(() => {
        process.kill();
        void finish(null, 'Local test exceeded 20 minutes. In-flight Azure work may continue. Inspect TestId before retrying.');
      }, timeoutMs);
      process.stdout.on('data', chunk => {
        if (settled) return;
        bytes += chunk.length;
        if (bytes > 128 * 1024) { process.kill(); void finish(null, 'Runner output exceeded its safety limit. Inspect local test scripts.'); return; }
        buffer += chunk.toString('utf8');
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop();
        for (const line of lines) {
          if (!line.trim()) continue;
          try {
            const event = JSON.parse(line);
            if (!['progress', 'result', 'error'].includes(event.type) || typeof event.message !== 'string' || event.message.length > 700) throw new Error('Unexpected runner event.');
            if (job.messages.length < 30) job.messages.push(event.message);
            if (event.type === 'result') {
              if (result) throw new Error('Duplicate result.');
              if (test.mode === 'http' && (event.events !== test.events || event.verifiedEvents !== test.events || event.failures !== 0 ||
                  event.calls !== Math.ceil(test.events / test.batchSize) ||
                  (test.scenario.startsWith('Producer') ? event.sendActions !== (job.test === 'producer-batch' ? 2 : 4) : event.sendActions !== null))) throw new Error('Inconsistent test result.');
              result = Object.fromEntries(['message', 'events', 'calls', 'verifiedEvents', 'failures', 'sendActions'].filter(key => Object.hasOwn(event, key)).map(key => [key, event[key]]));
            }
            if (event.type === 'error') reportedFailure = event.message;
          } catch {
            process.kill();
            void finish(null, 'Invalid runner protocol. Raw output was withheld; inspect the local wrapper.');
            return;
          }
        }
      });
      process.stderr.on('data', () => {
        if (!job.messages.includes('PowerShell reported a diagnostic. Raw details are withheld to protect local and Azure credentials.')) {
          job.messages.push('PowerShell reported a diagnostic. Raw details are withheld to protect local and Azure credentials.');
        }
      });
      process.once('error', () => { void finish(null, 'Could not start PowerShell. Use Windows PowerShell 5.1+ and restart the local runner.'); });
      process.once('close', code => { void finish(code, buffer.trim() ? 'Incomplete runner output. Inspect local evidence before retrying.' : undefined); });
    } catch {
      void finish(null, 'Could not launch the predefined test. Verify local PowerShell and kit access.');
    }
  }
  server.on('close', () => { child?.kill(); });
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  if (process.platform !== 'win32') throw new Error('Integrated execution requires Windows PowerShell. Use npm run preview for browser-only learning.');
  const port = process.argv[2] === undefined ? 4174 : Number(process.argv[2]);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Choose a local port from 1024 to 65535, for example npm run lab -- 4187.');
  const server = createRunnerServer();
  server.on('error', error => { console.error(`Local runner could not start: ${error.code}. Stop the conflicting listener or use browser-only preview.`); process.exitCode = 1; });
  server.listen(port, '127.0.0.1', () => {
    console.log(`Local lab: http://127.0.0.1:${server.address().port}/#home`);
    console.log('Predefined tests only. Azure tests require in-page target confirmation. No deployment or deletion endpoints.');
    console.log('Keep this terminal open. Ctrl+C stops the runner, not already-started Azure work.');
  });
  process.once('SIGINT', () => { server.closeAllConnections(); server.close(); });
}
