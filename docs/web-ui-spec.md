# QA Workbench: Local Web UI (Spec v0.3)

Status: **Ready for approval. Nothing built yet.**
Changes from v0.2: everything stays local per user for now (no sharing); the app lives in a new
`qa-workbench/` folder inside this workspace; all QA users have their own Claude seat.
Owner: Hammad Mahmood · Last updated: 2026-12-09
Changes from v0.1: generic multi-project app, multiple users, works interchangeably with VS Code,
inputs as screenshots/PDF/text, no Jira/Xray integration.

## 1. Goal
A generic, local web app for manual testing of **any** application. Each user loads a project's
requirements (screenshots, PDFs or text from Jira/Xray). Claude designs the test cases and the user
approves them. Claude executes them in a real browser (web or BrowserStack mobile), captures evidence,
drafts bugs and produces HTML/PDF reports.
Shiftmed is the first project, not a special case.

**Same work, two front doors:** everything the app does is stored as plain files in the workspace, so a user
can switch between the app and Claude Code in VS Code at any point and carry on.

**Definition of done:** for one real story each, a web-portal story and a mobile story go from uploaded
requirements to a finished report and bug drafts. Each can be started in the app and finished in VS Code,
and the other way round. A second user on another PC can do the same for their own project.

## 2. Decisions so far
| # | Decision | Consequence |
|---|---------|-------------|
| D1 | Inputs are screenshots, PDFs or pasted text of Jira stories and Xray cases | Upload/paste area. Claude reads images and PDFs directly. No Jira credentials needed. |
| D2 | The app never reads from or writes to Jira/Xray | Bugs and statuses are copy-ready text. The user enters them in Jira. |
| D3 | Multiple users | Each user runs the app **on their own PC with their own Claude login** (see §3). Sharing happens through a shared workspace folder or git repo, not a central server. |
| D4 | Approvals only for irreversible actions | Navigate, type, read and screenshot need no approval. Submit, delete, send, payment and anything final pauses for Approve/Deny. |
| D5 | Generic, multi-project | Everything Shiftmed-specific moves into a project profile. Report branding is per project. |
| D6 | Live view = step log + latest screenshot | The real browser is visible on the user's screen anyway. Revisit after first use. |
| D7 | Policy will not be checked with the Claude admin | Design stays as close as possible to the documented "ordinary use": each person runs the unmodified Claude Code program, signed in with their own seat, on their own machine. No shared or pooled login, ever. |
| D8 | VS Code and the app are interchangeable | Files are the single source of truth. No app-only database holds anything that matters. |
| D9 | No sharing for now: every user's projects, runs and evidence stay on their own PC | No git or sync features in v1. The folder layout stays share-ready, so a repo/synced folder can be added later without restructuring. Story locking still guards the app vs VS Code running the same story. |
| D10 | App code lives in `D:\10Projects\Claude-Manual-Testing\qa-workbench\` | The workspace root stays `Claude-Manual-Testing` (CLAUDE.md, `.mcp.json`, `projects/`), so VS Code and the app share it. |
| D11 | Every QA user has their own Claude seat with Claude Code | The per-user install model (§3) works for the whole team. |

## 3. Multi-user model (why no central server)
Anthropic's terms do not allow an app to route other people's work through one person's Claude login. A
central server would need either an API key (ruled out) or that kind of routing (not allowed).
So multi-user means:
- **Install per user:** each QA installs the app and the Claude Code CLI and signs in with **their own** seat.
- **Each person on their own machine:** the app binds to `127.0.0.1`, so each user only reaches their own instance.
- **Local only (v1):** each user's projects, runs and evidence stay on their own PC (D9). Sharing through a git repo or synced folder is a possible later addition; the layout is designed for it.
- **Per-user identity:** "Tested by" on reports is the user's own name, from their local profile.
- **Credentials are never shared through the workspace:** each user has one local, git-ignored `.env` at the workspace root holding all projects' secrets with project prefixes (e.g. `SHIFTMED_OPS_PASS`); Playwright accepts only one secrets file.
- **Locking:** a story being executed is marked "in progress by <user>", so two people (or the app and VS Code) don't run the same story at once.

## 4. Feasibility (from the official docs, 2026-12-09)
| Need | Status | Notes |
|------|--------|-------|
| Run Claude Code from the app under the user's own login | ✅ Documented | `claude -p` with OAuth login. No `ANTHROPIC_API_KEY` set, no `--bare`, no `setup-token`. |
| Ongoing conversation per story | ✅ Documented | `session_id` + `--resume`. |
| CLAUDE.md, memory and `.mcp.json` load in headless mode | ✅ Documented | |
| Same session continued in VS Code | ✅ Spike | Script sessions are saved in the same project session folder VS Code uses. (Visual check in the VS Code list still pending.) |
| Approve/Deny forwarded to the UI | ✅ Spike | `--permission-prompt-tool` → app's MCP tool returns `{"behavior":"allow","updatedInput":…}` or `{"behavior":"deny","message":…}` inside a text content block. Both paths verified; Claude receives the deny reason. |
| Claude in Chrome in headless mode | ✅ Spike, with a condition | Works with `--chrome`. **The tab group belongs to the running process**, so a resumed one-shot `-p` turn loses it. Runs must use **one long-lived process** (`--input-format stream-json --output-format stream-json --verbose`), which keeps the group across turns (verified, including reading a BrowserStack device). |
| Reading screenshots/PDF inputs | ✅ Spike | Read correctly from files. |
| Playwright MCP + secrets | ✅ Spike | OPS login from headless mode. Claude types the secret *name* and Playwright substitutes the value; no passwords in output or logs. |
| Usage | ⚠️ | Each user's runs count against **their own** seat's 5-hour and weekly limits. |

**Per-user prerequisites:** Node.js, Chrome, the standalone Claude Code CLI
(`irm https://claude.ai/install.ps1 | iex`) with `/login` done, and the Claude in Chrome extension if
using the mobile path M1.

