<p align="center">
  <img src="./manual/logic-apps.svg" width="64" height="64" alt="Azure Logic Apps">
</p>

<h1 align="center">Azure Logic Apps Standard design lab</h1>

<p align="center">
  <strong>See the flow. Test the boundary. Measure the trade-off.</strong><br>
  Interactive manual &middot; 13 core workflows + 3 optional real-query workflows &middot; Synthetic security telemetry
</p>

<p align="center">
  <a href="https://jamelachahbar.github.io/logic-apps-design-lab/">Open interactive lab</a> &middot;
  <a href="#start-here">Start here</a> &middot;
  <a href="#what-you-will-learn">Patterns</a> &middot;
  <a href="#watch-the-pattern-explained">Watch the video</a> &middot;
  <a href="#microsoft-learn-references">Microsoft Learn</a>
</p>

---

An interactive, self-paced lab for **developers, platform engineers, and architects**
investigating **Logic Apps Standard and backing-storage cost per processed event**.
This repository includes the learning website and the deployable lab kit.

> [!WARNING]
> **Educational lab, not production guidance.** This MIT-licensed open-source project
> is an independent learning resource, not an official Microsoft product,
> endorsement, or support commitment. Code, examples, documentation, and results
> are provided **"as is," without warranties or guarantees** of accuracy,
> security, availability, performance, or cost savings.
>
> Do not treat a lab result or suggested pattern as a validated recommendation
> for your organization. Independently review and test suitability, security,
> compliance, reliability, and current Azure pricing before adapting anything
> for production. Use synthetic data in an approved, isolated environment.
> You are responsible for resources you deploy, resulting charges, and cleanup.
> Consult current Microsoft documentation and your organization's review process
> for production decisions.

The scenario is a fictional platform that processes and distributes security
telemetry. Use synthetic events in an isolated Azure lab to measure how workflow
type, batching and loop design affect backing-storage transactions per verified
event. Export an evidence summary and a data-request list for follow-up tests.

Retention and plan sizing have separate experiment procedures. The lab does not
connect to Microsoft Sentinel; it simulates the log query with synthetic rows.

## Reference scenario and lab test flow

The reference pattern is a **producer**: a stateful Logic Apps Standard workflow
runs on a schedule, queries security logs, loops **For each row**, and sends every
row to Event Hubs with the built-in **Send event** action. Downstream consumers
read the hub. At millions of rows per day, per-row persisted loop iterations,
not stored capacity, tend to dominate backing-storage transactions.

The **producer module** is an isolated approximation of that shape. It keeps the
stateful **For each row → Send event** loop, but substitutes two parts so runs are
repeatable without a security workspace: an HTTP trigger replaces Recurrence, and
a synthetic Select replaces **Run query and list results**. It then tests design
levers that keep the stateful parent: batching sends with `chunk()` +
**Send Multiple Events**, and a stateful parent that hands rows to a stateless
sender child.

Results show how per-row persistence changes between variants. They do not
measure the overhead of Recurrence or the Azure Monitor Logs query action. To
confirm the real workflow, apply the winning variant to an actual
Recurrence → Run query workflow in an approved environment and compare per-API
storage counts against the same baseline window. The other
modules (per-event, batch transform, Event Hubs receiver) explain the underlying
mechanics; the receiver module tests the opposite direction and is secondary.

