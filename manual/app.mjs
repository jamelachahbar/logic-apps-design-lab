import { defaults, stages, instructions, troubleshooting, setup, validateSettings, escapeHtml } from './data.mjs';
import { createExplorer, renderExplorer, updateExplorer, traceAction, simulationModel } from './visuals.mjs';
import { learningPaths, renderHome, renderReference, renderPatternVideo, searchStages, setupChoices, setupTasks, renderLabModes, renderSetupChecklist, renderSetupStart, renderSetupTask } from './guide.mjs';
import { architecturePaths, decisionFields, scenarioGoals, parseDecisionDraft, decisionMarkdown, renderMission, renderArchitecturePath, renderExperiment, renderDecision } from './journey.mjs';
import { guidedScenarios, maximumReportBytes, parseGuidedReport, guidedPrediction, guidedEvidence, renderGuidedLab, renderGuidedResult } from './guided.mjs';
import { renderTestPlan } from './test-plans.mjs';
import { createTestRunner } from './runner-ui.mjs';

export { escapeHtml } from './data.mjs';

const storageKey = 'logicapps-design-lab-v1';
const checkpointIds = new Set(stages.flatMap(stage => stage.checks.map((_, index) => `${stage.id}:${index}`)));
// The launcher replaces the old Prepare instructions, including the old first step.
const instructionId = (stage, index) => `${stage.id}:${stage.id === 'prepare' ? 'launcher' : index}`;
const instructionIds = new Set(stages.flatMap(stage => stage.steps.map((_, index) => instructionId(stage, index))));

export function parseState(raw) {
  const saved = JSON.parse(raw);
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) throw new Error('Invalid saved progress.');
  const settings = { ...defaults };
  for (const key of Object.keys(defaults)) {
    if (typeof saved.settings?.[key] === 'string') settings[key] = saved.settings[key];
  }
  if (settings.kitPath === 'C:\\labs\\logicapps\\kit' && saved.kitPathConfirmed !== true) settings.kitPath = '';
  const error = validateSettings(settings);
  if (error) throw new Error(error);
  return {
    settings,
    kitPathConfirmed: saved.kitPathConfirmed === true,
    decisionDraft: parseDecisionDraft(saved.decisionDraft),
    lastStage: stages.some(stage => stage.id === saved.lastStage) ? saved.lastStage : null,
    activePath: learningPaths.some(path => path.id === saved.activePath) ? saved.activePath : null,
    labMode: saved.labMode === 'simulation' ? 'simulation' : 'live',
    setupChecks: Array.isArray(saved.setupChecks) ? setupTasks.filter(([id]) => saved.setupChecks.includes(id)).map(([id]) => id) : [],
    readingMode: saved.readingMode === 'walkthrough' ? 'walkthrough' : 'guided',
    checks: Array.isArray(saved.checks) ? [...new Set(saved.checks.filter(id => checkpointIds.has(id)))] : [],
    reviewedSteps: Array.isArray(saved.reviewedSteps) ? [...new Set(saved.reviewedSteps.filter(id => instructionIds.has(id)))] : [],
    positions: Object.fromEntries(stages.filter(stage =>
      Number.isInteger(saved.positions?.[stage.id]) && saved.positions[stage.id] >= 0 &&
      saved.positions[stage.id] < stage.steps.length,
    ).map(stage => [stage.id, saved.positions[stage.id]])),
    answers: Object.fromEntries(stages.filter(stage =>
      Number.isInteger(saved.answers?.[stage.id]) && saved.answers[stage.id] >= 0 &&
      saved.answers[stage.id] < stage.options.length,
    ).map(stage => [stage.id, saved.answers[stage.id]])),
  };
}

export function selectedStage(hash) {
  return stages.find(stage => `#${stage.id}` === hash) || stages[0];
}