## 5. Workspace layout (shared by app and VS Code)
```
D:\10Projects\Claude-Manual-Testing\   # workspace root (each user has their own copy)
├── CLAUDE.md                     # generic rules + workflow (no project specifics)
├── .mcp.json                     # Playwright etc.
├── qa-workbench/                 # the web app (server + UI)
├── tools/                        # report builder, smoke-test runner (generic)
└── projects/
    └── shiftmed/
        ├── project.md            # project brief: what the app is, portals, roles, rules, login notes
        ├── project.json          # name, branding (logo, colors), platforms, portals list, roles list
        ├── environments.json     # sprint/env -> URLs per portal
        └── stories/
            └── SM-1234/
                ├── inputs/           # uploaded screenshots, PDFs, pasted text
                ├── story.md          # extracted requirements, scenarios, Xray cases
                ├── test-design.json  # expanded cases + approval state
                ├── runs/<date>_<n>/  # results.json, screenshots/, videos/, traces/, report.html/.pdf
                ├── bugs.md           # Jira-ready drafts
                └── status.json       # stage, lock (who is running), session ids
```
- **VS Code workflow:** "Work on Shiftmed SM-1234" in Claude Code means I read and update these same files.
- **App workflow:** the app reads the same files and watches for changes, so edits made in VS Code show up live.
- The current folder's content (Shiftmed rules, smoke test, reports) migrates into this layout.

## 6. Screens
### 6.1 Projects (home)
- Project cards (name, logo, active environment, stories in progress). "New project" opens a wizard: name,
  platforms (web/Android/iOS), portals with URLs, roles/user types, credentials, branding, project rules.

### 6.2 Project dashboard
- Stories with stage (Intake · Design · Ready · Running · Done), pass rate, defects and the user working on each.
- Environments (switch current env and edit URLs). A "Smoke test" button logs in to each portal.
- Project settings: brief, rules, credentials status (set / not set, values never shown), branding.

