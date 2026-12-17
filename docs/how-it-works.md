# QA Workbench: What We Built and How It Works

QA Workbench is a local web app for manual testing with Claude as the hands on the keyboard. A tester feeds in a
Jira story and its Xray test cases; the app extracts the requirements, designs detailed test cases for the tester
to approve, executes them in a real browser (web) or on a real device (BrowserStack, mobile) while the tester
watches and approves anything that changes data, and produces a branded HTML/PDF report and Jira-ready bug
drafts. It works for any project and runs entirely on each tester's own PC under their own Claude login.

## Principles

| Principle | What it means in practice |
|-----------|---------------------------|
| Files are the source of truth | Every story, test design, result, bug and memory entry is a plain file in the workspace. The app and VS Code read and write the same files, so work can move between them at any point |
| Local only | The app listens on `localhost:4780` on your PC. Nothing is hosted, nothing is uploaded, and it never talks to Jira or Xray |
| Your own Claude login | The engine is the official Claude Code command-line tool, signed in as you. No API keys, no shared account |
| The tester stays in charge | Only approved test cases run. Anything that saves, submits, deletes or leaves the test environment waits for an Allow. Status, Jira keys and the final word on results are always the tester's |
| Looks like human testing | Nothing typed into the app, test data, notes, bugs or reports mentions Claude, AI, bots or automation; data looks human-entered; recordings look like normal screen recordings |
| Learn once | Each project keeps a memory (App knowledge) of where pages are and how workflows go, so a path is explained once |

## The big picture

```mermaid
flowchart TB
  T(["Tester"]) -- uses --> UI["QA Workbench<br/>(browser tab, localhost:4780)"]
  T -. or .-> VS["VS Code +<br/>Claude Code extension"]
  UI <--> S["Local server (Node.js)"]
  S <--> F[("Workspace files<br/>projects / stories / runs")]
  VS <--> F
  S -- starts --> CC["Claude Code sessions<br/>(your login)"]
  CC -- writes results --> F
  CC -- "every browser action" --> G{{"Approval gate"}}
  G -. "Allow / Deny cards" .-> UI
  G -- web --> PW["Playwright browser tools"] --> CH["Chrome window"] --> WEB["Web app under test<br/>(test environment)"]
  G -- mobile --> CIC["Claude in Chrome extension"] --> MYCH["Your Chrome"] --> BS["BrowserStack App Live<br/>(real device)"]
```

