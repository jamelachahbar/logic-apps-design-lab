import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const directory = path.dirname(fileURLToPath(import.meta.url));
const workflowRoot = path.resolve(directory, '..', 'workflows');
const colors = {
  stateful: { stroke: '#0078D4', fill: '#CFE4FA' },
  stateless: { stroke: '#107C10', fill: '#DFF6DD' },
  external: { stroke: '#495057', fill: '#F3F2F1' },
  evidence: { stroke: '#8A6100', fill: '#FFF4CE' },
};
const diagramDefinitions = [
  {
    id: 'per-event', title: '1. One event: where does processing run?', height: 900,
    subtitle: 'Blue = stateful action. Green = stateless action. Gray = caller/input. All routes return the same transformed event.',
    rows: [
      { workflow: 'wf-perevent-stateful', kind: 'Stateful', role: 'Fully stateful baseline',
        steps: [['One HTTP event', 'external'], ['Normalize', 'stateful'], ['Enrich', 'stateful'], ['Return event', 'stateful']],
        note: 'Transformation and run history live in one durable workflow. Compare this with the standalone stateless version.' },
      { workflow: 'wf-perevent-stateless', kind: 'Stateless', role: 'Standalone test AND child',
        steps: [['One HTTP event', 'external'], ['Normalize', 'stateless'], ['Enrich', 'stateless'], ['Return summary', 'stateless']],
        note: 'The same transformation runs inside Try / Catch / Finally. No durable child action history by default.' },
      { workflow: 'wf-perevent-hybrid', kind: 'Stateful', role: 'Durable parent from video', child: 'wf-perevent-stateless',
        steps: [['One HTTP event', 'external'], ['Parent invokes\nchild and waits', 'stateful'], ['Stateless child\nNormalize + Enrich', 'stateless'], ['Parent returns\nchild summary', 'stateful']],
        note: 'The parent persists orchestration, not the internal child checkpoints. Child failure is returned explicitly as HTTP 502.' },
    ],
    footer: 'Takeaway: hybrid changes the persistence boundary; it is not automatically faster or cheaper for a tiny two-action transformation.',
  },
  {
    id: 'batch-processing', title: '2. A batch: change run size separately from transformation style', height: 1140,
    subtitle: 'All four workflows receive events[]. Select still processes every item; it is not a loop that skips work.',
    rows: [
      { workflow: 'wf-batch-foreach-stateful', kind: 'Stateful', role: 'Action-per-item baseline',
        steps: [['HTTP batch', 'external'], ['ForEach\nup to 20 in parallel', 'stateful'], ['Normalize + Enrich\nfor every item', 'stateful'], ['Return count\nand loop results', 'stateful']],
        note: '100 events execute 200 inner Compose actions, plus control/response work. This does not equal 200 storage transactions.' },
      { workflow: 'wf-batch-select-stateful', kind: 'Stateful', role: 'One list transformation',
        steps: [['HTTP batch', 'external'], ['Select maps\nevery event', 'stateful'], ['Return all events', 'stateful']],
        note: 'Compare with ForEach at equal batch size. Its smaller diagnostic response is a confounder in the current instrumented lab.' },
      { workflow: 'wf-batch-select-stateless', kind: 'Stateless', role: 'Standalone test AND child',
        steps: [['HTTP batch', 'external'], ['Select maps\nevery event', 'stateless'], ['Return success\nand all events', 'stateless']],
        note: 'Try / Catch / Finally wraps the Select. Total input, output and intermediate memory still matter as batches grow.' },
      { workflow: 'wf-batch-hybrid', kind: 'Stateful', role: 'Durable batch parent', child: 'wf-batch-select-stateless',
        steps: [['HTTP batch', 'external'], ['Parent invokes\nchild and waits', 'stateful'], ['Stateless child\nSelect mapping', 'stateless'], ['Parent returns\nchild summary', 'stateful']],
        note: 'Combines batching and a stateless child. Isolate those two changes when measuring; do not attribute all gains to stateless.' },
    ],
    footer: 'Takeaway: compare equal event counts and outputs. Fewer action executions are a mechanism to investigate, not a measured cost saving.',
  },
  {
    id: 'eventhub-ingestion', title: '3. Real Event Hubs ingestion: split the received array or keep it?', height: 660,
    subtitle: 'Both workflows are stateful. This comparison changes the trigger run boundary, not the workflow persistence type.',
    rows: [
      { workflow: 'wf-eventhub-spliton', kind: 'Stateful', role: 'One received event per run',
        steps: [['20-event burst', 'external'], ['Event Hubs', 'external'], ['Receive array\nSplit On enabled', 'stateful'], ['20 runs\n1 event each', 'evidence'], ['Decode / transform\nrecord summary', 'stateful']],
        note: 'Verified in Azure for the saved matched burst. Each event identity and transformation was checked.' },
      { workflow: 'wf-eventhub-batch', kind: 'Stateful', role: 'Received batch per run',
        steps: [['20-event burst', 'external'], ['Event Hubs', 'external'], ['Receive array\nSplit On absent', 'stateful'], ['2 runs\n10 events each', 'evidence'], ['Decode / Select\nrecord summary', 'stateful']],
        note: 'Also verified. Group size depends on arrivals and partitions; slow single sends previously produced batches of one.' },
    ],
    footer: 'Takeaway: 20 versus 2 runs is an observed functional result. It is not a guarantee of batch size or 90% lower cost.',
  },
];