### 6.3 Story workspace
A chat with Claude is docked on the right throughout. Tabs:
1. **Intake:** drag-and-drop screenshots/PDFs or paste text. Claude extracts requirements, scenarios
   (auto-flagged for video) and the Xray cases into a review form, which the user corrects and confirms.
2. **Test design:** an editable grid (ID, title, portal, role, preconditions, steps, expected, video y/n).
   Approve per row or approve all. Execution unlocks only after approval.
3. **Execution:** pick tests, choose the environment and platform, then Run. Live step log, latest screenshot,
   progress list, **Approve/Deny cards** (irreversible actions only), **Needs-you cards** (session timeout,
   ambiguity, unexpected behaviour), Pause/Resume/Stop, re-run failed tests.
4. **Results:** status, actual result and evidence per test. User edits and overrides always win.
5. **Bugs:** copy-ready Jira bug drafts plus downloadable evidence.
6. **Report:** preview HTML, download PDF, open the evidence folder.

### 6.4 User profile (local)
- Display name for reports, default browser settings, engine status (CLI installed/logged in, Playwright,
  Chrome extension).

## 7. Architecture
```
Browser UI (localhost) <-> Local Node server (127.0.0.1) <-> Claude Code CLI (user's own login, resumed per story)
                              |                                 |-- Playwright MCP -> Chrome (web, video/trace)
                              |                                 |-- Mobile path (see 8)
                              |                                 `-- Approval MCP tool -> Approve/Deny cards in UI
                              `-- Workspace files (watched; same files VS Code uses)
```
- Claude is asked for **structured output** (JSON) for extraction, test design and results, so the UI shows grids, not just chat.
- **Guardrails apply in both front doors:** the generic `CLAUDE.md` rules (no AI wording, human-like data, credentials never printed, test environments only) are enforced in the app and in VS Code. A banned-words check runs on all saved text.
- **One run at a time per user:** prevents fights over the browser and usage limits.
- **Engine process model (from the spike):** one long-lived Claude Code process per story session, with
  streaming JSON in and out, so chat messages and run steps flow through the same process. Its
  `session_id` is saved in `status.json`, so VS Code (or a later app session) can resume the conversation.
  If the process restarts, a mobile run must recreate the Chrome tab group.
- **Mobile tab hand-off:** at the start of a mobile run the app shows a "Needs you" card: "Add your App Live
  tab to the new Chrome group (right-click tab → Add tab to group), then click Continue."

## 8. Mobile path: decided by the spike
| Option | How | Pros | Cons |
|--------|-----|------|------|
| M1 | Claude in Chrome (proven interactively today) | Real Chrome + existing BrowserStack login | Headless use undocumented; manual tab-group step |
| M2 | Playwright MCP with a persistent Chrome profile opening App Live | Works headless; video/trace like web | Separate Chrome profile; coordinate-driven taps |
| M3 | BrowserStack MCP / App Automate (Appium) | Reliable element-based taps, BrowserStack video/logs | Needs BrowserStack access key + App Automate plan |

**Spike result (2026-12-09): M1 works** when the app keeps one long-lived Claude process per session.
M1 is the v1 mobile path; M2/M3 remain fallbacks if tapping accuracy proves poor.

