import test from 'node:test';
import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { defaults, kitArchive, stages, instructions, quotePowerShell, workingDirectory, setup, validateSettings } from './data.mjs';
import { parseState, escapeHtml, selectedStage, renderStageNavigation } from './app.mjs';
import { batchModel, measurementModel, transformDemoEvent, createExplorer, renderExplorer, updateExplorer, traceAction, simulationModel } from './visuals.mjs';
import { learningPaths, workflows, searchStages, renderHome, renderReference, renderSetupStart, renderSetupTask, setupTasks, renderSetupChecklist } from './guide.mjs';
import { architecturePaths, decisionFields, scenarioGoals, parseDecisionDraft, decisionMarkdown, renderMission, renderArchitecturePath, renderExperiment, renderDecision, labSequence, exerciseGuidance, coreInstructions, renderExerciseGuidance, renderJourneyNavigation } from './journey.mjs';
import { guidedScenarios, maximumReportBytes, parseGuidedReport, guidedPrediction, guidedEvidence, renderGuidedLab, renderGuidedResult } from './guided.mjs';

function guidedFixture(stageId = 'hybrid', failed = false) {
  const config = guidedScenarios[stageId];
  return {
    schemaVersion: 1, evidenceType: 'http-functional', scenario: config.scenario, workflow: config.workflow,
    testId: 'synthetic-browser-check', events: 4, calls: 4, verifiedEvents: failed ? 3 : 4, failures: failed ? 1 : 0,
    startUtc: '2026-01-15T10:00:00.1234567Z', endUtc: '2026-01-15T10:00:02.1234567Z', status: failed ? 'Failed' : 'Passed',
    requests: ['info', 'low', 'medium', 'HIGH'].map((inputSeverity, sequence) => ({
      sequence, inputSeverity, verified: !(failed && sequence === 0), failureCode: failed && sequence === 0 ? 'http-request' : null,
      output: failed && sequence === 0 ? null : { severity: inputSeverity.toUpperCase(), routedTo: sequence === 3 ? 'sentinel-priority' : 'sentinel-default' },
    })),
  };
}

test('home separates track selection from starting and matches the selected track', () => {
  const home = renderHome(parseState('{}'));
  assert.match(home, /data-lab-mode="live" aria-pressed="true"/);
  assert.match(home, /class="primary" data-stage="prepare">Start: Prepare/);
  assert.doesNotMatch(home, /data-start-stage=|data-path=/);
  assert.ok(home.includes('kit\\scripts') && home.includes('.\\start-lab.ps1'));
  assert.match(home, /Initialize once per new terminal/);
  assert.doesNotMatch(home, /class="primary" data-page="mission"/);
  const unset = renderSetupStart(null);
  for (const page of [home, unset]) assert.ok(page.includes(`href="./${kitArchive}" download`));
  assert.match(unset, /does not navigate away or run anything/);
  assert.doesNotMatch(unset, /Before instruction 1: collect/);
  assert.match(renderSetupStart('existing'), /Ask the owner for lab-outputs\.json/);
  assert.match(renderSetupStart('new'), /launcher creates lab-outputs\.json/);
  const simulation = renderHome(parseState('{"labMode":"simulation"}'));
  assert.doesNotMatch(simulation, /start-lab\.ps1|data-setup-check=/);
  assert.match(simulation, /class="primary" data-stage="event">Start: The event/);
  assert.match(simulation, /No download, subscription, sign-in or terminal/);
  assert.match(simulation, /A simulated outcome is not Azure verification/);
});

test('track and setup reminders survive reload without promoting learning to live evidence', () => {
  const saved = parseState(JSON.stringify({
    labMode: 'simulation', setupChecks: ['kit', 'kit', 'tools', 'unknown'],
    checks: ['stateful:0'], reviewedSteps: ['event:0'],
  }));
  assert.equal(saved.labMode, 'simulation');
  assert.deepEqual(saved.setupChecks, ['kit', 'tools']);
  assert.deepEqual(saved.checks, ['stateful:0']);
  assert.deepEqual(saved.reviewedSteps, ['event:0']);
  assert.equal(parseState('{}').labMode, 'live');
  assert.equal(parseState('{"labMode":"unknown","setupChecks":false}').labMode, 'live');
  assert.deepEqual(parseState('{"setupChecks":false}').setupChecks, []);
  const checklist = renderSetupChecklist(saved.setupChecks);
  assert.match(checklist, /2 remaining/);
  assert.match(checklist, /does not verify Azure, skip launcher checks or approve deployment/);
  assert.doesNotMatch(checklist, /data-check=/);
  assert.match(renderSetupChecklist(setupTasks.map(([id]) => id)), /0 remaining/);
});

test('retiring Prepare instructions does not mark the launcher reviewed or clear other progress', () => {
  const saved = parseState(JSON.stringify({ reviewedSteps: ['prepare:0', 'prepare:1', 'event:0'], checks: ['event:0'] }));
  assert.deepEqual(saved.reviewedSteps, ['event:0']);
  assert.deepEqual(saved.checks, ['event:0']);
  assert.deepEqual(parseState('{"reviewedSteps":["prepare:launcher"]}').reviewedSteps, ['prepare:launcher']);
});