function start() {
  const $ = selector => document.querySelector(selector);
  const warning = message => {
    $('#storage-warning').hidden = false;
    $('#storage-warning').textContent = message;
  };
  let state = parseState('{}');
  let invalidSavedState = false;
  const explorers = Object.fromEntries(stages.map(stage => [stage.id, createExplorer(stage.id)]));
  let playbackTimer = null;
  let playbackStage = null;
  const reviewOpen = new Set();
  let architecture = 'landing';
  let setupPath = null;
  const guidedReports = {};
  const guidedPredictions = {};
  const guidedImportVersions = {};
  const testRunner = createTestRunner({ onReport(stageId, report) {
    guidedReports[stageId] = report;
    if (selectedStage(location.hash).id === stageId && $('#guided-result')) {
      $('#guided-result').innerHTML = renderGuidedResult(stageId, report);
      $('#guided-import-status').textContent = 'Local runner report received. No checkpoint marked automatically.';
    }
  } });
  try {
    const raw = localStorage.getItem(storageKey);
    if (raw) state = parseState(raw);
  } catch (error) {
    invalidSavedState = true;
    warning(`Saved settings or progress could not be loaded: ${error.message} Defaults are shown. Apply settings or reset progress to replace invalid data.`);
  }
  const save = () => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(state));
      invalidSavedState = false;
      $('#storage-warning').hidden = true;
    } catch (error) {
      warning(`Browser storage unavailable: ${error.message} Changes work for this visit but will not be saved.`);
    }
  };
  let toastTimer;
  const toast = text => {
    $('#toast').textContent = text;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { $('#toast').textContent = ''; }, 6000);
  };
  const populateSettings = () => {
    for (const [name, value] of Object.entries(state.settings)) $('#settings').elements.namedItem(name).value = value;
    if (!state.settings.kitPath) $('#settings-status').textContent = 'No folder saved. Setup will ask in PowerShell. The former example folder is no longer assumed; save your real folder to reuse it.';
  };
  populateSettings();
  const narrowNavigation = matchMedia('(max-width: 760px)');
  const updateTopicMenu = () => {
    $('#topic-menu').open = !narrowNavigation.matches || Boolean($('#stage-search').value.trim());
  };
  updateTopicMenu();
  narrowNavigation.addEventListener('change', updateTopicMenu);
  const pageKind = () => !location.hash || location.hash === '#home' ? 'home' : ['reference', 'mission', 'decision'].find(id => location.hash === `#${id}`) || 'stage';
  $('.skip').addEventListener('click', event => {
    event.preventDefault();
    $('#stage-content').focus();
    $('#stage-content').scrollIntoView({ block: 'start' });
  });

  function renderNavigation() {
    let group = '';
    const current = pageKind() === 'stage' ? selectedStage(location.hash) : null;
    const query = $('#stage-search').value.trim();
    const matches = searchStages(query);
    $('#stages').innerHTML = matches.map(stage => {
      const index = stages.indexOf(stage);
      const heading = stage.group === group ? '' : `<p class="nav-group">${escapeHtml(stage.group)}</p>`;
      group = stage.group;
      const done = stage.checks.filter((_, n) => state.checks.includes(`${stage.id}:${n}`)).length;
      return `${heading}<button class="stage-link" data-stage="${stage.id}" ${current === stage ? 'aria-current="step"' : ''}>
        <span class="stage-number">${String(index).padStart(2, '0')}</span><span>${escapeHtml(stage.short)}</span><span class="stage-count">${done}/${stage.checks.length}</span></button>`;
    }).join('') || '<p class="fine">No topics match. Try stateful, Event Hubs, or measurement.</p>';
    $('#search-status').hidden = !query;
    $('#search-status').textContent = `${matches.length} of ${stages.length} topics found.`;
    $('#clear-search').hidden = !query;
    if (query) $('#topic-menu').open = true;
    document.querySelectorAll('.manual-nav [data-page]').forEach(button => {
      if (button.dataset.page === pageKind()) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    });
    $('#progress').max = checkpointIds.size;
    $('#progress').value = state.checks.length;
    $('#progress-count').textContent = `${state.checks.length}/${checkpointIds.size}`;
  }

  let commands = [];
  let resumeOnNavigation = false;
  function codeBlock(code, label = 'PowerShell', copy = true) {
    const text = typeof code === 'function' ? code(state.settings) : code;
    const index = commands.push(text) - 1;
    const folderHint = text.includes('Set-Location -LiteralPath $kitPath') ? `<div class="folder-hint fine"><p>${state.settings.kitPath ? `Starting folder: <code>${escapeHtml(state.settings.kitPath)}</code>.` : 'No folder saved: PowerShell will ask.'} <button class="text-button" data-open-environment>Change folder</button></p><p>Apply changes, then recopy and run this block in your terminal.</p></div>` : '';
    return `${folderHint}<div class="code-wrap"><div class="code-bar"><span>${escapeHtml(label)}</span>${copy ? `<button data-copy="${index}" aria-label="Copy ${escapeHtml(label)} command ${index + 1}">Copy</button>` : ''}</div><pre><code>${escapeHtml(text)}</code></pre></div>`;
  }

  function instructionCard(stage, position) {
    const item = stage.steps[position];
    const instruction = instructions[stage.id][position];
    const isLast = position === stage.steps.length - 1;
    const isReviewed = state.reviewedSteps.includes(instructionId(stage, position));
    const walkthrough = state.readingMode === 'walkthrough';
    const prepareFinish = stage.id === 'prepare' && isLast;
    const taskType = prepareFinish ? 'Follow only your selected path' : item.code ? typeof item.code === 'string' && item.code.startsWith('{') ? 'Read the example' : 'Run locally in PowerShell' : 'Inspect and understand';
    const help = stage.id === 'eventhubs' ? [troubleshooting[2], troubleshooting[1]]
      : stage.id === 'measure' ? [troubleshooting[3], troubleshooting[1]]
        : ['stateless', 'hybrid', 'batch-child'].includes(stage.id) ? [troubleshooting[4], troubleshooting[1]]
          : troubleshooting.slice(0, 2);
    return `<section class="task-card" aria-labelledby="task-title-${position}">
      <div class="task-topline"><span class="step-index">INSTRUCTION ${String(position + 1).padStart(2, '0')} / ${String(stage.steps.length).padStart(2, '0')}</span><span class="task-kind">${taskType}</span></div>
      <h2 id="task-title-${position}" tabindex="-1">${escapeHtml(item.title)}</h2>
      <div class="where-to"><span aria-hidden="true">&rarr;</span><div><strong>Where to go</strong><span>${escapeHtml(instruction.where)}</span></div></div>
      ${stage.id === 'prepare' && position === 0 ? '<p class="fine">This launcher selects Azure context itself. Configure Your lab environment later for the other manual commands.</p>' : ''}
      ${prepareFinish ? renderSetupTask(setupPath, stage, codeBlock) : `<ol class="action-list">${instruction.actions.map(text => `<li>${escapeHtml(text)}</li>`).join('')}</ol>`}
      ${stage.deploy && isLast && !prepareFinish ? `<details class="task-extra"><summary>Personal lab only: billable deployment</summary><p>Existing lab participants skip this. Owner approval required; costs continue while provisioned. After deployment, run the context check below.</p>${codeBlock(stage.deploy)}</details>` : ''}
      ${item.code && !prepareFinish ? codeBlock(item.code, taskType === 'Read the example' ? 'JSON example' : 'PowerShell', taskType !== 'Read the example') : ''}
      ${stage.deletion && isLast ? `<details class="task-extra destructive"><summary>Destructive: owner-approved deletion only</summary><p>Permanently deletes every resource in the group. Review -WhatIf and archive evidence first. Never run on a shared lab.</p>${codeBlock(stage.deletion)}</details>` : ''}
      <div class="look-for"><span class="verify-symbol" aria-hidden="true">&#10003;</span><div><h3>Check</h3><p>${escapeHtml(prepareFinish && !setupPath ? 'Choose a setup option, or use the browser simulation without Azure.' : instruction.verify)}</p></div></div>
      <details class="task-extra"><summary>Why this step matters</summary><p>${escapeHtml(item.text)}</p></details>
      <details class="task-extra step-help"><summary>Stuck? Check these first</summary>${help.map(([title, text]) => `<h3>${escapeHtml(title)}</h3><p>${escapeHtml(text)}</p>`).join('')}</details>
      <div class="task-controls">${walkthrough
        ? `<button data-review-step="${position}" aria-pressed="${isReviewed}" class="${isReviewed ? 'reviewed-button' : 'primary'}">${isReviewed ? '&#10003; Reviewed' : 'Mark instruction reviewed'}</button>${isLast ? '<button data-jump="stage-review">Review actual results &rarr;</button>' : ''}`
        : `<button data-instruction="${position - 1}" ${position === 0 ? 'disabled' : ''}>Back</button><button class="primary" data-review-instruction>${isLast ? 'Reviewed & verify' : 'Reviewed & next'} &rarr;</button>${!isLast ? `<button class="text-button" data-instruction="${position + 1}">Next without review</button>` : ''}`}
      </div>
    </section>`;
  }

  function renderPage() {
    stopPlayback();
    commands = [];
    const simulation = state.labMode === 'simulation';
    $('#environment').hidden = simulation;
    if (pageKind() !== 'stage') {
      const kind = pageKind();
      const titles = { home: 'Start here', reference: 'Quick reference', mission: 'Architecture mission', decision: 'Decision worksheet' };
      document.title = `${titles[kind]} | Logic Apps design lab`;
      $('#stage-content').innerHTML = kind === 'home' ? renderHome(state) : kind === 'mission' ? renderMission(architecture) : kind === 'decision' ? renderDecision(state.decisionDraft) : renderReference();
      renderNavigation();
      return;
    }
    const stage = selectedStage(location.hash);
    const index = stages.indexOf(stage);
    const path = learningPaths.find(path => path.id === state.activePath && path.stages.includes(stage.id));
    const navigationChanged = state.lastStage !== stage.id || Boolean(state.activePath && !path);
    state.lastStage = stage.id;
    if (!path) state.activePath = null;
    if (navigationChanged && !invalidSavedState) save();
    const sequence = path ? path.stages.map(id => stages.find(stage => stage.id === id)) : stages;
    const sequenceIndex = sequence.indexOf(stage);
    document.title = `${stage.short} | Logic Apps design lab`;
    const answer = state.answers[stage.id];
    const position = state.positions[stage.id] ?? 0;
    const reviewed = stage.steps.filter((_, n) => state.reviewedSteps.includes(instructionId(stage, n))).length;
    const walkthrough = state.readingMode === 'walkthrough';
    const guided = guidedScenarios[stage.id];
    const exploration = `${simulation ? '' : renderExperiment(stage.id)}<div id="concept-explorer">${renderExplorer(stage.id, explorers[stage.id])}</div>${simulation ? `<details class="secondary-panel"><summary>Question and evidence boundaries</summary>${renderExperiment(stage.id)}</details>` : ''}`;
    const quiz = `<p>${escapeHtml(stage.question)}</p>
      ${stage.options.map((option, n) => `<button class="quiz-option" data-answer="${n}" aria-pressed="${answer === n}">${escapeHtml(option)}</button>`).join('')}
      <p class="quiz-feedback" role="status">${answer === undefined ? 'Choose an answer to reveal the explanation.' : `${answer === stage.answer ? 'Correct.' : 'Not quite.'} ${escapeHtml(stage.explanation)}`}</p>`;
    $('#stage-content').innerHTML = `
      <button class="breadcrumb" data-page="home">&larr; Start here</button>
      ${path ? `<div class="route-context"><span><strong>${escapeHtml(path.title)}</strong> / Topic ${sequenceIndex + 1} of ${sequence.length}</span><button class="text-button" data-clear-path>Browse without a route</button></div>` : ''}
      <header class="stage-heading"><span class="eyebrow">${escapeHtml(stage.group)} / Stage ${String(index).padStart(2, '0')}</span>
      <h1>${escapeHtml(stage.title)}</h1><p class="lead">${escapeHtml(scenarioGoals[stage.id])}</p>
      <div class="stage-meta"><span>${simulation ? 'Browser-only / illustrative' : escapeHtml(stage.duration)}</span><span>${simulation ? 'No Azure execution' : `${stage.steps.length} ${stage.steps.length === 1 ? 'instruction' : 'instructions'}`}</span></div></header>
      ${renderLabModes(state.labMode)}
      <section class="stage-overview" id="stage-overview" aria-label="Stage overview">
        <div><h2>What you'll do</h2>${simulation ? '<p>Adjust the illustrative model, inspect persistence and failure boundaries, then check your understanding. No workflow runs or measurements are produced.</p>' : `<p>${escapeHtml(stage.intro)}</p><ul>${stage.steps.map((step, n) => `<li><button class="text-button" data-instruction="${n}">${escapeHtml(step.title)}</button></li>`).join('')}</ul>`}</div>
        <div><h2>Before you start</h2><p>${simulation ? 'Only this browser. No kit, terminal, subscription or sign-in. Switch to Live Azure lab when you are ready to collect real evidence.' : index === 0 ? 'Windows PowerShell 5.1+, Azure CLI and an approved Azure lab. Choose existing or new setup below; deployment requires explicit cost approval.' : 'Complete Prepare, confirm Your lab environment, then initialize each new PowerShell terminal. Setup reminders are not runtime verification.'}</p>${!simulation && index > 0 ? '<button class="environment-shortcut" data-open-environment>Check my environment &rarr;</button>' : ''}</div>
      </section>
      <nav class="page-sections" aria-label="On this page">${simulation ? '<button data-jump="concept-explorer">Explore</button><button data-jump="stage-review">Quick check</button>' : `${stage.id === 'prepare' ? '<button data-jump="setup-start">Setup</button>' : ''}<button data-jump="guided-work">Instructions</button><button data-jump="scenario-tests">Tests</button><button data-jump="concept-explorer">Explore</button>${guided ? '<button data-jump="guided-experiment">Import results</button>' : ''}<button data-jump="stage-review">Verify</button>`}<button data-jump="stage-references">References</button></nav>
      ${simulation ? `${exploration}<section class="card" id="stage-review"><h2>Check your understanding</h2>${quiz}<p class="fine">Answers are learning progress only, not verified Azure results.${stage.id === 'conclude' ? ' Simulation does not stop charges or delete resources. Switch to Live Azure lab for owner-approved cleanup or handoff.' : ''}</p></section>` : `
      ${renderSetupChecklist(state.setupChecks)}
      ${stage.id === 'prepare' ? renderSetupStart(setupPath) : ''}
      ${stage.id === 'event' ? exploration : ''}
      ${stage.warning ? `<div class="notice warning">${escapeHtml(stage.warning)}</div>` : ''}
      <section id="guided-work" class="guided-work" aria-labelledby="guide-heading">
        <div class="section-heading"><h2 id="guide-heading">Instructions</h2><span class="fine" id="instruction-progress">${reviewed}/${stage.steps.length} instructions reviewed</span></div>
        <div class="reading-controls"><div class="segmented" role="group" aria-label="Instruction reading mode"><button data-reading-mode="guided" aria-pressed="${!walkthrough}">Step by step</button><button data-reading-mode="walkthrough" aria-pressed="${walkthrough}">All steps</button></div></div>
        ${!['prepare', 'event'].includes(stage.id) ? `<details class="secondary-panel terminal-context"><summary>New terminal? Initialize before running commands</summary><p class="fine">Confirm Your environment, then run this once in your PowerShell terminal. Commands below use this context.</p>${codeBlock(setup(state.settings))}</details>` : ''}
        <div class="learning-grid"><nav class="instruction-outline" aria-label="Instructions in this stage">${stage.steps.map((step, n) => `<button data-instruction="${n}" ${n === position ? 'aria-current="step"' : ''}><span class="instruction-dot ${state.reviewedSteps.includes(instructionId(stage, n)) ? 'is-reviewed' : ''}">${state.reviewedSteps.includes(instructionId(stage, n)) ? '&#10003;' : n + 1}</span><span>${escapeHtml(step.title)}</span></button>`).join('')}</nav>
        <div class="instruction-cards">${walkthrough ? stage.steps.map((_, n) => instructionCard(stage, n)).join('') : instructionCard(stage, position)}</div></div>
      </section>
      ${renderTestPlan(stage.id, { localRunner: testRunner.enabled })}
      ${stage.id !== 'event' ? `<details class="secondary-panel" id="stage-exploration"><summary>Explore the design / simulation only</summary>${exploration}</details>` : ''}
      ${guided ? `<details class="secondary-panel"><summary>Check a live test report</summary>${renderGuidedLab(stage.id, '', guidedPredictions[stage.id], guidedReports[stage.id])}</details>` : ''}
      <details class="stage-review card" id="stage-review" ${reviewOpen.has(stage.id) ? 'open' : ''}>
        <summary>Verify your results</summary>
        <p class="fine">The explorer is illustrative. Compare real outputs before marking these checkpoints.</p>
        <div class="columns"><div><h2>What you should see</h2>${codeBlock(stage.expected, 'Expected shape / not a live result', false)}
        <h2 class="review-subheading">Keep the claim honest</h2><p class="boundary"><strong>What this supports</strong>${escapeHtml(stage.proven)}</p><p class="boundary"><strong>What this does not establish</strong>${escapeHtml(stage.notProven)}</p></div><div>
        <h2>Stage checkpoints</h2>
        ${stage.checks.map((text, n) => `<label class="check"><input type="checkbox" data-check="${stage.id}:${n}" ${state.checks.includes(`${stage.id}:${n}`) ? 'checked' : ''}><span>${escapeHtml(text)}</span></label>`).join('')}
        <h2 class="review-subheading">Quick check</h2>${quiz}</div></div>
      </details>
        `}
      <div class="reference-grid" id="stage-references" tabindex="-1" aria-label="Stage references">
        <details class="card"><summary>Source files</summary><p class="fine">Read-only files from the canonical kit, not a configured deployment.</p><ul class="sources">${stage.sources.map(item => `<li><a href="${item.href}" target="_blank" rel="noopener">${escapeHtml(item.name)}</a></li>`).join('')}</ul></details>
        <details class="card"><summary>Troubleshooting</summary>${troubleshooting.map(([title, text]) => `<h3>${escapeHtml(title)}</h3><p>${escapeHtml(text)}</p>`).join('')}</details>
      </div>
      ${['hybrid', 'batch-child'].includes(stage.id) ? `<details class="secondary-panel"><summary>Pattern inspiration</summary>${renderPatternVideo()}</details>` : ''}
      ${stage.diagram ? `<details class="diagram"><summary>Reference: all workflow variants</summary><div class="diagram-scroll" tabindex="0" role="region" aria-label="Scrollable workflow reference diagram"><img loading="lazy" src="diagrams/${stage.diagram}.svg" alt="${escapeHtml(stage.diagramCaption)}"></div><p>${escapeHtml(stage.diagramCaption)}</p></details>` : ''}
      <nav class="stage-nav" aria-label="Stage navigation"><button data-stage="${sequence[Math.max(0, sequenceIndex - 1)].id}" ${sequenceIndex === 0 ? 'disabled' : ''}>Previous</button>${sequenceIndex < sequence.length - 1 ? `<button class="primary" data-stage="${sequence[sequenceIndex + 1].id}">Next: ${escapeHtml(sequence[sequenceIndex + 1].short)}</button>` : '<button class="primary" data-page="decision">Finish decision worksheet &rarr;</button>'}</nav>`;
    renderNavigation();
    testRunner.mount();
    $('#stage-review').addEventListener('toggle', event => {
      if (event.target.open) reviewOpen.add(stage.id);
      else reviewOpen.delete(stage.id);
    });
    $('#stage-exploration')?.addEventListener('toggle', event => {
      if (!event.target.open && playbackStage === stage.id) {
        stopPlayback();
        renderVisual(true);
      }
    });
  }

  function focusInstruction() {
    if (state.labMode === 'simulation') {
      $('#explorer-title').focus();
      $('#concept-explorer').scrollIntoView({ block: 'start' });
      return;
    }
    const stage = selectedStage(location.hash);
    const title = $(`#task-title-${state.positions[stage.id] ?? 0}`);
    title.focus();
    (state.readingMode === 'walkthrough' ? title.closest('.task-card') : $('#guided-work')).scrollIntoView({ block: 'start' });
  }

  function renderVisual(keepSliders = false) {
    const stage = selectedStage(location.hash);
    const html = renderExplorer(stage.id, explorers[stage.id]);
    if (!keepSliders) { $('#concept-explorer').innerHTML = html; followActiveNode(); return; }
    // Keep active range inputs mounted so dragging and keyboard focus are uninterrupted.
    const template = document.createElement('template');
    template.innerHTML = html;
    const canvasScroll = $('#concept-explorer .flow-canvas')?.scrollLeft ?? 0;
    const logOpen = $('#concept-explorer .simulation-log')?.open ?? false;
    for (const selector of ['.explorer-result', '.measurement-chart']) {
      const current = $('#concept-explorer').querySelector(selector);
      const replacement = template.content.querySelector(selector);
      if (current && replacement) current.replaceWith(replacement);
    }
    template.content.querySelectorAll('output').forEach(output => {
      $(`#concept-explorer output[for="${output.htmlFor}"]`).textContent = output.textContent;
    });
    for (const replacement of template.content.querySelectorAll('[data-simulation-action]')) {
      const current = $(`[data-simulation-action="${replacement.dataset.simulationAction}"]`);
      current.textContent = replacement.textContent;
      current.disabled = replacement.disabled;
      if (replacement.hasAttribute('aria-pressed')) current.setAttribute('aria-pressed', replacement.getAttribute('aria-pressed'));
    }
    const progress = template.content.querySelector('.simulation-progress');
    if (progress) {
      $('.simulation-progress').max = progress.max;
      $('.simulation-progress').value = progress.value;
      $('.simulation-status').textContent = template.content.querySelector('.simulation-status').textContent;
      $('.simulation-log').open = logOpen;
      followActiveNode(canvasScroll);
    }
  }

  function followActiveNode(scrollLeft = 0) {
    const canvas = $('#concept-explorer .flow-canvas');
    if (!canvas) return;
    canvas.scrollLeft = scrollLeft;
    const active = canvas.querySelector('.flow-node.is-active');
    if (!active) return;
    const bounds = canvas.getBoundingClientRect();
    const node = active.getBoundingClientRect();
    if (node.left < bounds.left || node.right > bounds.right) canvas.scrollLeft += node.left - bounds.left - 24;
  }

  function stopPlayback() {
    clearTimeout(playbackTimer);
    if (playbackStage) explorers[playbackStage].playing = false;
    playbackTimer = null;
    playbackStage = null;
  }

  function playSimulation() {
    const id = selectedStage(location.hash).id;
    const explorer = explorers[id];
    if (simulationModel(explorer).complete) traceAction(explorer, 'restart');
    explorer.playing = true;
    playbackStage = id;
    renderVisual(true);
    const advance = () => {
      if (playbackStage !== id) return;
      traceAction(explorer, 'next');
      if (simulationModel(explorer).complete) stopPlayback();
      renderVisual(true);
      if (explorer.playing) playbackTimer = setTimeout(advance, 1000);
    };
    playbackTimer = setTimeout(advance, 1000);
  }

  function goToInstruction(position, mark = false) {
    const stage = selectedStage(location.hash);
    const current = state.positions[stage.id] ?? 0;
    if (mark) {
      state.reviewedSteps = [...new Set([...state.reviewedSteps, instructionId(stage, current)])];
    }
    state.positions[stage.id] = Math.max(0, Math.min(stage.steps.length - 1, position));
    save();
    renderPage();
    if (mark && current === stage.steps.length - 1) {
      $('#stage-review').open = true;
      $('#stage-review summary').focus();
      $('#stage-review').scrollIntoView({ block: 'start' });
    } else {
      focusInstruction();
    }
  }

  document.addEventListener('click', async event => {
    const button = event.target.closest('button');
    if (!button) return;
    if (['simulation', 'live'].includes(button.dataset.labMode)) {
      state.labMode = button.dataset.labMode;
      resumeOnNavigation = false;
      if (button.dataset.startStage) state.activePath = null;
      save();
      if (button.dataset.startStage && location.hash !== `#${button.dataset.startStage}`) location.hash = button.dataset.startStage;
      else {
        renderPage();
        $(`[data-lab-mode="${state.labMode}"]`).focus({ preventScroll: true });
      }
      return;
    }
    if (button.dataset.page) {
      resumeOnNavigation = false;
      if (location.hash !== `#${button.dataset.page}`) location.hash = button.dataset.page;
      return;
    }
    if (button.dataset.setupPath && setupChoices.some(option => option.id === button.dataset.setupPath)) {
      const inTask = Boolean(button.closest('.task-card'));
      setupPath = button.dataset.setupPath;
      renderPage();
      const container = inTask ? $('.task-card') : $('#setup-start');
      container.querySelector(`[data-setup-path="${setupPath}"]`).focus({ preventScroll: true });
      container.scrollIntoView({ block: 'start' });
      return;
    }
    if (button.dataset.guidedPrediction) {
      const stageId = selectedStage(location.hash).id;
      const feedback = guidedPrediction(stageId, button.dataset.guidedPrediction);
      guidedPredictions[stageId] = button.dataset.guidedPrediction;
      document.querySelectorAll('[data-guided-prediction]').forEach(option => option.setAttribute('aria-pressed', String(option === button)));
      $('#guided-prediction-feedback').textContent = feedback;
      return;
    }
    if (button.hasAttribute('data-guided-to-worksheet')) {
      const report = guidedReports[selectedStage(location.hash).id];
      const evidence = [state.decisionDraft.evidence, guidedEvidence(report)].filter(Boolean).join('\n\n');
      if (evidence.length > 10000) { toast('Worksheet evidence field would exceed 10,000 characters. Review or export existing notes before adding this summary.'); return; }
      state.decisionDraft.evidence = evidence;
      save();
      $('#guided-import-status').textContent = 'Report summary added to your personal decision worksheet. No live checkpoints selected; review the evidence and limitations yourself.';
      return;
    }
    if (button.dataset.architecture && architecturePaths.some(path => path.id === button.dataset.architecture)) {
      architecture = button.dataset.architecture;
      $('#architecture-detail').innerHTML = renderArchitecturePath(architecture);
      document.querySelectorAll('[data-architecture]').forEach(option => option.setAttribute('aria-pressed', String(option.dataset.architecture === architecture)));
      return;
    }
    if (button.hasAttribute('data-download-decision')) {
      try {
        const url = URL.createObjectURL(new Blob([decisionMarkdown(state.decisionDraft)], { type: 'text/markdown;charset=utf-8' }));
        const link = document.createElement('a');
        link.href = url;
        link.download = 'security-telemetry-decision.md';
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        $('#decision-status').textContent = 'Download requested. If your browser blocks it, use Copy Markdown or the manual-copy preview below. Review before sharing; no results were verified automatically.';
      } catch (error) {
        $('#decision-status').textContent = `Download unavailable: ${error.message} Copy your notes manually.`;
      }
      return;
    }
    if (button.hasAttribute('data-copy-decision')) {
      try {
        await navigator.clipboard.writeText(decisionMarkdown(state.decisionDraft));
        $('#decision-status').textContent = 'Draft Markdown copied. Review and sanitize before sharing; no results were verified automatically.';
      } catch (error) {
        $('#decision-preview').open = true;
        $('#decision-markdown').focus();
        $('#decision-markdown').select();
        $('#decision-status').textContent = `Clipboard unavailable: ${error.message} Draft selected below; copy it manually.`;
      }
      return;
    }
    if (button.hasAttribute('data-clear-decision')) {
      if (!confirm('Clear this browser decision worksheet? Export any notes you need first. Learning progress and Azure resources are unchanged.')) return;
      state.decisionDraft = {};
      save();
      renderPage();
      $('#decision-status').textContent = 'Worksheet cleared. Learning progress and Azure resources unchanged.';
      return;
    }
    if (button.dataset.path) {
      const path = learningPaths.find(path => path.id === button.dataset.path);
      state.activePath = path.id;
      state.labMode = 'live';
      $('#stage-search').value = '';
      save();
      location.hash = path.stages[0];
      return;
    }
    if (button.hasAttribute('data-resume')) {
      resumeOnNavigation = true;
      $('#stage-search').value = '';
      location.hash = state.lastStage;
      return;
    }
    if (button.hasAttribute('data-clear-path')) {
      state.activePath = null;
      save();
      renderPage();
      $('#stage-content').focus();
      return;
    }
    if (button.dataset.stage) {
      resumeOnNavigation = false;
      if (!button.closest('#stages')) $('#stage-search').value = '';
      if (location.hash === `#${button.dataset.stage}`) { renderNavigation(); return; }
      location.hash = button.dataset.stage;
      return;
    }
    if (button.dataset.instruction !== undefined) goToInstruction(Number(button.dataset.instruction));
    if (button.dataset.readingMode) {
      state.readingMode = button.dataset.readingMode;
      save();
      renderPage();
      $(`[data-reading-mode="${state.readingMode}"]`).focus();
      $('#guided-work').scrollIntoView({ block: 'start' });
    }
    if (button.dataset.reviewStep !== undefined) {
      const stage = selectedStage(location.hash);
      const position = Number(button.dataset.reviewStep);
      const id = instructionId(stage, position);
      const reviewed = !state.reviewedSteps.includes(id);
      state.reviewedSteps = state.reviewedSteps.filter(step => step !== id);
      if (reviewed) state.reviewedSteps.push(id);
      state.positions[stage.id] = position;
      save();
      button.setAttribute('aria-pressed', String(reviewed));
      button.className = reviewed ? 'reviewed-button' : 'primary';
      button.textContent = reviewed ? '\u2713 Reviewed' : 'Mark instruction reviewed';
      const dot = $(`.instruction-outline [data-instruction="${position}"] .instruction-dot`);
      dot.classList.toggle('is-reviewed', reviewed);
      dot.textContent = reviewed ? '\u2713' : String(position + 1);
      document.querySelectorAll('.instruction-outline [data-instruction]').forEach(item => {
        if (Number(item.dataset.instruction) === position) item.setAttribute('aria-current', 'step');
        else item.removeAttribute('aria-current');
      });
      $('#instruction-progress').textContent = `${stage.steps.filter((_, n) => state.reviewedSteps.includes(instructionId(stage, n))).length}/${stage.steps.length} instructions reviewed`;
    }
    if (button.dataset.jump) {
      const target = $(`#${button.dataset.jump}`);
      for (let ancestor = target; ancestor; ancestor = ancestor.parentElement) {
        if (ancestor.tagName === 'DETAILS') ancestor.open = true;
      }
      const heading = target.querySelector('h2, summary') || target;
      if (!heading.hasAttribute('tabindex')) heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
      target.scrollIntoView({ block: 'start' });
    }
    if (button.hasAttribute('data-review-instruction')) goToInstruction((state.positions[selectedStage(location.hash).id] ?? 0) + 1, true);
    if (button.hasAttribute('data-open-environment')) {
      if (state.labMode === 'simulation') {
        state.labMode = 'live';
        save();
        renderPage();
      }
      $('#environment').open = true;
      $('#settings').elements.namedItem('kitPath').focus();
      $('#environment').scrollIntoView({ block: 'start' });
    }
    if (button.hasAttribute('data-show-explorer')) {
      const panel = $('#stage-exploration');
      if (panel) panel.open = true;
      $('#explorer-title').focus();
      $('#concept-explorer').scrollIntoView({ block: 'start' });
    }
    if (button.dataset.explorerChoice) {
      stopPlayback();
      updateExplorer(explorers[selectedStage(location.hash).id], button.dataset.explorerChoice, button.dataset.value);
      renderVisual();
      $(`[data-explorer-choice="${button.dataset.explorerChoice}"][data-value="${button.dataset.value}"]`).focus({ preventScroll: true });
    }
    if (button.dataset.explorerNode !== undefined || button.dataset.explorerAction) {
      stopPlayback();
      traceAction(explorers[selectedStage(location.hash).id], button.dataset.explorerAction || button.dataset.explorerNode);
      renderVisual();
      const target = button.dataset.explorerNode !== undefined ? `[data-explorer-node="${button.dataset.explorerNode}"]` : `[data-explorer-action="${button.dataset.explorerAction}"]`;
      ($(target).disabled ? $('.flow-node.is-active') : $(target)).focus({ preventScroll: true });
    }
    if (button.dataset.simulationAction) {
      const explorer = explorers[selectedStage(location.hash).id];
      const wasPlaying = explorer.playing;
      stopPlayback();
      if (button.dataset.simulationAction === 'play' && !wasPlaying) playSimulation();
      else {
        if (button.dataset.simulationAction !== 'play') traceAction(explorer, button.dataset.simulationAction);
        renderVisual(true);
      }
      const target = $(`[data-simulation-action="${button.dataset.simulationAction}"]`);
      (target.disabled ? $('[data-simulation-action="play"]') : target).focus({ preventScroll: true });
    }
    if (button.dataset.copy !== undefined) {
      const command = commands[Number(button.dataset.copy)];
      const placeholders = command.includes('00000000-0000-0000-0000-000000000000') || command.includes('<experiment-') || command.includes('<baseline-');
      try {
        await navigator.clipboard.writeText(command);
        toast(placeholders ? 'Template copied. Replace placeholder settings or UTC timestamps before running.' : 'Copied. Review before running in PowerShell.');
      } catch (error) {
        toast(`Clipboard unavailable: ${error.message} Select and copy the command text manually.`);
      }
    }
    if (button.dataset.answer !== undefined) {
      state.answers[selectedStage(location.hash).id] = Number(button.dataset.answer);
      save();
      const stage = selectedStage(location.hash);
      const answer = state.answers[stage.id];
      document.querySelectorAll('[data-answer]').forEach(option => option.setAttribute('aria-pressed', String(Number(option.dataset.answer) === answer)));
      $('.quiz-feedback').textContent = `${answer === stage.answer ? 'Correct.' : 'Not quite.'} ${stage.explanation}`;
    }
  });
  function updateExplorerInput(input) {
    const key = input.dataset.explorerInput;
    stopPlayback();
    updateExplorer(explorers[selectedStage(location.hash).id], key, input.value);
    const keepControl = input.type === 'range' || input.tagName === 'SELECT';
    renderVisual(keepControl);
    if (!keepControl) $(`[data-explorer-input="${key}"]`).focus({ preventScroll: true });
  }
  document.addEventListener('input', event => {
    const field = event.target.dataset.decisionField;
    if (decisionFields.some(([id]) => id === field)) {
      state.decisionDraft[field] = event.target.value;
      save();
      $('#decision-markdown').value = decisionMarkdown(state.decisionDraft);
      $('#decision-status').textContent = invalidSavedState || !$('#storage-warning').hidden ? 'Draft updated for this visit. Browser storage warning above explains why it may not persist.' : 'Draft saved in this browser. Not shared or verified.';
      return;
    }
    if (event.target.id === 'stage-search') { renderNavigation(); return; }
    if (!event.target.dataset.explorerInput || event.target.tagName === 'SELECT') return;
    updateExplorerInput(event.target);
  });
  $('#clear-search').addEventListener('click', () => {
    $('#stage-search').value = '';
    renderNavigation();
    $('#stage-search').focus();
  });
  document.addEventListener('change', async event => {
    if (setupTasks.some(([id]) => id === event.target.dataset.setupCheck)) {
      const id = event.target.dataset.setupCheck;
      state.setupChecks = state.setupChecks.filter(check => check !== id);
      if (event.target.checked) state.setupChecks.push(id);
      save();
      $('#setup-progress').textContent = `${setupTasks.length - state.setupChecks.length} remaining`;
      return;
    }
    if (event.target.id === 'guided-report-file') {
      const stageId = selectedStage(location.hash).id;
      const file = event.target.files[0];
      if (!file) return;
      const version = (guidedImportVersions[stageId] || 0) + 1;
      guidedImportVersions[stageId] = version;
      delete guidedReports[stageId];
      $('#guided-result').innerHTML = renderGuidedResult(stageId);
      $('#guided-import-status').textContent = 'Reading local report. No upload or Azure connection.';
      try {
        if (file.size > maximumReportBytes) throw new Error('Report exceeds 1 MiB. Choose a small guided functional run, not raw logs.');
        const report = parseGuidedReport(await file.text(), stageId);
        if (guidedImportVersions[stageId] !== version) return;
        guidedReports[stageId] = report;
        if (selectedStage(location.hash).id === stageId && $('#guided-result')) {
          $('#guided-result').innerHTML = renderGuidedResult(stageId, report);
          $('#guided-import-status').textContent = 'Local report imported and checked for consistency, not authenticated against Azure. No checkpoints were selected.';
        }
      } catch (error) {
        if (guidedImportVersions[stageId] === version && selectedStage(location.hash).id === stageId && $('#guided-import-status')) $('#guided-import-status').textContent = `Import rejected: ${error.message}`;
      } finally {
        event.target.value = '';
      }
      return;
    }
    if (event.target.dataset.explorerInput && event.target.tagName === 'SELECT') {
      updateExplorerInput(event.target);
      return;
    }
    const id = event.target.dataset.check;
    if (!checkpointIds.has(id)) return;
    state.checks = state.checks.filter(check => check !== id);
    if (event.target.checked) state.checks.push(id);
    save();
    renderNavigation();
  });
  $('#settings').addEventListener('submit', event => {
    event.preventDefault();
    const settings = Object.fromEntries(Object.keys(defaults).map(key => [key, $('#settings').elements.namedItem(key).value.trim()]));
    const error = validateSettings(settings);
    $('#settings-status').textContent = error || (settings.kitPath ? 'Environment applied. Commands now use your saved folder. Copy and run the updated setup block in any open terminal.' : 'Environment applied. Setup commands will ask for your repository or kit folder in PowerShell. Copy and run the updated block in any open terminal.');
    if (error) return;
    state.settings = settings;
    state.kitPathConfirmed = Boolean(settings.kitPath);
    save();
    renderPage();
  });
  $('#reset').addEventListener('click', () => {
    if (!confirm('Reset reviewed instructions, learning checkpoints, and quiz answers? Your environment settings will be kept. This does not change Azure.')) return;
    state.checks = [];
    state.answers = {};
    state.reviewedSteps = [];
    state.positions = {};
    save();
    renderPage();
    toast('Learning progress reset. Azure resources unchanged.');
  });
  $('#theme').addEventListener('click', () => {
    document.documentElement.dataset.theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && playbackStage) {
      stopPlayback();
      renderVisual(true);
    }
  });
  document.addEventListener('focusin', event => {
    if (playbackStage && event.target.matches('.flow-node')) {
      const step = event.target.dataset.explorerNode;
      stopPlayback();
      renderVisual(true);
      $(`[data-explorer-node="${step}"]`).focus({ preventScroll: true });
    }
  });
  addEventListener('pagehide', stopPlayback);
  addEventListener('hashchange', () => {
    renderPage();
    if (resumeOnNavigation && pageKind() === 'stage') focusInstruction();
    else {
      $('#stage-content').focus();
      $('#stage-content').scrollIntoView({ block: 'start' });
    }
    resumeOnNavigation = false;
  });
  renderPage();
}

if (typeof document !== 'undefined') start();