## 9. Build plan
| Phase | Scope | Exit criteria |
|-------|-------|---------------|
| **0. Spike** | Throwaway checks: `claude -p` under login, resume, continue the same session in VS Code, Playwright MCP, approval forwarding, Claude in Chrome headless, PDF/screenshot input | Every ⚠️/❌ in §4 resolved or replaced. **Stop if the engine can't run unattended.** |
| 1. Restructure | Move the current workspace into the §5 layout; generic CLAUDE.md + Shiftmed `project.md` | VS Code workflow works on the new layout. **✅ Done 2026-12-09** (smoke 3/3, report, fresh-session layout check) |
| 2. Skeleton | Server, projects, project dashboard, settings, profile, file watching | Create a project and a story. **✅ Done 2026-12-09** (wizard, stories, environments, credentials, smoke runs with live log, live file sync verified) |
| 3. Intake + design | Uploads, extraction, design grid, approval | Approved cases for a real story. **✅ Built 2026-12-09** (drag/drop + Ctrl+V inputs, extraction, open questions, editable cases with autosave, revise-one-case, approvals → Ready, assistant chat; desk sessions write only inside the story folder, verified). Awaiting first real story. |
| 4. Web execution | Run panel, approvals, needs-you, results, evidence, locking | Real web story executed end to end. **✅ Built 2026-12-10** (Run tab: case picker, environment, approval mode; live step log, progress, latest screenshot; Approve/Deny and Needs-you cards; Pause/Resume/Stop; lock + take-over; results editing, rebuild report, re-run not passed. Every browser action passes the app's gate: environment URLs only, wording rule on typed data, no recording callouts/cursor, evidence paths pinned to the run folder. Verified with 4 real runs on OPS.) Awaiting first real story. |
| 5. Bugs + reports | Bug drafts, per-project branded HTML/PDF | Report quality ≥ today's. **✅ Built 2026-12-10** (Bugs tab: draft from failed tests with evidence attached, edit, severity/priority, Logged-as-Jira-key status, copy title/description for Jira, show files in Explorer, assistant "Polish"; bugs.md stays the source of truth via a shared parser in tools/lib/bugs.mjs. Reports: logo, title, prepared-by and accent per project with live preview; status bar, bugs linked to tests, Jira-ready bug details appendix.) |
| 5b. App knowledge | Per-project memory of pages, workflows and test data | "Go to Shift Dash" works without repeating the path. **✅ Built 2026-12-10** (`projects/<id>/knowledge.md`, shared parser tools/lib/knowledge.mjs; App knowledge tab: search, filter, add/edit/confirm/delete; read-only "Explore the app" sessions on the run engine with the same live view and gates; "Workflow notes" on New story, filed into knowledge by the assistant; assistant, test design and runs read it and record what they learn (Confirmed from the tester, Unverified when found). Same rules in CLAUDE.md for VS Code.) |
| 6. Mobile | Chosen mobile path | Real mobile story executed end to end. **✅ Built 2026-12-10, awaiting first real App Live run** (Run tab "Run on: Mobile (BrowserStack)" with device/build; one long-lived `claude -p --chrome` process per run behind the same gate: taps judged by their action summary, credentials never typed, GIF exports forced to plain recordings, navigation limited to BrowserStack + environment URLs, batches refused; "Start App Live and log in" Needs-you card; screenshots and GIFs copied into the run folder by `save_evidence`; live view from the extension's saved screenshots. 23 gate rules unit-tested; extension + gate verified together in a spike. Also: report downloads (one-file HTML with evidence embedded, PDF, full .zip).) |
| 7. Team rollout | Setup guide (prerequisites, install, first project), second-user trial | A second QA runs it on their PC. **✅ Built 2026-12-10, awaiting a real teammate** (setup.cmd + tools/setup.ps1 with checks, installs, profile, .env, shortcut; `npm run share` package that never contains .env/user.json/chat/evidence and refuses to ship any credential value; start.cmd opens the browser when ready; setup checks for name and .mcp.json; docs/setup-guide.md and docs/how-it-works.md with Mermaid flow diagrams, shown in the app under Guides, printable, and as PDFs via `npm run docs-pdf`. Simulated second user: fresh extract → setup.cmd → all 7 checks green, which caught and fixed an npm-in-PowerShell bug.) |

## 10. Open questions
None blocking. Revisit after first use: live view detail (D6), sharing (D9), and the mobile path (§8, decided by the spike).