test('guided launcher is included in manual source files and describes safe first-run flow', async () => {
  const launcher = await readFile(fileURLToPath(new URL('../kit/scripts/start-lab.ps1', import.meta.url)), 'utf8');
  const build = await readFile(fileURLToPath(new URL('./build.mjs', import.meta.url)), 'utf8');
  assert.match(build, /reference\/scripts\/start-lab\.ps1/);
  for (const text of ['test-local.ps1', 'account list', 'account set', 'lab-outputs.json',
    "Type DEPLOY only if you have approval", "Type RUN to send four synthetic events",
    'Wait-ForLabWorkflow', '-le 15', "'Healthy'", 'PerEventStateful', '-Guided']) {
    const expected = text === 'account set' ? "'account','set'" : text;
    assert.ok(launcher.includes(expected), `Guided launcher missing ${text}`);
  }
  assert.match(launcher, /catch \{/);
  assert.ok(launcher.indexOf('& $testScript') < launcher.indexOf("Get-Command az"));
});

test('home keeps reference material outside the single exercise path', () => {
  const home = renderHome(parseState('{}'));
  for (const summary of ['Background and reference / optional', 'Pattern inspiration']) {
    assert.ok(home.includes(`<details class="secondary-panel"><summary>${summary}</summary>`) ||
      home.includes(`<details class="secondary-panel">\n      <summary>${summary}</summary>`));
  }
  assert.doesNotMatch(home, /data-path=/);
  const roadmap = home.match(/<ol class="lab-roadmap">([\s\S]*?)<\/ol>/)[1];
  assert.deepEqual([...roadmap.matchAll(/data-stage="([^"]+)"/g)].map(match => match[1]), labSequence('live').map(stage => stage.id));
});

test('exercise navigation covers all topics once and keeps simulation out of setup', () => {
  const live = labSequence('live');
  assert.deepEqual(new Set(live.map(stage => stage.id)), new Set(stages.map(stage => stage.id)));
  assert.ok(live.findIndex(stage => stage.id === 'producer') < live.findIndex(stage => stage.id === 'eventhubs'));
  for (const mode of ['live', 'simulation']) {
    const sequence = labSequence(mode);
    assert.equal(new Set(sequence).size, sequence.length);
    for (const [index, stage] of sequence.entries()) {
      const nav = renderJourneyNavigation(stage, mode);
      if (index > 0) assert.ok(nav.includes(`data-stage="${sequence[index - 1].id}"`));
      if (index < sequence.length - 1) assert.ok(nav.includes(`data-stage="${sequence[index + 1].id}"`));
      else assert.match(nav, /Return to lab overview/);
    }
  }
  assert.equal(labSequence('simulation')[0].id, 'event');
  assert.ok(!labSequence('simulation').some(stage => stage.id === 'prepare'));
});

test('sidebar exercise shortcuts stay actionable from every exercise and reference page', () => {
  for (const mode of ['live', 'simulation']) {
    const sequence = labSequence(mode);
    for (const currentId of [undefined, 'reference', ...sequence.map(stage => stage.id)]) {
      const { html, count, total } = renderStageNavigation(mode, currentId, ['stateful:0']);
      assert.deepEqual([...html.matchAll(/<button class="stage-link" data-stage="([^"]+)"/g)].map(match => match[1]), sequence.map(stage => stage.id));
      assert.equal(count, sequence.length);
      assert.equal(total, sequence.length);
      assert.doesNotMatch(html, /\bdisabled\b|<div class="stage-link"/);
      assert.equal([...html.matchAll(/aria-current="step"/g)].length, sequence.some(stage => stage.id === currentId) ? 1 : 0);
      if (mode === 'live') assert.match(html, /Stateful baseline<\/span><span class="stage-count">1\/2/);
      else assert.doesNotMatch(html, /stage-count/);
    }
    const filtered = renderStageNavigation(mode, 'prepare', [], 'Event Hubs');
    assert.ok(filtered.count > 0 && filtered.count < filtered.total);
    assert.match(filtered.html, /<button class="stage-link" data-stage="eventhubs"/);
    assert.doesNotMatch(renderStageNavigation(mode, 'prepare', [], 'no matching exercise').html, /data-stage=/);
  }
});

test('resume describes visible core instructions and retained results rather than optional-step indices', () => {
  for (const stageId of ['producer', 'measure']) {
    const stage = stages.find(stage => stage.id === stageId);
    const core = coreInstructions(stage);
    for (const [ordinal, index] of core.entries()) {
      const state = parseState(JSON.stringify({ lastStage: stageId, positions: { [stageId]: index } }));
      assert.match(renderHome(state), new RegExp(`Instruction ${ordinal + 1} of ${core.length}`));
      const results = renderHome(state, { reviewing: true });
      assert.match(results, /Results and checkpoints/);
      assert.doesNotMatch(results, /\/ Instruction \d+ of/);
    }
    const optional = exerciseGuidance[stageId].optional[0];
    assert.match(renderHome(parseState(JSON.stringify({ lastStage: stageId, positions: { [stageId]: optional } }))), new RegExp(`Instruction 1 of ${core.length}`));
  }
});

test('required instructions exclude costly extensions but preserve original progress indices', () => {
  for (const stage of stages) {
    const core = coreInstructions(stage);
    const optional = exerciseGuidance[stage.id].optional ?? [];
    assert.ok(core.length > 0);
    assert.equal(new Set([...core, ...optional]).size, stage.steps.length);
    assert.equal(core.length + optional.length, stage.steps.length);
    assert.ok(optional.every(index => index >= 0 && index < stage.steps.length && !core.includes(index)));
  }
  const producer = stages.find(stage => stage.id === 'producer');
  const producerCore = coreInstructions(producer).map(index => producer.steps[index].code ?? '').join('\n');
  assert.doesNotMatch(producerCore, /deploy-real-query|seed-query-data|measure\.ps1/);
  assert.match(producerCore, /ProducerForeach[\s\S]*ProducerBatch[\s\S]*ProducerHybrid/);
  const measure = stages.find(stage => stage.id === 'measure');
  const measurementCore = coreInstructions(measure).map(index => measure.steps[index].code ?? '').join('\n');
  assert.match(measurementCore, /measure\.ps1[\s\S]*export-evidence-pack\.ps1/);
  assert.doesNotMatch(measurementCore, /deploy\.ps1|get-storage-rates|estimate-cost/);
  const state = parseState('{"positions":{"producer":3,"measure":8},"reviewedSteps":["producer:3","measure:8"]}');
  assert.equal(state.positions.producer, 3);
  assert.deepEqual(state.reviewedSteps, ['producer:3', 'measure:8']);
});

test('producer walkthrough explains sends and chunk children rather than the unrelated mapping model', () => {
  const view = renderExplorer('producer', createExplorer('producer'));
  assert.match(view, /Event Hubs producer-out/);
  assert.match(view, /3 parents \+ 6 children/);
  assert.match(view, /150 Send event in memory/);
  assert.match(view, /6 Send Multiple Events/);
  assert.doesNotMatch(view, /data-explorer-choice="pattern"|Inner Compose executions/);
  assert.match(view, /not observed Azure results/);
});

test('every exercise specifies execution timing, skip guidance, success and failure handling', () => {
  for (const stage of stages) {
    const live = renderExerciseGuidance(stage, 'live');
    for (const field of ['where', 'when', 'run', 'skip', 'ready', 'stop']) assert.ok(exerciseGuidance[stage.id][field], `${stage.id}: ${field}`);
    for (const label of ['Your task', 'Do not repeat / not needed', 'Ready to continue when', 'If something fails']) assert.ok(live.includes(label));
    const simulation = renderExerciseGuidance(stage, 'simulation');
    assert.match(simulation, /Browser only &middot; no scripts/);
    assert.doesNotMatch(simulation, /start-lab\.ps1|run-tests\.ps1|deploy\.ps1/);
  }
  assert.match(renderExerciseGuidance(stages.find(stage => stage.id === 'stateful'), 'live'), /Reuse its successful guided report/);
  assert.match(renderExerciseGuidance(stages[0], 'live'), /KeyBasedAuthenticationNotPermitted/);
});

test('focused guided reports and worksheet keep required work inline without navigation detours', () => {
  for (const stageId of Object.keys(guidedScenarios)) {
    const report = guidedFixture(stageId);
    const html = renderGuidedLab(stageId, '', undefined, report, { focused: true });
    assert.match(html, /id="guided-report-file"/);
    assert.match(html, /Imported report declares PASS/);
    assert.doesNotMatch(html, /data-page=|data-stage=|data-jump=|data-show-explorer/);
  }
  const worksheet = renderDecision({ evidence: 'Synthetic comparison' }, { focused: true });
  assert.match(worksheet, /data-decision-field="evidence"/);
  assert.match(worksheet, /Synthetic comparison/);
  assert.match(worksheet, /data-download-decision/);
  assert.doesNotMatch(worksheet, /data-page=|data-stage=|data-jump=/);
  for (const choice of [null, 'existing', 'new']) {
    assert.doesNotMatch(renderSetupStart(choice), /data-jump=|data-instruction=|data-stage=/);
  }
});

test('lean lab keeps security-data decisions central without defaulting to hybrid', () => {
  const home = renderHome(parseState('{}'));
  const mission = renderMission();
  for (const text of ['synthetic security telemetry', 'durable', 'verified event']) assert.ok(home.includes(text));
  assert.match(mission, /data-architecture="landing" aria-pressed="true"/);
  for (const text of ['Raw landing', 'SOC access', 'Workflow processing', 'Event Hubs Capture', 'independent consumers']) assert.ok(mission.includes(text));
  assert.match(mission, /<details class="secondary-panel"><summary>Coverage and production follow-up/);
  assert.deepEqual(Object.keys(scenarioGoals).sort(), stages.map(stage => stage.id).sort());
  assert.match(scenarioGoals.measure, /do not prove a lower bill/);
});

test('scenario separates cost-mechanics experiments from topology assumptions and follow-up work', () => {
  const mission = renderMission();
  for (const text of ['backing Storage', 'storage transactions per verified event', 'isolated Azure lab',
    'evidence pack', 'data-request list', 'Retention and plan sizing need separate controlled experiments',
    'not the topology deployed by this lab', 'does not connect to Sentinel',
    'Customer issue in plain language', 'high-volume producer pattern', 'Testing journey (run in order)',
    'Reference pattern and lab test', 'Recurrence + log query', 'Stateful For each row',
    'Send event to Event Hubs', 'Lab producer module', 'Event Hubs producer-out',
    'Synthetic sender', 'Logic Apps Standard receives events', 'Isolated approximation, not the same workflow',
    'an HTTP trigger replaces Recurrence', 'a synthetic Select replaces Run query and list results',
    'no Sentinel connection or end-to-end raw-data delivery is tested.']) {
    assert.ok(mission.includes(text), `Missing scenario boundary: ${text}`);
  }
  assert.equal(architecturePaths.find(path => path.id === 'distribution').title, 'Distribute a raw stream');
  assert.match(renderArchitecturePath('distribution'), /Independent Event Hubs consumers/);
  const draft = { next: 'Request synthetic workload sizes and plan configuration.' };
  assert.ok(renderDecision(draft).includes(draft.next));
  assert.ok(decisionMarkdown(draft).includes(draft.next));
});

test('lean decision form keeps four main answers and preserves all advanced draft fields', () => {
  const draft = { placement: 'Synthetic placement', requirements: 'Synthetic constraints', operations: 'Synthetic owner' };
  const markup = renderDecision(draft);
  const advanced = markup.slice(markup.indexOf('<details class="secondary-panel" id="decision-advanced">'), markup.indexOf('</form>'));
  for (const id of ['placement', 'design', 'evidence', 'next']) assert.ok(!advanced.includes(`data-decision-field="${id}"`));
  for (const id of ['requirements', 'prediction', 'risks', 'operations']) assert.ok(advanced.includes(`data-decision-field="${id}"`));
  assert.ok(advanced.includes(draft.requirements) && advanced.includes(draft.operations));
  assert.ok(decisionMarkdown(draft).includes(draft.operations));
  assert.match(markup, /unencrypted/);
});

test('setup alternatives use the guided launcher and preserve explicit billable deployment gate', () => {
  const stage = stages.find(stage => stage.id === 'prepare');
  const rendered = [];
  const block = code => { rendered.push(code); return `<pre>${escapeHtml(code)}</pre>`; };
  const unset = renderSetupTask(null, stage, block);
  assert.deepEqual(rendered, []);
  assert.match(unset, /No deployment or file-check command is shown until you choose/);
  const shared = renderSetupTask('existing', stage, block);
  assert.deepEqual(rendered, [stage.steps.at(-1).code]);
  assert.match(shared, /Ask the owner/);
  assert.doesNotMatch(shared, /deploy.ps1|-ApproveCosts/);
  assert.match(shared, /start-lab\.ps1/);
  rendered.length = 0;
  const personal = renderSetupTask('new', stage, block);
  assert.equal(rendered.length, 1);
  assert.ok(rendered.includes(stage.steps.at(-1).code));
  assert.doesNotMatch(personal, /deploy\.ps1|-ApproveCosts/);
  assert.match(personal, /type <code>DEPLOY<\/code>/);
  assert.match(personal, /Do not disable policies/);
});

test('guided setup stage is one launcher action with clear context and cost gates', () => {
  const stage = stages.find(stage => stage.id === 'prepare');
  assert.equal(stage.steps.length, 1);
  assert.equal(instructions.prepare.length, 1);
  assert.match(stage.steps[0].code, /start-lab\.ps1/);
  assert.match(instructions.prepare[0].actions.join(' '), /four synthetic stateful events/);
  assert.match(renderSetupStart('new'), /type DEPLOY/);
  assert.match(renderSetupStart('existing'), /will not deploy resources/);
});

test('guided imports accept matching success and failed reports, including PowerShell UTF8 BOM', () => {
  for (const stageId of Object.keys(guidedScenarios)) {
    for (const failed of [false, true]) {
      const fixture = guidedFixture(stageId, failed);
      assert.deepEqual(parseGuidedReport(`\uFEFF${JSON.stringify(fixture)}`, stageId), fixture);
      const markup = renderGuidedResult(stageId, fixture);
      assert.match(markup, /Not collected/);
      assert.match(markup, /not independently authenticated/);
      if (failed) {
        assert.match(markup, /declares FAIL/);
        assert.match(markup, /Correlate with TestId before retrying/);
        assert.match(markup, /Not verified/);
      } else assert.match(markup, /declares PASS/);
    }
  }
});

test('guided imports reject wrong-stage, malformed, oversized and private extra fields', () => {
  assert.throws(() => parseGuidedReport(JSON.stringify(guidedFixture()), 'stateful'), /does not match/);
  assert.throws(() => parseGuidedReport('{"callback":"private malformed', 'hybrid'), /Invalid JSON/);
  assert.throws(() => parseGuidedReport(' '.repeat(maximumReportBytes + 1), 'hybrid'), /1 MiB/);
  for (const mutate of [
    r => { r.callbackUrl = 'https://example.invalid/?sig=private'; },
    r => { r.requests[0].rawResponse = { private: 'do not import' }; },
    r => { r.requests[0].output.resourceGroup = 'private'; },
    r => { r.testId = '<img src=x onerror=alert(1)>'; },
    r => { r.schemaVersion = 2; },
  ]) {
    const report = guidedFixture();
    mutate(report);
    assert.throws(() => parseGuidedReport(JSON.stringify(report), 'hybrid'));
  }
});

test('guided imports reject inconsistent counts, output, identity and UTC windows', () => {
  for (const mutate of [
    r => { r.calls = 3; }, r => { r.events = 0; }, r => { r.failures = 1; },
    r => { r.verifiedEvents = '4'; }, r => { r.status = 'Failed'; },
    r => { r.requests.pop(); }, r => { r.requests[0].sequence = 1; },
    r => { r.requests[0].inputSeverity = 'HIGH'; },
    r => { r.requests[0].output.severity = 'info'; },
    r => { r.requests[3].output.routedTo = 'sentinel-default'; },
    r => { r.requests[0].failureCode = 'http-request'; },
    r => { r.startUtc = '2026-02-30T10:00:00Z'; },
    r => { r.endUtc = '2026-01-15T09:00:00Z'; },
    r => { r.startUtc = '2026-01-15T10:00:00+00:00'; },
  ]) {
    const report = guidedFixture();
    mutate(report);
    assert.throws(() => parseGuidedReport(JSON.stringify(report), 'hybrid'));
  }
  for (const failureCode of ['output-validation', 'processed-count', 'event-count', 'duplicate-sequence', 'transformation']) {
    const report = guidedFixture('hybrid', true);
    report.requests[0].failureCode = failureCode;
    assert.equal(parseGuidedReport(JSON.stringify(report), 'hybrid').failures, 1);
  }
  const report = guidedFixture('hybrid', true);
  report.requests[0].failureCode = 'private raw error';
  assert.throws(() => parseGuidedReport(JSON.stringify(report), 'hybrid'), /supported failure code/);
});

test('guided predictions and worksheet handoff do not claim observed internal run counts', () => {
  assert.match(guidedPrediction('hybrid', '8'), /Prediction matches/);
  assert.match(guidedPrediction('hybrid', '4'), /Revisit/);
  assert.match(guidedPrediction('stateless', '4'), /Prediction matches/);
  const evidence = guidedEvidence(guidedFixture());
  assert.match(evidence, /not independently authenticated/);
  assert.match(evidence, /run counts were not collected/);
  assert.match(evidence, /not a benchmark/);
  const markup = renderGuidedLab('hybrid', '<pre>configured command</pre>');
  assert.match(markup, /id="guided-report-file"/);
  assert.match(markup, /<details class="task-extra"><summary>Optional: predict workflow runs/);
  assert.match(markup, /Functional check, not a benchmark/);
  assert.match(markup, /No result imported/);
  assert.equal(renderGuidedLab('batch', ''), '');
});

test('payload journey shows missing-field default and no fabricated output on failure', () => {
  const explorer = createExplorer('hybrid');
  updateExplorer(explorer, 'severity', 'missing');
  let markup = renderExplorer('hybrid', explorer);
  assert.match(markup, /field absent/);
  assert.match(markup, /Missing field defaults to INFO/);
  assert.match(markup, /predicted output/);
  assert.match(markup, /separate durable run/);
  assert.match(markup, /not inherited durability/);
  updateExplorer(explorer, 'scenario', 'failure');
  markup = renderExplorer('hybrid', explorer);
  assert.match(markup, /No output: numeric severity fails/);
  assert.match(markup, /No output: this action is skipped/);
});

test('PowerShell guided export satisfies browser import schema', { skip: process.platform !== 'win32' }, () => {
  const runnerPath = fileURLToPath(new URL('../kit/scripts/run-tests.ps1', import.meta.url)).replaceAll("'", "''");
  const script = `
    $ErrorActionPreference = 'Stop'
    $json = New-Object 'System.Collections.Generic.List[string]'
    function Get-Content { param($Path,[switch]$Raw) '{"logicAppName":{"value":"mock-app"},"subscriptionId":{"value":"mock-subscription"},"resourceGroup":{"value":"mock"},"planSku":{"value":"WS1"},"retentionDays":{"value":7},"flowRunTimeoutDays":{"value":90},"maxWorkerLimit":{"value":1}}' }
    function Test-Path { param($LiteralPath) $false }
    function New-Item { param($ItemType,$Path,[switch]$Force) }
    function Set-Content { param($LiteralPath,$Encoding) process { $json.Add([string]$_) } }
    function Export-Csv { param($Path,[switch]$Append,[switch]$NoTypeInformation) process {} }
    function az { $global:LASTEXITCODE = 0; 'https://mock.invalid/callback' }
    function Invoke-RestMethod {
      param($Method,$Uri,$ContentType,$Body,$TimeoutSec,$Headers)
      $request = $Body | ConvertFrom-Json
      $request.severity = $request.severity.ToUpperInvariant()
      $route = 'sentinel-default'
      if ($request.severity -eq 'HIGH') { $route = 'sentinel-priority' }
      $request | Add-Member routedTo $route
      @{ processed = 1; events = @($request) }
    }
    $tokens = $null; $errors = $null
    $runner = [Management.Automation.Language.Parser]::ParseFile('${runnerPath}', [ref]$tokens, [ref]$errors).GetScriptBlock()
    & $runner -ResourceGroup mock -Scenario PerEventHybrid -Events 4 -TestId local -Guided 6>$null | Out-Null
    [Console]::Write($json[0])
  `;
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(parseGuidedReport(result.stdout, 'hybrid').verifiedEvents, 4);
});

test('environment values are validated and quoted without PowerShell interpolation', () => {
  assert.equal(quotePowerShell("C:\\O'Brien\\$lab"), "'C:\\O''Brien\\$lab'");
  assert.equal(validateSettings(defaults), '');
  assert.match(validateSettings({ ...defaults, kitPath: 'relative\\kit' }), /absolute Windows/);
  assert.match(validateSettings({ ...defaults, resourceGroup: "rg'; bad" }), /resource group/);
  assert.match(validateSettings({ ...defaults, kitPath: 'C:\\lab\nbad' }), /single-line/);
  assert.match(validateSettings({ ...defaults, subscriptionId: 'not-a-guid' }), /GUID/);
  const command = setup({ ...defaults, kitPath: "C:\\O'Brien\\$lab" });
  assert.ok(command.includes("$kitPath = 'C:\\O''Brien\\$lab'"));
  assert.ok(command.includes('Set-Location -LiteralPath $kitPath'));
  assert.ok(command.includes('if ($LASTEXITCODE -ne 0)'));
});

test('working directory accepts saved or prompted repo/kit paths, including literal special characters', { skip: process.platform !== 'win32' }, () => {
  const repo = "C:\\Users\\Student\\Downloads\\O'Brien [$lab] renamed";
  const folder = `${repo}\\kit`;
  const cases = [
    { path: '', answer: `"${repo}"`, folder },
    { path: repo, folder },
    { path: folder, folder },
    { path: 'C:\\a different name\\lab files', folder: 'C:\\a different name\\lab files' },
    { path: '\\\\server\\share\\downloaded lab', folder: '\\\\server\\share\\downloaded lab' },
    { path: '', answer: '', folder: null, error: 'No folder provided' },
    { path: 'C:\\wrong folder', folder: null, error: 'Cannot find scripts\\test-local.ps1' },
  ].map(item => ({ ...item, code: workingDirectory({ kitPath: item.path }) }));
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `
    $ErrorActionPreference = 'Stop'
    $cases = [Console]::In.ReadToEnd() | ConvertFrom-Json
    foreach ($case in $cases) {
      & {
        $locations = New-Object 'System.Collections.Generic.List[string]'
        $prompts = New-Object 'System.Collections.Generic.List[string]'
        function Read-Host { param($Prompt) $prompts.Add($Prompt); $case.answer }
        function Test-Path {
          param($LiteralPath,$PathType)
          if ($PathType -ne 'Leaf') { throw 'Kit check must verify a file.' }
          $case.folder -and $LiteralPath -ceq (Join-Path $case.folder 'scripts\\test-local.ps1')
        }
        function Set-Location { param($LiteralPath) $locations.Add($LiteralPath) }
        $caught = $null
        try { & ([scriptblock]::Create($case.code)) 6>$null } catch { $caught = $_.Exception.Message }
        if ($case.error) {
          if (-not $caught -or -not $caught.Contains($case.error) -or $locations.Count) { throw "Wrong folder failure: $caught" }
        } elseif ($caught -or $locations.Count -ne 1 -or $locations[0] -cne $case.folder) { throw "Wrong resolved folder: $caught" }
        if (($case.path -and $prompts.Count) -or (-not $case.path -and $prompts.Count -ne 1)) { throw 'Prompt must be used only for an unset folder.' }
      }
    }
  `], { input: JSON.stringify(cases), encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.match(setup(defaults), /Read-Host/);
  const launcher = stages.find(stage => stage.id === 'prepare').steps[0].code;
  assert.match(launcher, /start-lab\.ps1/);
  assert.doesNotMatch(launcher, /C:\\labs\\/);
  assert.equal(parseState('{}').settings.kitPath, '');
  const former = { ...defaults, kitPath: 'C:\\labs\\logicapps\\kit' };
  assert.equal(parseState(JSON.stringify({ settings: former })).settings.kitPath, '');
  assert.equal(parseState(JSON.stringify({ settings: former, kitPathConfirmed: true })).settings.kitPath, former.kitPath);
  assert.equal(validateSettings({ ...defaults, kitPath: '\\\\server\\share\\repo' }), '');
  assert.equal(parseState(JSON.stringify({ settings: { ...defaults, kitPath: repo } })).settings.kitPath, repo);
});

test('saved progress accepts only known checkpoints and valid quiz answers', () => {
  const saved = parseState(JSON.stringify({ settings: defaults, checks: ['event:0', 'event:0', 'unknown:0'], answers: { event: 1, hybrid: 99 } }));
  assert.deepEqual(saved.checks, ['event:0']);
  assert.deepEqual(saved.answers, { event: 1 });
  assert.throws(() => parseState('{broken'));
  assert.throws(() => parseState('null'));
  assert.throws(() => parseState(JSON.stringify({ settings: { kitPath: 'bad' } })));
  assert.deepEqual(saved.reviewedSteps, []);
  assert.deepEqual(saved.positions, {});
  assert.equal(saved.readingMode, 'guided');
  assert.equal(saved.lastStage, null);
  assert.equal(saved.activePath, null);
  const resumed = parseState(JSON.stringify({
    settings: defaults, reviewedSteps: ['hybrid:1', 'hybrid:1', 'hybrid:99'],
    positions: { hybrid: 2, stateful: 99, event: -1 },
  }));
  assert.deepEqual(resumed.reviewedSteps, ['hybrid:1']);
  assert.deepEqual(resumed.positions, { hybrid: 2 });
  assert.equal(parseState(JSON.stringify({ readingMode: 'walkthrough' })).readingMode, 'walkthrough');
  assert.equal(parseState(JSON.stringify({ readingMode: 'invalid' })).readingMode, 'guided');
  const navigation = parseState(JSON.stringify({ lastStage: 'hybrid', activePath: 'developer', positions: { hybrid: 1 } }));
  assert.equal(navigation.lastStage, 'hybrid');
  assert.equal(navigation.activePath, 'developer');
  const invalidNavigation = parseState(JSON.stringify({ lastStage: '<script>', activePath: 'unknown' }));
  assert.equal(invalidNavigation.lastStage, null);
  assert.equal(invalidNavigation.activePath, null);
  assert.match(renderHome(navigation), /data-resume/);
  assert.match(renderHome(navigation), /Instruction 2 of 3/);
  assert.doesNotMatch(renderHome(invalidNavigation), /data-resume/);
});

test('topic search handles workflow names, terminology, case, and no matches', () => {
  assert.deepEqual(searchStages('   '), stages);
  assert.deepEqual(searchStages('WF-EVENTHUB-BATCH').map(stage => stage.id), ['eventhubs']);
  assert.deepEqual(searchStages('wf-producer-batch-stateful').map(stage => stage.id), ['producer']);
  assert.ok(searchStages('send multiple events').some(stage => stage.id === 'producer'));
  assert.ok(searchStages('for each').some(stage => stage.id === 'batch'));
  assert.ok(searchStages('STORAGE transactions').some(stage => stage.id === 'measure'));
  assert.deepEqual(searchStages('nothing-matches-this-topic'), []);
  assert.deepEqual(searchStages('<script>'), []);
});

test('producer command counts match teaching expectations and measurement denominator', () => {
  const producer = stages.find(stage => stage.id === 'producer');
  for (const scenario of ['ProducerForeach', 'ProducerBatch', 'ProducerHybrid']) {
    const index = producer.steps.findIndex(item => item.code?.includes(`-Scenario ${scenario} `));
    const command = producer.steps[index].code;
    const events = Number(command.match(/-Events (\d+)/)[1]);
    const batchSize = Number(command.match(/-BatchSize (\d+)/)[1]);
    const chunkSize = Number(command.match(/-ChunkSize (\d+)/)?.[1]);
    const calls = Math.ceil(events / batchSize);
    const chunks = Array.from({ length: calls }, (_, index) =>
      Math.ceil(Math.min(batchSize, events - index * batchSize) / chunkSize)).reduce((sum, count) => sum + count, 0);
    const sends = scenario === 'ProducerBatch' ? chunks : events;
    assert.ok(producer.expected.includes(`VerifiedEvents=${events}, Calls=${calls}, Failures=0`));
    assert.ok(instructions.producer[index].verify.includes(`SendActions=${sends}`));
    assert.ok(producer.steps.at(-1).code.includes(`-VerifiedEvents ${events} `));
    if (scenario === 'ProducerHybrid') assert.ok(producer.expected.includes(`${chunks} persisted child calls`));
  }
});

test('hybrid producer step runs a chunked stateless sender', () => {
  const producer = stages.find(stage => stage.id === 'producer');
  const hybrid = producer.steps.find(item => item.code?.includes('-Scenario ProducerHybrid'));
  assert.match(hybrid.code, /-ChunkSize \d+/);
  assert.match(hybrid.text, /stateless child per chunk/);
});

test('learning routes preserve setup and cleanup and reference only available topics and definitions', async () => {
  for (const path of learningPaths) {
    assert.deepEqual(path.stages.slice(0, 2), ['prepare', 'event']);
    assert.equal(path.stages.at(-1), 'conclude');
    assert.equal(new Set(path.stages).size, path.stages.length);
    for (const id of path.stages) assert.ok(stages.some(stage => stage.id === id));
  }
  const sources = new Set(stages.flatMap(stage => stage.sources.map(source => source.name)));
  const reference = renderReference();
  for (const [name, id] of workflows) {
    const definition = `workflows/${name}/workflow.json`;
    assert.ok(stages.some(stage => stage.id === id));
    assert.ok(sources.has(definition), `Reference is not in publication sources: ${definition}`);
    await access(new URL(`../kit/${definition}`, import.meta.url));
    assert.ok(reference.includes(`href="reference/${definition}"`));
  }
});

test('dynamic content escapes markup and unknown stage hashes resolve safely', () => {
  assert.equal(escapeHtml('<img onerror="x">&'), '&lt;img onerror=&quot;x&quot;&gt;&amp;');
  assert.equal(selectedStage('#hybrid').id, 'hybrid');
  assert.equal(selectedStage('#<script>').id, 'prepare');
});

test('architecture candidates distinguish external alternatives from bounded workflow exercises', () => {
  const mission = renderMission();
  for (const path of architecturePaths) {
    assert.ok(stages.some(stage => stage.id === path.stage));
    assert.ok(mission.includes(`data-architecture="${path.id}"`));
    const markup = renderArchitecturePath(path.id);
    for (const text of ['What moves', 'What persists', 'Who must recover', 'Decision gate', path.coverage]) assert.ok(markup.includes(text));
  }
  assert.match(renderArchitecturePath('hybrid'), /child action checkpoints are not inherited/);
  assert.match(renderArchitecturePath('distribution'), /not a copy or authorization boundary/);
  assert.match(renderArchitecturePath('landing'), /does not test Capture/);
  assert.match(mission, /not a throughput test/);
  assert.throws(() => renderArchitecturePath('unknown'));
  for (const stage of stages) {
    const brief = renderExperiment(stage.id);
    for (const label of ['Question', 'Prediction to challenge', 'Experiment', 'Evidence and limits']) assert.ok(brief.includes(`<dt>${label}</dt>`));
    assert.ok(brief.includes('data-page="decision"'));
  }
  assert.throws(() => renderExperiment('unknown'));
});

test('decision worksheet persists only validated draft fields, escapes notes and exports unverified evidence', () => {
  const draft = { requirements: 'Latency < 5 s', evidence: '</textarea><script>alert(1)</script>', design: 'Direct stateless; no durable coordination needed.' };
  const saved = parseState(JSON.stringify({ decisionDraft: { ...draft, unknown: 'discard' }, checks: ['event:0'] }));
  assert.deepEqual(saved.decisionDraft, draft);
  assert.deepEqual(saved.checks, ['event:0']);
  assert.deepEqual(parseState('{}').decisionDraft, {});
  for (const invalid of [null, [], 'invalid', { evidence: 42 }, { evidence: 'x'.repeat(10001) }]) assert.throws(() => parseDecisionDraft(invalid));
  const markup = renderDecision(draft);
  assert.ok(!markup.includes('<script>'));
  assert.match(markup, /&lt;\/textarea&gt;&lt;script&gt;/);
  for (const [id] of decisionFields) assert.ok(markup.includes(`data-decision-field="${id}"`));
  const exported = decisionMarkdown(draft);
  assert.match(exported, /Draft \/ self-reported, not deployment verification/);
  assert.ok(exported.includes(draft.design));
  assert.match(exported, /## Trade-offs and remaining validation\n\nNot recorded\./);
  assert.deepEqual(draft, saved.decisionDraft);
});

test('all stages have unique IDs, actionable checkpoints, and valid reference sources', async () => {
  assert.equal(new Set(stages.map(stage => stage.id)).size, 11);
  for (const stage of stages) {
    if (stage.id === 'prepare') assert.equal(stage.steps.length, 1);
    else assert.ok(stage.steps.length >= 3);
    assert.ok(stage.checks.length >= 2);
    assert.ok(stage.answer >= 0 && stage.answer < stage.options.length);
    assert.equal(instructions[stage.id].length, stage.steps.length);
    for (const instruction of instructions[stage.id]) {
      assert.ok(instruction.where && instruction.actions.length >= 2 && instruction.verify);
    }
    for (const item of stage.sources) {
      await access(new URL(`../kit/${item.name}`, import.meta.url));
      assert.equal(item.href, `reference/${item.name}`);
    }
  }
});

test('HTTP exercise commands use actual scenario names and counts', async () => {
  const runner = await readFile(new URL('../kit/scripts/run-tests.ps1', import.meta.url), 'utf8');
  for (const stage of stages) {
    for (const item of stage.steps) {
      if (typeof item.code !== 'string') continue;
      for (const match of item.code.matchAll(/-Scenario (\w+) -Events (\d+) -BatchSize (\d+)/g)) {
        assert.ok(runner.includes(`'${match[1]}'`), `Unknown scenario ${match[1]}`);
        assert.ok(Number(match[2]) > 0 && Number(match[3]) > 0);
      }
    }
  }
});

test('all generated commands parse in Windows PowerShell 5.1', { skip: process.platform !== 'win32' }, () => {
  const snippets = [setup(defaults)];
  for (const stage of stages) {
    for (const item of stage.steps) {
      const code = typeof item.code === 'function' ? item.code(defaults) : item.code;
      if (code && !code.startsWith('{')) snippets.push(code);
    }
    if (stage.deploy) snippets.push(stage.deploy);
    if (stage.deletion) snippets.push(stage.deletion);
  }
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `
    $snippets = [Console]::In.ReadToEnd() | ConvertFrom-Json
    foreach ($snippet in $snippets) {
      $tokens = $null; $errors = $null
      [void][Management.Automation.Language.Parser]::ParseInput($snippet, [ref]$tokens, [ref]$errors)
      if ($errors.Count -gt 0) { $errors | ForEach-Object { Write-Error $_.Message }; exit 1 }
    }
    Write-Output "Parsed $($snippets.Count) command blocks."
  `], { input: JSON.stringify(snippets), encoding: 'utf8' });
  assert.equal(result.status, 0, result.error?.message || result.stderr);
});

test('batch explorer preserves partial batches and counts child runs separately', () => {
  const foreach = batchModel(7, 3, 'foreach');
  assert.deepEqual(foreach.groups, [3, 3, 1]);
  assert.equal(foreach.mappingActions, 14);
  assert.equal(batchModel(7, 3, 'select').mappingActions, 3);
  const hybrid = batchModel(7, 3, 'hybrid');
  assert.equal(hybrid.directRuns, 3);
  assert.equal(hybrid.childRuns, 3);
  assert.equal(hybrid.totalRuns, 6);
  assert.equal(batchModel(20, 10, 'spliton').totalRuns, 20);
  assert.deepEqual(batchModel(20, 10, 'received').groups, [10, 10]);
  assert.deepEqual(batchModel(1, 25, 'stateless').groups, [1]);
  assert.throws(() => batchModel(0, 3, 'select'));
  assert.throws(() => batchModel(7, 0, 'select'));
});

test('measurement explorer duration-adjusts idle and retains negative noise', () => {
  assert.deepEqual(measurementModel(5200, 12000, 60, 10, 1000), { expectedIdle: 2000, adjusted: 3200, perEvent: 3.2 });
  assert.deepEqual(measurementModel(100, 12000, 60, 10, 1000), { expectedIdle: 2000, adjusted: -1900, perEvent: -1.9 });
  assert.throws(() => measurementModel(100, 100, 0, 10, 1000));
  assert.throws(() => measurementModel(100, 100, 60, 10, 0));
});

test('event tracing changes only severity and routing and handles a missing field', () => {
  const input = { seq: 3, testId: 'demo', source: 'synthetic-lab', severity: 'high', entity: 'host-3' };
  assert.deepEqual(transformDemoEvent(input), { ...input, severity: 'HIGH', routedTo: 'sentinel-priority' });
  const { severity, ...missing } = input;
  assert.deepEqual(transformDemoEvent(missing), { ...missing, severity: 'INFO', routedTo: 'sentinel-default' });
  assert.equal(input.severity, 'high');
});

test('severity selections restart each workflow and track omitted input through defaults and routing', () => {
  for (const route of ['stateful', 'stateless', 'hybrid']) {
    const explorer = createExplorer(route);
    for (const severity of ['missing', 'info', 'high']) {
      while (!simulationModel(explorer).complete) traceAction(explorer, 'next');
      explorer.playing = true;
      updateExplorer(explorer, 'severity', severity);
      assert.equal(explorer.node, 0);
      assert.equal(explorer.playing, false);
      const model = simulationModel(explorer);
      const input = model.current.payload;
      assert.equal(Object.hasOwn(input, 'severity'), severity !== 'missing');
      if (severity !== 'missing') assert.equal(input.severity, severity);
      const expected = severity === 'high' ? 'HIGH' : 'INFO';
      assert.deepEqual(model.nodes.find(node => node.id === 'normalize').payload, { ...input, severity: expected });
      while (!simulationModel(explorer).complete) traceAction(explorer, 'next');
      const response = simulationModel(explorer).current.payload;
      assert.equal(response.statusCode, 200);
      assert.deepEqual(response.body.events, [{ ...input, severity: expected, routedTo: severity === 'high' ? 'sentinel-priority' : 'sentinel-default' }]);
      if (severity === 'missing') assert.match(renderExplorer(route, explorer), /missing field \(valid\) &rarr; INFO &rarr; sentinel-default/);
    }
  }
});

test('explorer route changes reset tracing and reject out-of-range controls', () => {
  const explorer = createExplorer('hybrid');
  traceAction(explorer, 'next');
  assert.equal(explorer.node, 1);
  updateExplorer(explorer, 'route', 'stateless');
  assert.equal(explorer.node, 0);
  traceAction(explorer, '3');
  traceAction(explorer, 'next');
  assert.equal(explorer.node, 3);
  traceAction(explorer, 'restart');
  assert.equal(explorer.node, 0);
  assert.throws(() => updateExplorer(explorer, 'events', 'NaN'));
  assert.throws(() => updateExplorer(explorer, 'events', '101'));
  for (const stage of stages) {
    const markup = renderExplorer(stage.id, createExplorer(stage.id));
    assert.match(markup, /Illustration \/ not live Azure/);
    assert.ok(!markup.includes('undefined'));
  }
});

test('failure simulation skips enrichment and uses each workflow defined response path', () => {
  for (const [route, statusCode] of [['stateful', undefined], ['stateless', 422], ['hybrid', 502]]) {
    const explorer = createExplorer(route);
    updateExplorer(explorer, 'scenario', 'failure');
    let model = simulationModel(explorer);
    assert.equal(model.current.payload.severity, 42);
    assert.ok(!model.steps.some(step => step.id === 'enrich'));
    while (!model.complete) {
      traceAction(explorer, 'next');
      model = simulationModel(explorer);
    }
    assert.ok(model.failed);
    assert.equal(model.current.payload.statusCode, statusCode);
    assert.equal(model.statuses[model.nodes.findIndex(node => node.id === 'normalize')], 'Failed');
    assert.equal(model.statuses[model.nodes.findIndex(node => node.id === 'enrich')], 'Skipped');
    if (route !== 'stateful') {
      assert.ok(model.steps.some(step => step.id === 'catch'));
      const child = model.steps.find(step => step.id === 'child-response').payload;
      assert.equal(child.statusCode, 422);
      assert.equal(child.body.processed, 0);
      assert.deepEqual(child.body.events, []);
      if (route === 'hybrid') {
        assert.deepEqual(model.current.payload.body.childResponse, child.body);
        assert.equal(model.statuses[model.nodes.findIndex(node => node.id === 'response')], 'Skipped');
      }
    }
    updateExplorer(explorer, 'scenario', 'success');
    updateExplorer(explorer, 'severity', 'missing');
    while (!simulationModel(explorer).complete) traceAction(explorer, 'next');
    assert.equal(simulationModel(explorer).current.payload.body.events[0].severity, 'INFO');
    assert.equal(simulationModel(explorer).current.payload.statusCode, 200);
  }
});

test('batch playback completes partial groups and counts child runs without implying HTTP for Event Hubs', () => {
  for (const pattern of ['foreach', 'select', 'stateless', 'hybrid', 'spliton', 'received']) {
    const explorer = createExplorer('batch');
    updateExplorer(explorer, 'pattern', pattern);
    const expected = batchModel(7, 3, pattern);
    let previous = 0;
    while (true) {
      const model = simulationModel(explorer);
      assert.ok(model.current.completedEvents >= previous && model.current.completedEvents <= 7);
      previous = model.current.completedEvents;
      if (model.complete) {
        assert.equal(previous, 7);
        assert.equal(model.current.payload.totalRuns, expected.totalRuns);
        assert.equal(model.steps.filter(step => step.id === 'child').length, expected.childRuns);
        const returns = model.steps.filter(step => step.id === 'return' && 'processed' in step.payload);
        assert.deepEqual(returns.map(step => step.payload.processed), expected.groups);
        if (['spliton', 'received'].includes(pattern)) assert.ok(returns.every(step => step.label.includes('summary recorded')));
        break;
      }
      traceAction(explorer, 'next');
    }
    explorer.playing = true;
    updateExplorer(explorer, 'events', '1');
    assert.equal(explorer.node, 0);
    assert.equal(explorer.playing, false);
    assert.throws(() => traceAction(explorer, '999'));
  }
});

test('diagram highlighting follows execution and never animates skipped branches', () => {
  const explorer = createExplorer('stateful');
  const links = () => [...renderExplorer('stateful', explorer).matchAll(/class="flow-connector ([^"]+)" data-connector-from="([^"]+)" data-connector-to="([^"]+)"/g)]
    .map(([, status, from, to]) => ({ status, from, to }));
  assert.equal(links().length, simulationModel(explorer).nodes.length - 1);
  assert.equal(links()[0].status, 'is-active');
  assert.equal(links()[1].status, 'is-pending');
  traceAction(explorer, 'next');
  explorer.playing = true;
  assert.equal((renderExplorer('stateful', explorer).match(/class="flow-packet"/g) || []).length, 1);
  while (!simulationModel(explorer).complete) traceAction(explorer, 'next');
  assert.ok(links().every(link => link.status === 'is-complete'));
  assert.ok(!renderExplorer('stateful', explorer).includes('class="flow-packet"'));

  updateExplorer(explorer, 'scenario', 'failure');
  traceAction(explorer, 'next');
  explorer.playing = true;
  const failed = links();
  assert.equal(failed.find(link => link.to === 'normalize').status, 'is-failed');
  assert.ok(failed.filter(link => link.from === 'enrich' || link.to === 'enrich').every(link => link.status === 'is-skipped'));
  assert.ok(!renderExplorer('stateful', explorer).includes('class="flow-packet"'));
});

test('built site contains only references, never environment outputs or historic evidence', async () => {
  const html = await readFile(new URL('./dist/index.html', import.meta.url), 'utf8');
  assert.ok(html.includes('id="stage-content"'));
  for (const stage of stages) {
    for (const item of stage.sources) await access(fileURLToPath(new URL(`./dist/${item.href}`, import.meta.url)));
  }
  for (const name of ['lab-outputs.json', 'runs.csv', 'measurements.csv', 'LIVE-PROOF.md']) {
    await assert.rejects(access(new URL(`./dist/reference/${name}`, import.meta.url)));
  }
  for (const name of ['runner.mjs', 'run-local-test.ps1', 'runner.test.mjs']) {
    await assert.rejects(access(new URL(`./dist/${name}`, import.meta.url)));
  }
  assert.doesNotMatch(html, /<meta name="lab-local-runner"/);
});

test('published site and downloaded kit include the project license', async () => {
  const license = await readFile(new URL('../LICENSE', import.meta.url), 'utf8');
  assert.equal(await readFile(new URL('./dist/LICENSE', import.meta.url), 'utf8'), license);
  const archived = spawnSync('python', ['-c',
    'from zipfile import ZipFile; import sys; sys.stdout.buffer.write(ZipFile(sys.argv[1]).read("kit/LICENSE"))',
    fileURLToPath(new URL(`./dist/${kitArchive}`, import.meta.url)),
  ], { encoding: 'utf8' });
  assert.equal(archived.status, 0, archived.error?.message || archived.stderr);
  assert.equal(archived.stdout, license);
});

test('built browser modules and styles use the same cache version, including transitive imports', async () => {
  const html = await readFile(new URL('./dist/index.html', import.meta.url), 'utf8');
  const version = html.match(/src="\.\/app\.mjs\?v=([a-f0-9]{16})"/)?.[1];
  assert.ok(version);
  assert.ok(html.includes(`href="./styles.css?v=${version}"`));
  for (const file of ['app', 'guide', 'guided', 'visuals', 'journey', 'test-plans', 'runner-ui']) {
    const module = await readFile(new URL(`./dist/${file}.mjs`, import.meta.url), 'utf8');
    const imports = [...module.matchAll(/from '\.\/[^']+\.mjs([^']*)'/g)];
    assert.ok(imports.length);
    assert.ok(imports.every(([, query]) => query === `?v=${version}`));
  }
});
