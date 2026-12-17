# Logic Apps Standard design lab and reference

Static, dependency-free self-paced handbook for Logic Apps developers, platform / operations
engineers, and architects / technical leads. Inspired by the stage-based
[SupportBuddy workshop](https://jamelachahbar.github.io/foundryagents-workshop-supportbuddy/)
and [Azure AI Gateway Labs](https://azure.github.io/aigateway/labs/quickstart/)'
objectives, numbered tasks, and checkpoints.
Stages cover persistence, HTTP batching, Event Hubs run boundaries, controlled measurement,
and deliberate cleanup. Hosted participants run commands in PowerShell, not the browser.

## Hosted delivery (recommended)

Serve this manual on GitHub Pages; participants need only a browser for the
interactive experience. They download the complete kit from the website and use
Windows PowerShell 5.1+ plus Azure CLI for deployment and live workflow tests.
No Node.js, Python, repository clone or local web server is needed by participants.

The [Pages workflow](../.github/workflows/pages.yml) runs offline kit checks,
builds the static site and kit ZIP, runs the manual tests, then deploys only
`manual/dist`. The build/test job runs on Windows for existing PowerShell checks;
the deployment job has Pages/OIDC permissions, not Azure credentials.
See [owner activation steps](../README.md#publish-to-github-pages-lab-owner).
The trigger targets `main`; adjust it for a different publishing branch.

Hosted mode shows script-first test instructions without disabled local-runner
buttons. It never opens a runner session or connects to localhost or Azure.
The optional loopback runner remains a separate maintainer/advanced-user mode.

### Client-only data boundary

- Progress, environment names, quiz answers and worksheet notes persist in
  this browser's localStorage. No application server or cross-device sync exists.
- Guided JSON reports are read with the browser file picker and kept in tab
  memory until reload. Adding a report summary to the worksheet explicitly saves
  that summary locally; the raw report is not saved in localStorage or uploaded.
- Deployment outputs, Azure credentials and raw evidence remain with local
  scripts/Azure tools. Never paste secrets or customer data into the manual.
- Browser storage is unencrypted, can be cleared, and is shared by origin rather
  than repository path. Other pages hosted on the same origin share that trust
  boundary. Export worksheet notes before clearing browser data or switching devices.
- GitHub receives ordinary site and asset requests, not form values or report
  contents. Do not put sensitive data in URLs. External reference links navigate
  to their respective sites only when opened.

## Scenario and purpose

The lab uses a fictional security telemetry platform to compare Logic Apps Standard
workflow designs. Use synthetic events in an isolated Azure lab to measure backing-storage
transactions per verified event, compare workflow type, batching and loop design,
and prepare an evidence pack and follow-up data-request list.

Retention and plan sizing are follow-up experiments, not automated comparisons.
The lab uses synthetic events rather than reproducing Sentinel extraction or
end-to-end raw-data delivery. Architecture alternatives are design options, not
part of the deployed lab topology.

The hybrid pattern is based on Kent Weare's
[Using Stateful and Stateless together in Logic Apps (Standard)](https://youtu.be/ivDRxomVD94?t=158)
(parent / child pattern at 2:38). Start here and both hybrid exercises link to the video.
Its workload-specific performance figures are not measured results or guarantees for this lab.

## Ordered lab navigation

The main path is shared across the home roadmap, sidebar and Previous / Next:
Prepare (live only) → The event → Stateful → Stateless → Hybrid → ForEach vs Select →
Batch + stateless → Producer → Event Hubs → Controlled measurement → Conclude + clean up.
Choosing a track on the home page updates its start button without navigating.
Browser simulation excludes setup and never displays execution commands.

Every exercise states **where to work**, **when to run scripts**, **what not to repeat**,
**expected success**, and **what to do on failure**. Only the current instruction is
displayed. **Back / Continue** replaces that instruction in place; the final Continue
replaces it with results and checkpoints. Only then does **Next exercise** appear.
Moving forward records reading progress, not execution or verification.
There are no on-page jump links, instruction-outline shortcuts, reading-mode switch,
track switch, reference sidecars or alternative test panels inside an exercise.
The sidebar keeps exercise shortcuts and search available from every instruction
and results screen. Navigation preserves each exercise's current instruction and,
within the tab, its results screen; it never runs commands or marks checkpoints.
Optional reference pages remain in the collapsed sidebar menu, outside the guided
task content. Change track from the lab overview. Saved instruction indices remain compatible.
Simulation hides the live verification counters. Live results label checkpoints as
self-reported; navigation and completed reading never stand in for Azure evidence.
Applying environment changes keeps the editor and its status visible, with regenerated
commands below. Re-adding an imported report summary does not duplicate worksheet evidence.
The existing setup test can supply the Stateful baseline report; no duplicate run is
required. Later commands use the kit root rather than `kit\scripts`; initialize
the terminal context once per new PowerShell terminal after applying the real environment.

Producer comparisons take at least about 42 minutes because their commands deliberately
pause between calls. Real-query deployment/seeding, per-variant measurement, pricing,
retention and plan sizing are advanced extensions on the separate Quick reference page,
not panels interleaved into the guided exercises. Their original instruction IDs
remain stable so saved progress is not reassigned.

Hosted instructions are the single execution path. Relevant source files, browser
models and guided-report import appear inside the instruction that needs them.
The conclusion worksheet is embedded in the conclusion task, not a navigation detour.
Reference and mission pages remain accessible from the overview and retain a return
button without overwriting the saved place. Local-runner infrastructure remains
available for maintainers, but its alternative test panels are not in the guided UI.

### Supporting pages

- **Architecture mission** (`#mission`) frames an example multi-SOC security telemetry
  scenario. Six selectable requirement paths explain movement, persistence, recovery,
  decision gates, and what the lab does or does not execute. Candidates are not automatic
  production recommendations. Bulk raw landing, analyst access and stream distribution
  are optional architecture considerations alongside the core cost-mechanics experiments.
- Optional design models include **Question > Prediction to challenge > Experiment >
  Evidence and limits**. All 13 workflow variants remain covered by the ordered path.
- **Decision worksheet** (`#decision`) records requirements, predictions, placement,
  workflow choice, evidence, remaining validation, operational ownership, and recommendation.
  It saves sanitized personal notes in the existing browser-local progress record and
  downloads or copies a Markdown draft without uploading anything. A live manual-copy
  preview remains available when embedded browsers block downloads or clipboard access.
  No credentials, real telemetry or private evidence belong here. Clear worksheet is
  separate from Reset learning progress.
  Saving or exporting never marks live checkpoints. Capture, delegation, production controls,
  representative load, real delivery and outage recovery are explicitly scoped as design
  review or separate extensions, not silently claimed as tested.

- **Start here** is the default landing page (`#home` or no hash). It shows track
  selection, a matching start/resume action, the complete roadmap and which window to use.
- Sidebar exercise shortcuts work throughout the lab, including Prepare and results.
  The current exercise stays highlighted, and revisiting an exercise keeps your place.
  Legacy role-route state does not change Next / Previous navigation.
- **Resume where I stopped** restores the last topic and focuses its saved live
  instruction or its explorer in the simulation track.
  Opening the quick reference does not overwrite that resume point.
- **Find a lab topic** searches titles, common terminology, and exact workflow names without
  sending the query anywhere. Empty results offer clear recovery; Clear search restores all topics.
- **Quick reference** (`#reference`) compares all 13 workflow definitions and includes a
  decision guide, glossary, evidence checklist, and troubleshooting.
- On mobile, **Exercises / follow in order** starts collapsed and opens automatically for search results.
  Crossing the mobile breakpoint updates the menu: collapsed on narrow screens unless
  searching, expanded on wider screens. Existing `#prepare`, `#hybrid`, and other topic links remain valid.
- Narrow-screen buttons, disclosure summaries and form controls have a minimum
  44 CSS-pixel target height. Form text uses 16px to avoid automatic input zoom on
  mobile browsers. Wide workflow tables and reference diagrams scroll inside
  their own containers; reference diagrams can receive keyboard focus for scrolling.

Navigation is reading guidance, not authorization or production recommendations. Every live
exercise still requires the correct kit, approved deployment, and required access. The handbook
does not define organizational policy or synchronize team progress or evidence.

## Guided learning experience

### Customer-focused scope

The main story is a high-volume security telemetry platform serving multiple SOCs:
first decide whether data should move through a workflow at all. Raw landing,
analyst access and independent streams are design choices; the live lab then
compares workflow durability, batching, receiver grouping and measured storage
activity for work that still needs Logic Apps.

Each stage exposes its objective, outcomes and prerequisites before instructions.
**Browser simulation** shows the interactive model and a knowledge check without
live commands, imports or runtime checkpoints. **Live Azure lab** retains the full
script-first instructions, report import and verification flow. The selected
track persists locally; existing saved progress and deep links default to the
live track until the participant explicitly switches.

Existing self-reported setup reminders remain in saved progress for compatibility.
They do not validate Azure, skip launcher checks, approve deployment or mark
runtime checkpoints. Reset learning progress keeps environment settings.

Architecture context starts with raw landing, not a presumed hybrid solution.
Report import goes straight to the file/result; run-count prediction is optional.
The decision worksheet shows four answers first: placement, design, evidence and
recommendation. Requirements, predictions, risks and operational notes remain in
an expandable section and are still persisted/exported. Setup field help,
production follow-up and background references are expandable too.

All 13 workflows, simulations, report checks and cleanup safeguards
remain available. This is not a full Sentinel ingestion-tier, retention, data-lake
or production migration workshop, and no fixed saving is asserted.

### Beginner entry

Start here offers an explicit track choice. Browser simulation starts with
**The event**, with no download, account, terminal or environment configuration.
Live Azure lab starts with **Prepare**; reference material is optional.

For live tests, download the complete kit ZIP from **Start here** or **Prepare**,
then use **Extract All**. In the extracted `kit\scripts` folder, run `.\start-lab.ps1`.
**Prepare** gives one launcher instruction, with two alternatives: use a lab someone
provided, or create an approved personal lab. Choose the same path when prompted in
PowerShell. The launcher requires `RUN` for the shared lab's first synthetic test or
`DEPLOY` before creating billable resources for a personal lab.

The guide explains what `lab-outputs.json` is, who supplies it, its exact location
directly under `kit`, and why not to create/edit/upload it manually. Local checks
give actionable messages for missing or mismatched files. The context block for later
exercises stops on the all-zero example subscription before any Azure call. Setup-path selection
lasts only for the current page session and does not verify results or mark progress.

For later comparisons, the working folder has no fixed default. Save your actual repository or kit path
in **Your lab environment**, then **Apply environment** and recopy the command.
Leave the optional folder blank to receive a PowerShell prompt instead. The
context block checks for `scripts\test-local.ps1`, recognizes a repository's `kit`
subfolder, use a literal path (including spaces, apostrophes and brackets), and
print the resolved working folder before proceeding. No repository folder name
is assumed. The browser cannot read your filesystem or change an existing terminal;
the chosen path and terminal commands are kept separate explicitly.
Old automatically supplied `C:\labs\logicapps\kit` values become unset on load.
If that really is your folder, explicitly save it once to confirm it. Other saved
folder paths are preserved.

The Logic Apps-inspired presentation uses white surfaces, Azure-blue controls, blue/purple
workflow cards, and dotted designer canvases. Light is the default; the header toggles dark mode
(`?clawpilotTheme=dark` also selects it). Sidebar shortcuts select exercises; required
models and report import remain inline, without section-jump controls in exercises.
The supplied [Logic Apps logo](./logic-apps.svg) is reused unchanged in the header,
Logic Apps diagram icons, and favicon, preserving its original colors in both themes.

Each live exercise starts with its task brief, then follows **Act > Check > Continue**.
Simulation exercises display the model and a learning check:

- **Explore:** click resources in the dependency map; trace a sample event through stateful,
  stateless, or hybrid actions; change severity and inspect the payload after each operation.
  Severity changes commit on selection, retain dropdown focus, and restart the simulation.
  **Missing field** omits severity from the input, then Normalize supplies `INFO` and Enrich
  adds `sentinel-default`: this is a successful path, not a transformation error.
  The expected severity path is shown above the diagram.
  Per-event, batch, and Event Hubs diagrams support **Run / Pause**, **Next step**,
  **Replay**, and **Reset**, with animated highlights, explicit node states, payload excerpts,
  and a recent simulated-step log. **Transform error** illustrates failed normalization,
  skipped actions, stateless HTTP 422, and the hybrid parent's HTTP 502.
  Large SVG arrows show flow direction. Current nodes use a blue fill and animated halo;
  completed nodes turn green, failures turn red, and skipped branches use dashed links.
  Arrow highlighting and moving packets follow playback; reduced motion keeps static cues.
  Batch playback includes partial batches, separate hybrid child runs, and completed-event
  counts. Event Hubs grouping remains hypothetical and uses summaries, not HTTP responses.
  Navigation, input changes, or hiding the page stops playback. Controls remain keyboard
  accessible, animations honor reduced motion, and simulation never marks real checkpoints.
- **Do:** see one instruction at a time, with an exact location, numbered actions, relevant
  commands, and a specific result to check before continuing. Use **Continue**
  to continue in order; the last instruction opens the exercise review.
  Each instruction includes expandable help relevant to its stage.
- **Verify:** compare actual script output, mark self-reported outcome checkpoints, and answer
  the stage quiz. Merely exploring or reviewing instructions never marks Azure results verified.

The layout shows only the current instruction or its results. Required models and
report import stay inside the matching instruction. Terminal initialization appears
only when the current task has a command. Home shows the roadmap and background/reference
material; the guided path does not contain section-jump controls.

The batch explorer handles partial batches, shows parent and child runs separately, and
distinguishes ForEach Compose executions from Select executions. Event Hubs grouping is an
explicit hypothetical input, never a guaranteed receiver batch size.
The producer walkthrough is separate: it shows per-row, chunked and hybrid sends,
including six child calls for the 150-row example. It does not reuse the pure-mapping
ForEach / Select simulation or present predicted counts as live evidence.

The measurement explorer uses editable example values to demonstrate duration-adjusted idle
subtraction, including negative noise. It is not a live metrics dashboard or a monetary cost calculator.
Original static diagrams remain available in the collapsed reference section.

The optional measurement extensions include separate, multi-day retention and
plan-SKU comparison protocols. Retention comparisons wait beyond the configured
expiry; SKU comparisons keep workload and worker limit fixed. The `MaxWorkers`
setting is an autoscale ceiling, not a forced instance count. Run
`.\scripts\export-evidence-pack.ps1` from `kit` after `runs.csv` and
`measurements.csv` contain results. It writes a local summary and data-request
list; review it before sharing. No Azure operations run during export.

## Scenario tests and optional in-page execution

Every exercise has one primary instruction path with expected results and remaining
inspection. Browser-only exercises say explicitly that no Azure test is required.
Alternative local-runner test panels are not displayed in the guided experience.

Hosted participants keep using PowerShell commands in Instructions and may import
per-event guided reports; no server setup is required. The following mode is
optional and requires the complete repository.

From this repository's `manual` folder, run `npm run lab`, then open
<http://127.0.0.1:4174/#stateful>. This builds the site and starts a loopback-only
Node.js server. Requires Windows PowerShell 5.1+, Node.js 22+, Python 3 for the
kit archive build, and an existing Azure CLI sign-in for live tests. No new npm
dependencies are required.

If port 4174 is already occupied, use `npm run lab -- 4187` and open the printed
address. The host remains `127.0.0.1`; never replace it with a network interface.

The local manual shows the subscription, resource group and Logic App from its
sibling `kit/lab-outputs.json`. These are separate from the website's saved command
settings. Review the target and confirm each test. The wrapper rechecks deployment
context before running. Offline checks work without deployment outputs.

Supported in-page tests:

| Test | Expected evidence |
| --- | --- |
| Offline kit | Mocked checks pass; no Azure operations |
| Each per-event variant | 4 verified events, 4 calls, 0 failures; automatic guided report |
| Each batch variant | 7 verified events in 3 calls (3 + 3 + 1), 0 failures |
| Each synthetic producer variant | 4 verified rows in 1 call; send actions 4 / 2 / 4; delivery checked separately |
| Full live smoke | Existing verifier completes HTTP scenarios, producer sends, explicit child failure and pure-mapping replay |

Results and progress stay in the manual. This is safe narration from a local
wrapper, not a raw terminal stream or live internal action trace. Per-event
evidence is parsed with the same strict schema as manual imports; results never
mark checkpoints automatically. The server remembers the latest attempt per test
until stopped; reports and existing CSV evidence remain private in the kit.

Tests run one at a time. Repeated producer sends can exhaust outbound connections;
the small tests are functional checks, not a load generator. A timeout or stopped
runner cannot undo in-flight Azure work. Inspect TestId before retrying.
Failures show the phase and next checks, not raw Azure errors that might disclose
credentials. Inspect private evidence and Azure run history for deeper diagnosis.

The public website cannot execute PowerShell. It retains copyable Instructions
and local report import, without execution buttons. No cross-origin connection to localhost is
attempted. The local runner uses a per-start session token, Host/Origin checks,
same-origin JSON requests and fixed argument lists, not shell command strings.
It serves only the built manual; deployment outputs are never served as files.
Do not expose/proxy this server, use an untrusted kit, or treat a shared computer's
loopback interface as an account isolation boundary.

Interactive sign-in/setup, deployment, Event Hubs receiver changes, real-query
setup, controlled measurement and deletion remain deliberate manual steps.
The runner and PowerShell wrapper are excluded from `dist` and the downloadable
kit; local execution requires the complete repository.

Validation: `npm test` includes runner request-boundary checks, mocked process
results, strict report handoff and mocked PowerShell execution. No Azure operations
run in these tests. A real subscription is still required to validate live behavior.

## Guided functional runs

The stateful, stateless and hybrid per-event stages use one command in Instructions,
then **Check a live test report**. The simulation's Input > Normalize > Enrich field
strip and optional run-count prediction remain available. Run four events from
the configured terminal with `-Guided`; parent and child boundaries stay separate.

Import the matching sanitized `guided-<TestId>.json` locally. The browser checks
the schema, scenario, counts and transformation contract, then shows reported
results and request-specific recovery guidance. This is self-reported runner
evidence, not independently authenticated Azure proof or a live action trace.
Actual internal timing and parent/child run counts are **not collected**.
Match TestId and UTC window in Azure for human inspection.

Imports are limited to 1 MiB and remain in tab memory until reload; no upload or
automatic checkpoint updates. An explicit button appends a limited summary to the
personal decision worksheet, preserving existing notes. Unknown fields, including
raw outputs and callback URLs, are rejected. Keep synthetic IDs only and do not
publish even sanitized evidence. Batch and Event Hubs guided imports are not yet
supported; their existing exercises remain available.

Narration/report writing are functional teaching aids, not measurement mode.
Website tests check UI/models, offline kit checks use mocks, live functional
checks verify responses, and controlled measurement remains a separate exercise.

## Build and preview (maintainers only)

Requires Node.js 22+ and Python 3 for building the kit archive and running the preview server. No npm installation is needed.

```powershell
Set-Location 'C:\_repos\logic-apps-design-lab\manual'
npm run build
npm test
npm run preview
```

Open <http://127.0.0.1:4173>. Serve over HTTP rather than opening the source HTML directly.
Clipboard access needs a secure context (localhost or HTTPS).

## Participant use

1. Open the owner's hosted website in your browser; no local manual setup is needed.
   In **Prepare**, download and extract the kit, and run the guided launcher. Use an assigned
   deployment, or obtain explicit approval for a personal deployment.
2. Import the first guided report in **Stateful baseline**.
3. For later comparisons, enter the extracted kit folder, subscription ID, resource group,
   and region under **Your lab environment**. Initialize each PowerShell terminal with the generated context block.
4. Follow **Next instruction** and **Next exercise**. Use search / Quick reference only when needed.
5. Follow stages; compare actual outputs before checking completion boxes.
6. Return to **Start here** to resume later. Share evidence only through approved team channels.

The website stores names, the reading mode, the selected track, the last topic,
the last instruction per stage, reviewed instructions,
self-reported checkpoints, and quiz answers in localStorage. Existing saved checkpoints
remain compatible. Explorer choices reset on reload and are not evidence.
It stores no Azure credentials, makes no Azure calls, and cannot verify participant execution.
Do not enter secrets in the environment form. Progress reset clears instruction positions,
reviewed instructions, checkpoints, and answers, but preserves environment settings, reading mode,
and navigation preferences. Personal browser progress is not a shared team completion record.
If browser storage is blocked, an explicit warning indicates that progress will not persist.

Historical run counts in the Event Hubs diagram are labeled as observations from 13 November 2026,
not fresh verification or guaranteed batch sizes. The advanced measurement stage requires a
one-hour idle baseline and separate experiment windows.

## Content and publishing

- [data.mjs](./data.mjs): stages, commands, checkpoints, and quizzes.
- [app.mjs](./app.mjs): navigation, environment configuration, copy controls, and local progress.
- [guide.mjs](./guide.mjs): landing roadmap, track selection, topic search, and technical reference.
- [journey.mjs](./journey.mjs): shared exercise order, core/optional instruction boundaries,
  execution guidance, architecture context and decision worksheet.
- [visuals.mjs](./visuals.mjs): interactive concept explorers and tested arithmetic models.
- [styles.css](./styles.css): responsive light/dark presentation.
- [build.mjs](./build.mjs): explicit publication allowlist from the sibling kit.

Build copies diagrams and referenced scripts, workflows, KQL, and Bicep into `dist`,
creates a ZIP from allowlisted kit sources, and versions browser module and stylesheet URLs
so rebuilding does not leave the next page load using stale instructions.
It does **not** copy deployment outputs, private documents, existing ZIPs,
run logs, measurements, or evidence. Unexpected files already in `dist` cause a build error
rather than silently publishing them.

After an owner reviews publication suitability and enables GitHub Pages with the
GitHub Actions source, the included workflow publishes **only the contents of `dist`**
on matching `main` pushes or manual dispatch. The workflow never publishes the
working kit directory. All site assets and links are relative, including subpath
deployments. Other static hosts can also serve the built output. No Azure
deployment occurs during website publication.

The sibling [kit](../kit) is the workflow/script source of truth.
Rebuild after changing its diagrams or referenced files. Local deployment outputs and
evidence are not modified by the manual build and must never be published.