An optional, billable real-query exercise is now included in the kit. It queries
only a dedicated synthetic Log Analytics table, then runs the stateful
For each → Send event pattern; see the [kit guide](./kit/README.md#optional-real-log-analytics-query-exercise).
The working variant uses HTTP + managed identity. Azure Monitor Logs managed
connector examples remain disabled after live testing exposed an authentication
limitation in Standard; HTTP results do not measure that connector's overhead.
This is not a production-scale or Sentinel-data test. The kit also fetches EUR
rates from Azure Retail Prices API and estimates measured Storage transaction
charges with explicit conservative-rate-bound semantics.

```mermaid
flowchart LR
    subgraph Reference["Reference pattern"]
        Schedule["Recurrence"] --> Query["Run log query"]
        Query --> Loop["For each row (stateful)"]
        Loop --> Send["Send event"]
        Send --> Hub["Event Hubs"]
        Hub --> Consumers["Consumers"]
    end
    subgraph Lab["Producer module (isolated approximation)"]
        Http["HTTP trigger (controlled run)"] --> Rows["Synthetic query rows"]
        Rows --> Variant{"Variant"}
        Variant --> V1["For each → Send event"]
        Variant --> V2["chunk → Send Multiple Events"]
        Variant --> V3["For each chunk (stateful) → stateless child: For each → Send event"]
        V1 --> Out["Event Hubs producer-out"]
        V2 --> Out
        V3 --> Out
    end
```

## Architecture alternatives / secondary design review

```mermaid
flowchart LR
    Need{"What does the platform need?"}
    Need --> Landing["Preserve raw telemetry"]
    Need --> Access["Give SOC analysts access"]
    Need --> Distribution["Distribute a raw stream"]
    Need --> Process["Process or coordinate events"]
    Landing --> Capture["Evaluate Event Hubs Capture"]
    Access --> Delegate["Evaluate delegated queries"]
    Distribution --> Consumers["Evaluate independent Event Hubs consumers"]
    Process --> Compare["Compare stateful, stateless and hybrid"]
```

*Decision map, not a deployed topology.* Capture, delegated access, and independent
stream consumers are architecture alternatives to evaluate, not implemented lab exercises.
The map separates retaining raw data, giving analysts access, distributing a live
stream, and processing or coordinating selected events.

| Decide | Ask | Leave with |
| --- | --- | --- |
| **Placement** | Move data, grant access, or run a workflow? | A justified integration boundary |
| **Durability** | What must survive interruption or wait durably? | A stateful, stateless, or hybrid candidate |
| **Overhead** | What changes per verified event? | Evidence and limits, not assumed savings |

## Start here

| Your goal | Your starting point | Azure needed? |
| --- | --- | --- |
| **Understand the patterns** | [Open the manual](https://jamelachahbar.github.io/logic-apps-design-lab/) and choose **Browser simulation** | No |
| **Run real exercises** | Choose **Live Azure lab**, then **Prepare** and the [kit guide](./kit/README.md) | Yes; billable |
| **Review the implementation** | [Workflows](./kit/workflows), [infrastructure](./kit/infra/main.bicep), and [scripts](./kit/scripts) | No, to read |

### Use the hosted lab (recommended for participants)

Open the [interactive lab](https://jamelachahbar.github.io/logic-apps-design-lab/). The interactive manual,
simulations, worksheet and report import run in your browser. **No clone, Node.js,
Python or local web server is required.**

For live Azure exercises only:

1. Download **the complete lab kit (ZIP)** from the website and extract it.
2. Use **Windows PowerShell 5.1+ and Azure CLI** to run the deployment/test scripts.
3. Keep the website open for instructions; optionally import the generated
   per-event guided report. File selection reads it locally, not an upload.

Follow the numbered exercise path using **Back / Continue**, then **Next exercise**.
Each exercise labels Browser, PowerShell or Azure portal, explains exactly when to
run a command (or none), and gives expected results and failure guidance.
Prepare runs setup and the first stateful test once; reuse that successful report
in Stateful baseline instead of repeating it. Initialize the kit-root terminal
context once per new PowerShell terminal for later commands.
Real-query setup, pricing, retention and plan sizing are optional extensions, not
required detours; they live on the separate Quick reference page. Exercises show only
the current instruction, with required models and report import inline. Results appear
after the last Continue. No section-jump links or unrelated reference panels interrupt
the path.

| Data | Location |
|---|---|
| Learning progress, selected track, setup reminders, environment names and worksheet notes | This browser's localStorage |
| Imported guided reports | Tab memory until reload; an explicitly added worksheet summary persists locally |
| Deployment outputs, credentials and raw evidence | Participant's machine / Azure tools, never the website |

No application backend, customer account, telemetry collection or Azure connection
is used by the hosted manual. GitHub still receives normal website/asset requests
and any data in URLs; never put customer data or secrets in links or forms.
Browser storage is unencrypted, origin-scoped, can be cleared and does not sync
between devices. Export worksheet notes you need to keep; other sites on the
same Pages origin share its browser-storage security boundary.

### Publish to GitHub Pages (lab owner)

The [Pages workflow](./.github/workflows/pages.yml) builds and tests the lab, then
publishes **only `manual/dist`**, including its allowlisted kit ZIP.
It does not deploy Azure resources or publish local evidence.

1. Review source, asset rights and intended website visibility before pushing.
   A private repository does not by itself guarantee a private Pages site.
2. Push this repository, including the workflow, to GitHub. Its push trigger uses
   `main`; change that branch filter if your publishing branch differs.
3. Under **Settings → Pages → Build and deployment**, select **GitHub Actions**.
4. Run **Actions → Publish interactive lab → Run workflow**, or push a change to
   the manual/kit on `main`. Approve the `github-pages` environment if required.
5. Open the deployment URL shown by the workflow and share that URL with participants.

Project URLs such as `https://<owner>.github.io/<repository>/` are supported:
assets, kit downloads and source links are relative; navigation uses URL hashes.
No custom domain or server is required. Publishing needs a GitHub repository
with Pages available and owner/admin permission; adding this workflow locally
does not publish a live site.

### Build and preview locally (maintainers / optional)

Requires **Node.js 22+**, **Python 3**, and PowerShell. No npm dependency installation
needed. Clone or download this repository, then open PowerShell in its root folder:

```powershell
Set-Location .\manual
npm run build
npm test
npm run preview
```

Open **<http://127.0.0.1:4173/#home>**. Keep the terminal running while you learn.
No Azure sign-in is needed for the browser simulations.

### Your learning journey

**Follow an event** &rarr; **Compare patterns** &rarr; **Optionally test in Azure** &rarr; **Record a decision**

- **See:** animated diagrams, highlighted actions, payload changes, and failure paths.
- **Do:** step through simulations; optionally run narrated per-event tests and import a sanitized report.
- **Explain:** complete four worksheet answers: placement, design, evidence, and next validation.

Progress stays in your browser. Simulations and report imports never automatically
mark live verification checkpoints. Imported reports are self-reported results,
not authenticated Azure traces; guided runs are functional checks, not benchmarks.

### Optional local runner (maintainers / advanced users)

Not needed for hosted participants. To execute fixed tests from a locally hosted
manual instead of copying commands, use the complete repository's `manual` folder:

```powershell
npm run lab
```

Open **<http://127.0.0.1:4174/#stateful>**. Keep the terminal open; after this one-time
startup, use **Tests for this scenario**:

**Review the test** &rarr; **Confirm the Azure target** &rarr; **Run** &rarr; **Compare expected / actual** &rarr; **Inspect evidence**

- Every scenario explains its required tests and what proves success.
- In-page execution covers offline kit checks, per-event and batch HTTP checks,
  small synthetic producer tests, and the full smoke/failure/replay verifier.
- Per-event reports arrive automatically; no file picker or terminal copying needed.
- First complete **Prepare** and sign in with Azure CLI. Live tests use this
  repository's private `kit/lab-outputs.json`, not the browser's saved folder.

The runner binds only to `127.0.0.1`, accepts predefined tests, and requires explicit
confirmation for each run. It does not expose a terminal or accept arbitrary commands.
Deployment, interactive sign-in, receiver switches, real-query setup, controlled
measurements, and deletion remain manual. Azure requests can incur charges; do not
retry a timed-out send blindly. Raw terminal output is withheld to protect secrets.

Public/static hosting remains simulation + copy-command mode. The local execution
server and wrapper are **not included in the published website**. Use only a trusted
local computer and repository; do not expose or proxy the runner onto a network.

## What you will learn

| Pattern | Experiment | Workflow definitions |
| --- | --- | --- |
| **Scheduled query → Event Hubs (producer)** | Compare per-row Send event, chunked Send Multiple Events, and a stateful chunk orchestrator calling a stateless sender child | [For each](./kit/workflows/wf-producer-foreach-stateful/workflow.json) / [batch](./kit/workflows/wf-producer-batch-stateful/workflow.json) / [hybrid](./kit/workflows/wf-producer-hybrid/workflow.json) + [child](./kit/workflows/wf-producer-send-stateless/workflow.json) |
| **Stateful vs. stateless** | Compare persistence and run boundaries for one event | [Stateful](./kit/workflows/wf-perevent-stateful/workflow.json) / [stateless](./kit/workflows/wf-perevent-stateless/workflow.json) |
| **Hybrid parent / child** | Coordinate durably; keep short processing stateless; inspect failures | [Hybrid](./kit/workflows/wf-perevent-hybrid/workflow.json) |
| **ForEach vs. Select** | Compare iteration and transformation at equal batch sizes; note response differences | [ForEach](./kit/workflows/wf-batch-foreach-stateful/workflow.json) / [Select](./kit/workflows/wf-batch-select-stateful/workflow.json) |
| **Batch + hybrid** | Compare stateless batch processing with a durable parent | [Stateless batch](./kit/workflows/wf-batch-select-stateless/workflow.json) / [hybrid batch](./kit/workflows/wf-batch-hybrid/workflow.json) |
| **Event Hubs ingestion** | Compare Split On with received batches and verify receiver behavior | [Split On](./kit/workflows/wf-eventhub-spliton/workflow.json) / [batch](./kit/workflows/wf-eventhub-batch/workflow.json) |

> [!IMPORTANT]
> Events are synthetic. Workflows normalize severity and add a routing **label**;
> they do **not** deliver to Microsoft Sentinel. Producer workflows send synthetic
> rows to a lab-only event hub. A parent does not give its
> stateless child durable checkpoints. Fewer actions or runs do not prove lower cost:
> verify outputs and compare isolated workloads with a matching idle baseline.

## Watch the pattern explained

**[Watch on YouTube: Using Stateful and Stateless together in Logic Apps (Standard)](https://youtu.be/ivDRxomVD94?t=158)**  
**Kent Weare** &middot; Linked at **2:38**, where the parent / child pattern starts.

The video explains the hybrid pattern behind this lab: combine stateful orchestration
with stateless processing. The lab lets you explore that boundary, compare other
patterns, and collect your own evidence. The video's performance figures are
workload-specific, not results or guarantees for this repository.

Applied to the scheduled query → Event Hubs producer, the pattern becomes
`ProducerHybrid`. A stateful parent runs the query, splits rows into chunks and
records durable chunk-level calls and outcomes. A stateless child sends each row of its
chunk in memory. Run history and recovery move from row level to chunk level:
failed chunks come back as seq ranges you can re-request. See
[kit/README.md](./kit/README.md#hybrid-stateful-orchestrator--stateless-sender).

Hybrid is not the default winner. Evaluate stateful batch sends when the
destination supports them and behavior remains equivalent; evaluate hybrid when
per-row work is required but chunk-level recovery is acceptable. Keep stateful
per-row processing when durable per-row progress matters. Choose using verified
delivery, measured storage overhead and replay risks, not action count alone.
See the [decision guide and stateless constraints](./kit/README.md#choose-the-boundary-not-just-fewer-actions).

Live runs also showed a second per-row cost: the built-in **Send event** action
opened about one outbound connection per call, and a single instance stalled
after 128 sends until SNAT ports recycled (four minutes). The hybrid child still
sends per row, so it shares this limit; batched sends do not. See
[Observed limit](./kit/README.md#observed-limit-one-outbound-connection-per-send).

## Microsoft Learn references

| Topic | Official documentation | Why read it |
| --- | --- | --- |
| Workflow types | [Standard and Consumption comparison](https://learn.microsoft.com/en-us/azure/logic-apps/single-tenant-overview-compare) | Understand Standard hosting and stateful / stateless differences |
| Parent / child calls | [Create callable or nestable workflows](https://learn.microsoft.com/en-us/azure/logic-apps/logic-apps-http-endpoint) | Understand request endpoints and workflow invocation |
| Stream processing | [Event Hubs built-in connector](https://learn.microsoft.com/en-us/azure/logic-apps/connectors/built-in/reference/eventhub/) | Check Send event / Send Multiple Events operations and per-connection throughput guidance |
| Outbound connections | [Troubleshoot intermittent outbound connection errors in App Service](https://learn.microsoft.com/en-us/troubleshoot/azure/app-service/troubleshoot-intermittent-outbound-connection-errors) | SNAT port limits behind the per-send stall |
| Batching rows | [`chunk()` function](https://learn.microsoft.com/en-us/azure/logic-apps/expression-functions-reference#chunk) | Split query rows into Send Multiple Events batches |
| Evidence | [Monitor workflows](https://learn.microsoft.com/en-us/azure/logic-apps/monitor-logic-apps-overview) | Understand metrics, logs, and monitoring |
| Raw landing alternative | [Event Hubs Capture](https://learn.microsoft.com/en-us/azure/event-hubs/event-hubs-capture-overview) | Evaluate landing a stream without per-event workflow processing |
| SOC access alternative | [Manage Sentinel workspaces with Azure Lighthouse](https://learn.microsoft.com/en-us/azure/lighthouse/how-to/manage-sentinel-workspaces) | Evaluate delegated cross-tenant access rather than copying data |

## What is in this repository?

| Folder | Contents |
| --- | --- |
| [manual](./manual/README.md) | Interactive website, simulations, report import, worksheet, and tests |
| [kit](./kit/README.md) | 13 core workflows, three optional real-query workflows, Bicep, PowerShell runners, KQL, diagrams, and cleanup tools |

The manual builds only from this repository's own kit. No private documents,
historical deployment, or external workspace is required.

## Before running in Azure

> [!WARNING]
> **Non-production lab. Azure resources incur charges, including while idle.**
> Requires Azure CLI, Windows PowerShell 5.1+, an approved subscription, and suitable
> permissions. Review [deployment and cleanup](./kit/README.md) first.

The WS plan, Event Hubs, storage, and telemetry are billable. Event Hubs uses
Microsoft Entra ID only (local/SAS auth disabled): the app's managed identity and the
deploying user receive Event Hubs data roles. Runtime storage still uses a shared-key
connection string, and endpoints are public. If policy blocks deployment, seek an
approved design or authorization. **Do not disable policies.**

## License

Original code and documentation are licensed under the [MIT License](./LICENSE).
The downloadable kit includes the same license text. Third-party assets,
including Microsoft product icons and trademarks, remain subject to their
respective owners' terms; the MIT License does not grant rights to those assets
or imply endorsement.

## Publishing and local data

- **Website:** publish only `manual/dist` after building. The build allowlists source files.
- **Source:** review every file before committing; do not upload a deployed lab folder wholesale.
- **Keep private:** `lab-outputs.json`, evidence, run logs, measurements, keys, tokens,
  signed callback URLs, connection strings, and real tenant identifiers.
- **Rights:** retain the MIT copyright and permission notice when redistributing
  original project material, and review third-party asset rights and attribution.

Git ignores common local artifacts; it is not a substitute for reviewing what you
share. Build and offline tests perform no Azure operations. Nothing is published automatically.
