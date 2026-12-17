import { copyFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { kitArchive, stages } from './data.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const kit = path.resolve(root, '..', 'kit');
const output = path.join(root, 'dist');
const files = new Map(['index.html', 'styles.css', 'app.mjs', 'data.mjs', 'visuals.mjs', 'guide.mjs', 'journey.mjs', 'guided.mjs', 'test-plans.mjs', 'runner-ui.mjs', 'logic-apps.svg'].map(name => [name, path.join(root, name)]));
files.set('LICENSE', path.resolve(root, '..', 'LICENSE'));
files.set('reference/scripts/start-lab.ps1', path.join(kit, 'scripts', 'start-lab.ps1'));
for (const name of ['per-event', 'batch-processing', 'eventhub-ingestion']) {
  files.set(`diagrams/${name}.svg`, path.join(kit, 'diagrams', `${name}.svg`));
}
for (const item of stages.flatMap(stage => stage.sources)) {
  files.set(item.href, path.join(kit, ...item.name.split('/')));
}
// Only known source files are published. Never copy deployment outputs, run logs, or evidence.
async function checkOutput(directory, prefix = '') {
  let entries;
  try { entries = await readdir(directory, { withFileTypes: true }); }
  catch (error) { if (error.code === 'ENOENT') return; throw error; }
  for (const entry of entries) {
    const name = prefix + entry.name;
    if (entry.isSymbolicLink()) throw new Error(`Refusing symlink in output: ${name}`);
    if (entry.isDirectory()) await checkOutput(path.join(directory, entry.name), `${name}/`);
    else if (!files.has(name)) throw new Error(`Unexpected output file: ${name}. Remove it explicitly before building a publishable site.`);
  }
}
files.set(kitArchive, null);
await checkOutput(output);
const bundled = new Map();
for (const name of files.keys()) {
  if (/\.(html|mjs|css)$/.test(name) && !name.includes('/')) {
    bundled.set(name, await readFile(files.get(name), 'utf8'));
  }
}
const version = createHash('sha256').update(JSON.stringify([...bundled])).digest('hex').slice(0, 16);
for (const [name, source] of files) {
  if (name === kitArchive) continue;
  const destination = path.join(output, ...name.split('/'));
  await mkdir(path.dirname(destination), { recursive: true });
  const content = bundled.get(name);
  if (content !== undefined) {
    // Version entry points and transitive imports together; an HTML-only query does not refresh imports.
    await writeFile(destination, content.replace(/(['"])(\.\/[\w-]+\.(?:mjs|css))\1/g,
      (_, quote, asset) => `${quote}${asset}?v=${version}${quote}`));
  } else {
    await copyFile(source, destination);
  }
}
const kitFiles = [
  'README.md', 'cost-rates.template.csv',
  'infra/main.bicep', 'infra/main.parameters.json', 'infra/real-query.bicep',
  ...['deploy', 'deploy-real-query', 'estimate-cost', 'export-evidence-pack', 'get-storage-rates',
    'lab-common', 'measure', 'run-tests', 'seed-query-data', 'send-eventhub', 'set-eventhub-scenario',
    'start-lab', 'teardown', 'test-local', 'verify-live'].map(name => `scripts/${name}.ps1`),
  ...['idle-baseline', 'stateful-table-growth', 'storage-ops-by-service', 'storage-ops-per-minute',
    'workflow-runs'].map(name => `queries/${name}.kql`),
  ...['per-event.svg', 'batch-processing.svg', 'eventhub-ingestion.svg', 'build-diagrams.mjs',
    'workflow-atlas.excalidraw'].map(name => `diagrams/${name}`),
  'workflows/host.json', 'workflows/connections.json', 'optional/real-query/connections.json',
  ...new Set(stages.flatMap(stage => stage.sources).map(item => item.name)
    .filter(name => /^(?:workflows|optional\/real-query\/workflows)\/wf-[\w-]+\/workflow\.json$/.test(name))),
  'optional/real-query/workflows/wf-producer-query-scheduled/workflow.json',
];
// Archive only named source files; never ZIP the working kit directory.
execFileSync('python', ['-c', `
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile
import sys
root = Path(sys.argv[1]).resolve()
files = {name: (root / name).resolve(strict=True) for name in sys.argv[3:]}
if any(file != root / name or not file.is_file() for name, file in files.items()):
    raise ValueError("Kit archive sources must be regular files at their allowlisted paths.")
license_path = root.parent / "LICENSE"
if license_path.resolve(strict=True) != license_path or not license_path.is_file():
    raise ValueError("Project license must be a regular file at its allowlisted path.")
with ZipFile(sys.argv[2], "w", compression=ZIP_DEFLATED) as archive:
    archive.writestr("kit/LICENSE", license_path.read_bytes())
    for name, file in sorted(files.items()):
        archive.writestr("kit/" + name, file.read_bytes())
`, kit, path.join(output, kitArchive), ...new Set(kitFiles)], { stdio: 'inherit' });
console.log(`Built ${files.size} allowlisted files (including the kit download) in ${output}. No deployment outputs or saved evidence included.`);