- **The app** (`qa-workbench/`) is a small Node.js server plus a React interface. It reads and writes the workspace files, shows live progress, and starts Claude Code sessions.
- **Claude Code** does the thinking and the clicking. The app starts it in a locked-down mode for each job: it may only write inside the story (or run) folder, it cannot run shell commands or browse the web, and it can never read the credentials file.
- **The approval gate** sits between Claude Code and the browser. Every single browser action is checked by the app before it happens (see [The approval gate](#the-approval-gate)).
- **Web tests** drive a visible Chrome window through Playwright. **Mobile tests** drive BrowserStack App Live in your own Chrome through the Claude in Chrome extension.

## The life of a story

```mermaid
stateDiagram-v2
  direction LR
  [*] --> Intake: New story
  Intake --> Design: requirements extracted
  Design --> Ready: every case approved
  Ready --> Running: Start run
  Running --> Done: run finished
  Running --> Ready: run stopped
  Done --> Running: re-run
  Done --> [*]
```

Each stage has its own tab on the story page, and the stage is stored in the story's `status.json`.

| Stage | What happens | Files |
|-------|--------------|-------|
| Intake | Tester adds the Jira story and Xray cases (screenshots, PDF, text; drag and drop or Ctrl+V). **Extract requirements** turns them into requirements, scenarios, Xray cases and open questions. If the story has a clickable HTML prototype, **Review prototype** tries every requirement in it and records how it looks and behaves | `inputs/`, `story.md`, `prototype-review.md` |
| Design | **Design test cases** writes Positive, Negative and Edge cases per requirement ("<Type>: Verify that …" titles, exact requirement text, preconditions, steps, expected result), keeps Xray cases as given and covers each story scenario (marked for video). The tester edits, asks for revisions, approves, and downloads the **Xray CSV** | `test-design.json`, `<KEY>.csv` |
| Ready | All cases approved. The Run tab is unlocked | `status.json` |
| Running | Cases execute in the browser or on the device, with live steps, screenshots and approvals. The story is locked to the tester | `runs/<date>_<n>/` |
| Done | Results, evidence, HTML and PDF report. Bug drafts from failures | `runs/…/report.html`, `bugs.md` |

## Intake and design

```mermaid
flowchart TB
  J["Jira story +<br/>Xray cases<br/>(screens, PDF, text)"] --> IN["inputs/"]
  WN["Workflow notes<br/>(New story dialog)"] --> IN
  WN --> K[("App knowledge")]
  IN --> X["Extract requirements"]
  X --> SM["story.md<br/>requirements · scenarios ·<br/>Xray cases · open questions"]
  SM --> Q{"Open<br/>questions?"}
  Q -- yes --> A["Tester answers<br/>in the Intake tab"] --> SM
  PR["Clickable prototype<br/>(sprint library)"] --> RV["Review prototype<br/>(Chrome)"]
  SM --> RV
  RV --> PRV["prototype-review.md<br/>+ screenshots"]
  style PR stroke-dasharray: 5 5
  RV -- differences --> SM
  PRV -. optional .-> D
  Q -- no --> D["Design test cases"]
  K --> D
  D --> TD["test-design.json<br/>(all cases unapproved)"]
  TD --> R{"Tester review"}
  R -- edit / Ask for a revision --> TD
  R -- Approve --> OK["Approved cases"]
```

- The **assistant** panel on every story is the same engine in a "desk" session: it can read the workspace and edit only that story's files (and the project's App knowledge). It cannot run tests or touch the browser, and it can never mark a case approved.
- **Prototypes** are optional: without one, intake goes straight to test design. They are kept per project in a library (usually one per sprint) and linked to each story with a note on which screens it covers. They open on their own local address (port 4781), so their scripts run normally but cannot reach the app. The review only reads them: requirements stay the source of truth, and differences become open questions.
- During web and BrowserStack runs, the prototype review and its screenshots are the visual reference: each screen is compared with the prototype, and differences the requirements don't settle are recorded as "Design difference" in the case result.
- Steps refer to known pages by name (e.g. "Go to Shift Dash") when App knowledge already has the path.

## Running web tests

When the tester clicks **Start run**, the app creates the run folder, pre-fills `results.json` with every selected case as "Not Executed", locks the story, and starts one Claude Code session for the whole run.

```mermaid
sequenceDiagram
  autonumber
  actor T as Tester
  participant UI as QA Workbench
  participant CC as Claude Code (run)
  participant G as Approval gate
  participant B as Chrome (Playwright)
  T->>UI: Start run (cases, environment, approval mode)
  UI->>CC: run instructions + secret NAMES + environment URLs
  loop every case
    CC->>UI: progress: started
    CC->>G: next browser action
    alt safe action (navigate in env, read, type, normal click)
      G-->>CC: allowed
      CC->>B: perform it
    else changes data / leaves the environment
      G->>UI: Allow / Deny card
      T->>UI: Allow (or Deny with a reason)
      UI-->>G: decision
      G-->>CC: allowed or denied
    end
    CC->>B: screenshots, video for story scenarios
    CC->>UI: progress: finished (Passed / Failed / Blocked)
  end
  CC->>UI: summary
  UI->>UI: build report, unlock story, stage = Done
```

- **Credentials** are never seen by Claude: it types the secret's *name* (e.g. `SHIFTMED_OPS_PASS`) and the browser tools replace it with the value from your `.env` as they type.
- **Pause** holds the next browser action; **Stop** ends the run, keeps what was done (unfinished cases stay "Not Executed") and still builds the report.
- **Needs you** cards appear when the run is genuinely stuck (session expired, missing test data, an ambiguous step). The browser tab title and a toast tell you when the app needs you while you are elsewhere.
- **Evidence** (screenshots, videos, traces) is pinned to the run folder by the gate, whatever file name Claude asks for.

## The approval gate

Every browser action goes through this decision before it happens. Approval mode is chosen per run: **Irreversible only** (default), **Every click**, or **Don't ask**. The hard rules apply in every mode.

```mermaid
flowchart TD
  A["Browser action requested"] --> B{"A browser tool?"}
  B -- no --> DENY1["Denied<br/>(no shell, web or other tools)"]
  B -- yes --> C{"Breaks a<br/>hard rule?"}
  C -- yes --> DENY2["Denied, with the reason"]
  C -- no --> D{"Leaves the<br/>environment?"}
  D -- yes --> ASK["Allow / Deny card"]
  D -- no --> E{"Mode"}
  E -- "Don't ask" --> OK["Allowed"]
  E -- "Every click" --> F{"Click, tap or<br/>submit?"}
  F -- yes --> ASK
  F -- no --> OK
  E -- "Irreversible only" --> H{"Changes<br/>data?"}
  H -- yes --> ASK
  H -- no --> OK
  ASK -- "Allow (or all like this)" --> OK
  ASK -- "Deny + reason" --> DENY3["Denied: Claude continues<br/>or marks the case Blocked"]
```

- **Hard rules** (refused in every mode): recording callouts, highlights and annotations; typed data containing "AI", "Claude", "bot", "automation" and similar; typing a credential value on a device; uploading `.env`; batches of mobile actions.
- **Leaves the environment**: any address outside the project's environment URLs (plus BrowserStack for mobile).
- **Changes data**: clicks or taps on things like Save, Submit, Confirm, Delete, Send, Assign, Approve, Create; running a script in the page; accepting a browser confirmation dialog.

The gate also rewrites some requests before they happen: screenshot and video files are forced into the run folder, the video cursor is removed, and mobile GIF exports are forced to plain recordings (no watermark, labels, click marks or progress bar).

## Running mobile tests

Mobile tests use BrowserStack App Live in the tester's own Chrome (where they are signed in to BrowserStack), driven through the Claude in Chrome extension. The extension only sees tabs inside the tab group it creates, and that group lives only as long as the session, so the app keeps one session for the whole run.

```mermaid
sequenceDiagram
  autonumber
  actor T as Tester
  participant UI as QA Workbench
  participant CC as Claude Code (run)
  participant CH as Your Chrome (extension)
  participant BS as App Live device
  T->>UI: Start run · Run on Mobile · device and build
  UI->>CC: mobile run instructions
  CC->>CH: create a tab group (new window, empty tab)
  CC->>UI: Needs you: start App Live in that tab and log in
  T->>CH: start App Live, open the app, log in
  T->>UI: Device ready
  loop every step
    CC->>CH: fresh screenshot of the device
    CC->>CH: tap / type / swipe (with a short description)
    Note over UI,CH: taps that save or change data wait for Allow
    CH->>BS: input
  end
  CC->>UI: save evidence (zoomed screenshots, GIF recordings)
  UI->>UI: copy into the run folder, build report
```

- Claude **never starts or ends an App Live session** and **never types credentials** on the device; the tester logs in, and is asked again if the app logs out.
- Each tap carries a short description ("Taps Save on the shift form"); the gate uses it to decide whether the tap needs approval. Batches of actions are refused so every tap is checked on its own.
- Screenshots the extension saves and GIFs it downloads are copied into the run folder by the app, so the report and bug drafts work exactly as for web.

## App knowledge: the project memory

```mermaid
flowchart LR
  subgraph Sources["How it learns"]
    N["Workflow notes on<br/>a new story"]
    C["What you tell the<br/>assistant"]
    E["Explore the app<br/>(read-only session)"]
    R["Paths found<br/>during runs"]
    M["Added or edited by<br/>hand (App knowledge tab)"]
  end
  N & C & M -->|Confirmed| K[("projects/&lt;project&gt;/knowledge.md")]
  E & R -->|Unverified| K
  K --> D["Test design writes<br/>'Go to Shift Dash'"]
  K --> X["Runs follow the<br/>recorded path"]
  K --> V["VS Code reads<br/>the same file"]
```

Entries are pages, workflows, test data or notes, each with "how to get there" steps and notes. What the tester said is **Confirmed**; what the app found by itself is **Unverified** until the tester clicks **Confirm**. **Explore the app** opens Chrome and only looks (it never creates or changes anything), takes a screenshot of each page it records, and shows the same live view as a test run.

## Results, reports and bugs

```mermaid
flowchart LR
  RJ["results.json<br/>status · actual · evidence"] --> REP["report.html + report.pdf<br/>(branded per project)"]
  EV["screenshots/ videos/ traces/"] --> REP
  RJ -->|failed tests| BD["Draft bugs"]
  EV --> BD
  BD --> BM["bugs.md<br/>(Jira-ready)"]
  BM -->|Copy for Jira| JIRA["Tester logs it in Jira"]
  JIRA -->|"Logged as SM-4410"| BM
  BM --> REP
  REP --> DL["Download: one-file HTML ·<br/>PDF · full .zip"]
```

- **Results** can be corrected by the tester at any time (status and "actual"); edits are marked with who and when, and the report can be rebuilt.
- **Reports** carry the project's logo, title, accent colour and "Prepared by" line (Project > Settings > Report branding), a status summary, every test with its evidence, the bugs found and full Jira-ready bug details.
- **Downloads** for sharing: a single HTML file with every screenshot and recording embedded, the PDF, or a .zip with the report and all evidence files.
- **Bugs** are drafted from failed tests with steps, expected, actual, environment and the evidence attached. The tester edits them, can ask the assistant to **Polish** one, copies them into Jira, and records the Jira key. The app never changes a bug's status or key on its own.

## Working from VS Code

The workspace's `CLAUDE.md` gives Claude Code in VS Code the same rules and workflow as the app, so either can pick up where the other stopped.

```mermaid
flowchart LR
  APP["QA Workbench"] <--> FILES[("Same files:<br/>story.md · test-design.json ·<br/>runs/ · bugs.md · knowledge.md ·<br/>status.json (stage + lock)")]
  VSC["VS Code<br/>(CLAUDE.md rules)"] <--> FILES
  FILES --> LIVE["The app watches the files<br/>and updates live"]
```

- A run holds a **lock** in `status.json` (who, from where, since when); the other side sees it and does not start a second run.
- The assistant's conversations are saved in the story, and a VS Code session can resume one of them.
- Prompts for every step are in [Working in VS Code](vscode-guide.md).

## Where everything lives

| Path | What it holds |
|------|---------------|
| `CLAUDE.md` | The rules and workflow Claude follows (app and VS Code) |
| `user.json` | Your name and browser for reports (this PC only) |
| `.env` | All credentials, `<PROJECT>_<PORTAL>_USER/PASS` (this PC only, never shared) |
| `.mcp.json` | Browser tool settings for VS Code and the app |
| `projects/<id>/project.json` | Name, portals and login style, roles, platforms, report branding |
| `projects/<id>/environments.json` | Sprints: one entry per sprint environment (display name, optional dates, portal URLs); which one is current. Stories point at one via `status.json` → `sprint` |
| `projects/<id>/project.md` | The project brief: what the app is, login notes, known issues |
| `projects/<id>/knowledge.md` | App knowledge (the project memory) |
| `projects/<id>/explore/` | Exploration sessions and their screenshots |
| `projects/<id>/smoke/runs/` | Smoke checks (log in to every portal) |
| `projects/<id>/stories/<KEY>/` | `inputs/`, `story.md`, `test-design.json`, `runs/`, `bugs.md`, `status.json`, `chat.json` |
| `templates/` | Starting files for a new story; the results format |
| `tools/` | Report builder, smoke check, login inspector, setup and share scripts |
| `qa-workbench/` | The app (server + interface) |
| `docs/` | These guides |

## Safeguards

| Rule | How it is enforced |
|------|--------------------|
| Only approved cases run | The server refuses to start a run with an unapproved case; assistants cannot set approval |
| Ask before irreversible actions | The approval gate (above), per action, with the tester's Allow / Deny |
| Test environments only | Navigation outside the environment URLs (and BrowserStack, for mobile) needs an explicit Allow |
| Credentials never exposed | Stored only in `.env`; Claude types secret names; reading `.env` is blocked; typing a credential value on a device is refused; the share package checks no value leaks |
| Human-looking work | Typed data with "AI", "Claude", "bot", "automation" and similar is refused; results and stories are scanned and flagged |
| Normal-looking recordings | Recording callouts, highlights, annotations and the video cursor are blocked; GIF overlays forced off |
| Nothing leaves the PC | No hosting, no uploads; the server only answers requests from this PC and refuses writes from other websites |
| One run per story | A lock in `status.json`; take-over needs an explicit confirmation |
| Tester decides bugs | Status and Jira key are only changed by the tester |

## Under the hood

| Part | Technology |
|------|------------|
| Engine | Claude Code CLI (`claude -p` with streaming input/output, one long-lived process per session), signed in as the tester |
| Browser (web) | Playwright MCP, headed Chrome, isolated profile, secrets file substitution |
| Browser (mobile) | Claude in Chrome extension (`--chrome`), the tester's Chrome and BrowserStack login |
| Approval gate | A small MCP server started with each run (`--permission-prompt-tool`), asking the app over localhost with a per-run token |
| Server | Node.js + Express on 127.0.0.1:4780; live updates over Server-Sent Events; file watching |
| Interface | React, Vite, Motion; Mermaid for these diagrams |
| Reports | HTML generated from `results.json`, printed to PDF with Chrome |

## Current limits

- Windows is the supported platform (setup scripts, packaging and Explorer integration).
- One run at a time per story, and the browser window must be left alone while a run is going.
- Mobile runs depend on BrowserStack App Live sessions, which time out when idle; the tester starts them and logs in.
- The app never touches Jira or Xray by design; copying bugs and statuses into Jira is manual.
- Every assistant reply and run uses the tester's Claude plan; long runs count toward its usage limits.
- Each tester works on their own copy; teams share setups with the package (`npm run share`), not a live shared folder.

## Glossary

| Term | Meaning |
|------|---------|
| Portal | One web application of a project (e.g. OPS, Facility Portal), with its own URL and login |
| Sprint | A named piece of work with its own environment (portal URLs) and its own stories; one is "current" |
| Xray CSV | `Link,TID,Summary,Description,Test Type` file for Xray's test case importer; fields are quoted where needed, so text never spills into the next column |
| Story scenario | A scenario from the Jira story itself; executed with a screen recording |
| Approval mode | How much the run asks: Irreversible only, Every click, Don't ask |
| Needs you | A card where the run asks the tester something or waits for an Allow |
| Smoke check | Logs in to every portal of the current environment to prove URLs and logins work |
| App knowledge | The project memory of pages, workflows and test data |
| Desk session | The assistant: reads and edits story files, never touches the browser |