const escapeXml = value => String(value).replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[character]);
const allElements = [];
let elementIndex = 0;
let atlasOffset = 0;
const coveredWorkflows = new Set();

function addElement(type, x, y, width, height, attributes = {}) {
  const element = {
    id: `diagram-${++elementIndex}`, type, x, y: y + atlasOffset, width, height,
    angle: 0, strokeColor: '#495057', backgroundColor: 'transparent', fillStyle: 'solid',
    strokeWidth: 2, strokeStyle: 'solid', roughness: 0, opacity: 100, groupIds: [],
    frameId: null, roundness: null, seed: elementIndex * 131, version: 1,
    versionNonce: elementIndex * 137, isDeleted: false, boundElements: null,
    updated: 1, link: null, locked: false, ...attributes,
  };
  allElements.push(element);
  return element;
}

function addText(x, y, width, text, fontSize = 16, attributes = {}) {
  const lineCount = text.split('\n').length;
  return addElement('text', x, y, width, fontSize * 2.5 * lineCount, {
    strokeColor: '#000000', text, originalText: text, fontSize, fontFamily: 2,
    textAlign: 'left', verticalAlign: 'top', containerId: null,
    autoResize: false, lineHeight: 1.25, ...attributes,
  });
}

function svgText(x, y, text, fontSize = 16, anchor = 'start', family = 'Segoe UI, sans-serif') {
  return text.split('\n').map((line, index) => `<text x="${x}" y="${y + index * fontSize * 1.4}" font-family="${family}" font-size="${fontSize}" text-anchor="${anchor}" fill="#000000">${escapeXml(line)}</text>`).join('');
}

for (const diagram of diagramDefinitions) {
  const width = 1440;
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${diagram.height}" viewBox="0 0 ${width} ${diagram.height}" role="img" aria-labelledby="title description">`,
    `<title id="title">${escapeXml(diagram.title)}</title><desc id="description">${escapeXml(diagram.subtitle)}</desc>`,
    '<defs><marker id="arrow" markerWidth="10" markerHeight="8" refX="9" refY="4" orient="auto"><path d="M0,0 L10,4 L0,8 Z" fill="#495057"/></marker></defs>',
    '<rect width="100%" height="100%" fill="#ffffff"/>',
    svgText(24, 42, diagram.title, 26), svgText(24, 80, diagram.subtitle, 16),
  ];
  addText(24, 10, 1380, diagram.title, 26);
  addText(24, 68, 1380, diagram.subtitle, 16);

  for (const [rowIndex, row] of diagram.rows.entries()) {
    coveredWorkflows.add(row.workflow);
    const definition = JSON.parse(fs.readFileSync(path.join(workflowRoot, row.workflow, 'workflow.json'), 'utf8'));
    if (definition.kind !== row.kind) throw new Error(`Workflow kind mismatch: ${row.workflow}`);
    if (row.child && definition.definition.actions.Invoke_transform.inputs.host.workflow.id !== row.child) throw new Error(`Wrong child: ${row.workflow}`);
    if (row.workflow === 'wf-eventhub-spliton' && !definition.definition.triggers.When_events_arrive.splitOn) throw new Error('Split On diagram contradicts workflow.');
    if (row.workflow === 'wf-eventhub-batch' && definition.definition.triggers.When_events_arrive.splitOn) throw new Error('Batch diagram contradicts workflow.');

    const rowY = 130 + rowIndex * 240;
    svg.push(`<line x1="24" y1="${rowY - 15}" x2="1416" y2="${rowY - 15}" stroke="#d9dfe5"/>`);
    svg.push(svgText(24, rowY + 28, row.workflow, 14, 'start', 'Cascadia Code, monospace'));
    svg.push(svgText(24, rowY + 65, row.kind, 16));
    svg.push(svgText(24, rowY + 96, row.role, 14));
    addText(24, rowY + 5, 250, row.workflow, 14);
    addText(24, rowY + 53, 250, row.kind, 16);
    addText(24, rowY + 88, 250, row.role, 14);
    const nodeWidth = row.steps.length === 5 ? 190 : 240;
    const gap = 30;
    const nodeHeight = 120;
    for (const [stepIndex, [label, mode]] of row.steps.entries()) {
      const nodeX = 290 + stepIndex * (nodeWidth + gap);
      const nodeY = rowY + 14;
      if (nodeX + nodeWidth > width - 18) throw new Error(`Diagram overflows: ${row.workflow}`);
      const palette = colors[mode];
      svg.push(`<rect x="${nodeX}" y="${nodeY}" width="${nodeWidth}" height="${nodeHeight}" rx="6" fill="${palette.fill}" stroke="${palette.stroke}" stroke-width="2"/>`);
      const lineCount = label.split('\n').length;
      const textY = nodeY + nodeHeight / 2 - (lineCount - 1) * 11 + 5;
      svg.push(svgText(nodeX + nodeWidth / 2, textY, label, 16, 'middle'));
      const shape = addElement('rectangle', nodeX, nodeY, nodeWidth, nodeHeight, { strokeColor: palette.stroke, backgroundColor: palette.fill, roundness: { type: 3 } });
      const text = addText(nodeX + 12, nodeY + 14, nodeWidth - 24, label, 16, { containerId: shape.id, textAlign: 'center', verticalAlign: 'middle' });
      shape.boundElements = [{ type: 'text', id: text.id }];
      if (stepIndex < row.steps.length - 1) {
        const startX = nodeX + nodeWidth + 3;
        const endX = nodeX + nodeWidth + gap - 4;
        const centerY = nodeY + nodeHeight / 2;
        svg.push(`<path d="M${startX},${centerY} L${endX},${centerY}" fill="none" stroke="#495057" stroke-width="2" marker-end="url(#arrow)"/>`);
        addElement('arrow', startX, centerY, endX - startX, 0, { points: [[0, 0], [endX - startX, 0]], startBinding: null, endBinding: null, startArrowhead: null, endArrowhead: 'arrow', elbowed: false });
      }
    }
    svg.push(svgText(290, rowY + 178, row.note, 14));
    addText(290, rowY + 157, 1110, row.note, 14);
  }
  svg.push(svgText(24, diagram.height - 28, diagram.footer, 15));
  addText(24, diagram.height - 58, 1390, diagram.footer, 15);
  svg.push('</svg>');
  fs.writeFileSync(path.join(directory, `${diagram.id}.svg`), svg.join('\n'));
  atlasOffset += diagram.height + 100;
}

const actualWorkflowNames = fs.readdirSync(workflowRoot, { withFileTypes: true }).filter(entry => entry.isDirectory() && fs.existsSync(path.join(workflowRoot, entry.name, 'workflow.json'))).map(entry => entry.name);
if (coveredWorkflows.size !== 9 || actualWorkflowNames.some(name => !coveredWorkflows.has(name))) throw new Error('Diagram coverage does not match the nine actual workflows.');
const ids = new Set(allElements.map(element => element.id));
if (ids.size !== allElements.length) throw new Error('Duplicate element ID.');
for (const element of allElements) {
  if (element.type === 'text' && (element.strokeColor !== '#000000' || element.width <= 0 || element.height <= 0)) throw new Error('Invalid text geometry.');
  if (element.containerId && !ids.has(element.containerId)) throw new Error('Broken text binding.');
}
fs.writeFileSync(path.join(directory, 'workflow-atlas.excalidraw'), JSON.stringify({ type: 'excalidraw', version: 2, source: 'Logic Apps design lab visual guide', elements: allElements, appState: { viewBackgroundColor: '#ffffff', gridSize: null }, files: {} }, null, 2));
console.log(`PASS: 3 SVG diagrams and editable atlas generated; ${coveredWorkflows.size} workflow types/targets checked; ${allElements.length} elements validated.`);