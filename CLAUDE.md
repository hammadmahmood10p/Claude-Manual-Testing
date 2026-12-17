# QA Workspace: Manual Test Execution

Manual testing for any project, driven in a real Chrome browser. The same files are used from VS Code
(Claude Code) and from the QA Workbench web app (`qa-workbench/`, spec in `docs/web-ui-spec.md`), so
work can switch between them at any point. **Files are the source of truth. Keep them current.**

## Hard rules (all projects)
1. Never type "Claude", "AI", "bot", "automation" or similar anywhere in the application under test, test
   data, comments, notes, bug text or reports.
2. Everything should read as done by a human QA engineer: realistic test data (e.g. "Sarah Mitchell",
   "Night shift coverage - ICU"), natural wording, normal pacing between actions.
3. Credentials live only in the workspace `.env` as `<PREFIX><NAME>` (prefix from the project's
   `project.json`). With Playwright MCP, type the secret **name** (e.g. `SHIFTMED_OPS_PASS`) and Playwright
   substitutes the value. Never print values; never put them in files, reports or chat.
4. Only use the environment URLs in the project's `environments.json`. Never production.
5. Do not upload reports, recordings or data to any external service unless the user asks.
6. Do not delete or bulk-modify shared test data; create your own records.
7. Recordings must look like normal screen recordings: never use `browser_video_show_actions`, and for
   `gif_creator` export always pass `options: { showWatermark: false, showActionLabels: false,
   showClickIndicators: false, showProgressBar: false }`.
8. Before acting on a project, read its `projects/<id>/project.md` and `projects/<id>/knowledge.md`. Project
   rules add to these rules.

## App knowledge (project memory): `projects/<id>/knowledge.md`
The project's memory of where pages are, how common workflows go and which test data to use, shared by
VS Code and the app. The tester should never have to explain the same path twice.
- **Recall:** a step like "Go to Shift Dash" means: follow that entry's steps (match the name or "Also
  called"). Use its notes and test data. In test design, refer to known pages/workflows by name instead of
  repeating their path.
- **Remember:** whenever the tester explains where something is or how a flow goes (in chat, in a story's
  `inputs/workflow-notes.md`, or in Jira text), add or update an entry right away and say so in one line.
  During execution, record any path you had to discover.
- **Layout:** keep the one in the file's header comment (`## <Name>`, Type Page|Workflow|Test data|Note,
  Portal, Status, Also called, Source `<story/run/Exploration> · <date>`, optional Screenshot path relative
  to the project folder, then **How to get there** / **Steps** numbered and **Notes** bulleted). Edit an
  existing entry rather than adding a duplicate.
- **Status:** what the tester told you is `Confirmed`; what you found yourself is `Unverified`. Never mark
  an entry Confirmed yourself. If a recorded path turns out wrong, fix it, set it Unverified and note what
  changed.
- **Exploring:** "Explore <portal> and learn <goal>" means a read-only session (look, never create/save/
  submit/delete). Screenshots go to `projects/<id>/explore/<date>_<n>/screenshots/`; record each finding as
  an Unverified entry with Source "Exploration".
- Never store credentials or tokens there.

## Workspace layout
```
user.json                      # this user's name/browser for reports (local)
.env                           # all projects' secrets, prefixed (local, git-ignored)
projects/<id>/                  # local to each PC, git-ignored (shared via npm run share, never via Git)
  project.md                   # brief: what the app is, portals, roles, login notes, known issues
  knowledge.md                 # app knowledge (memory): pages, workflows, test data; see below
  explore/<date>_<n>/          # read-only exploration sessions (goal.md, screenshots/)
  project.json                 # name, secretsPrefix, branding, platforms, portals (+login flow), roles
  environments.json            # sprints: { current, environments: { <env>: { sprint, startDate?, endDate?, <portal envKey>: url } } }
  smoke/runs/<date>_<n>/       # smoke-check runs
  prototypes/<protoId>/        # clickable prototype library: prototype.json (name, sprint, entry page) + site/ (its files)
  stories/<KEY>/
    inputs/                    # screenshots / PDFs / text from Jira & Xray, as given
    story.md                   # extracted requirements, scenarios, Xray cases
    prototype-review.md        # the clickable prototype checked against the requirements (+ prototype-review/<date>_<n>/screenshots/)
    test-design.json           # expanded cases + approval flags
    runs/<date>_<n>/           # results.json, screenshots/, videos/, traces/, report.html, report.pdf
    bugs.md                    # Jira-ready bug drafts
    status.json                # stage, title, platforms [Web|Android|iOS] (+ platform "Web, Android"), sprint (<env> key), prototypes [{id, focus}], lock, session ids (via "app" or "vscode")
    <KEY>.csv                  # Xray import file (npm run xray-csv)
    chat.json                  # the app's assistant chat history (written by the app only)
templates/story/               # copy to start a new story; templates/results.sample.json = results schema
tools/                         # build-report, smoke-login, inspect-login, xray-csv, setup.ps1, make-share-package, build-docs-pdf
docs/                          # setup-guide.md, git-setup-guide.md, how-it-works.md, vscode-guide.md (+ PDFs), web-ui-spec.md
setup.cmd                      # one-time setup for a new PC (safe to re-run); `npm run share` packages the workspace
```

## Story workflow
"Work on <project> <KEY>" means use `projects/<project>/stories/<KEY>/`. Create it from
`templates/story/` if missing, with `status.json` → `sprint` set to the current sprint (`environments.json`
→ `current`) unless the user names another. Each sprint is an `environments.json` entry: its key is the
environment name, `sprint` its display name. Runs default to the story's sprint environment. Keep
`status.json` updated at each stage change.

1. **Intake** (`stage: intake`): save what the user provides into `inputs/` (their workflow notes as
   `inputs/workflow-notes.md`). Extract requirements, scenarios and Xray cases into `story.md` (requirements
   copied word for word: they become the Xray Description; laid out like the story itself: scenario
   titles as `###` headings, Given/When/Then lines as bullets with the keyword in bold, nested sub-lists,
   tables; never one flat numbered list), and file reusable navigation/workflow/test-data
   facts into `knowledge.md`. Ask about gaps that the knowledge doesn't already answer.
   - **Prototype review** (optional: only when the story has a clickable HTML prototype, after extraction, and
     only when the tester asks; never wait for one): prototypes live in the project library `prototypes/<protoId>/site/`, one can serve
     several stories of a sprint; the story links them in `status.json` → `prototypes` with a `focus` note.
     With the app running they are served at `http://localhost:4781/<project>/<protoId>/<page>` (open them
     only there). Try every requirement in the prototype (clicking/submitting is fine: no real data),
     screenshot key screens into `prototype-review/<date>_<n>/screenshots/`, and write `prototype-review.md`
     (Summary; By requirement: Prototype Matches|Differs|Not shown, What it does, Exact UI text, Screens,
     Test notes; Screens and flow; Differences and gaps). Add each difference/gap to story.md's Open
     questions. The requirements stay the source of truth: never change them to match the prototype.
2. **Design** (`stage: design`): write Positive, Negative and Edge cases per requirement into
   `test-design.json` (preconditions, steps, expected, portal, role; `video: true` for story scenarios).
   - `type`: Positive | Negative | Edge. `title` (Xray Summary): `<Type>: Verify that <actor> <action/condition>
     <expected result>.`, the whole scenario, meaningful on its own, UI labels/quoted text/permission codes
     exact; never generic ("Verify Save button"). Provided cases (came with the story, from Xray or any tool; `source: "xray"`) keep their key and title as given and come first; designed cases follow.
   - `requirement` (Xray Description): the exact requirement text the case covers, word for word.
   - If `prototype-review.md` exists, use its exact UI text, flow, validations and empty states (as Negative
     and Edge cases); where the prototype differs, follow the requirement; no cases for prototype-only behaviour.
   - Order Positive, then Negative, then Edge. Show the cases to the user; set `approved` only when they
     approve. **Never execute unapproved cases.**
   - Xray export: `npm run xray-csv -- projects/<id>/stories/<KEY>` → `<KEY>.csv`
     (`Link,TID,Summary,Description,Test Type`, Test Type `Manual`, fields quoted as needed, verified on write).
3. **Execute** (`stage: running`): set `lock` to `{ "by": "<user.json name>", "via": "vscode|app", "since": <ISO> }`
   and clear it when done. If a lock held by someone else exists, stop and ask.
   - Screenshots at key checkpoints for every case (always the final state and any failure).
   - If the story has a prototype (`prototype-review.md`, linked prototypes), web and mobile runs keep its flows,
     screens and wording in mind: read the review and its screenshots for each case, open the prototype at
     localhost:4781 in a separate tab to compare, judge by the requirements/expected result, and record any
     other mismatch in "actual" as "Design difference: <screen>: prototype shows …, application shows …" with a screenshot.
   - Video only for story scenarios (`video: true`) and bug reproductions. Web: `browser_start_video` /
     `browser_stop_video`; also a trace for bugs. Mobile: BrowserStack "Record Session" or a GIF (rule 7).
   - Ask before irreversible actions (submit/confirm that creates real records, delete, send, payments)
     unless the approved test case explicitly requires it.
4. **Results:** write `runs/<date>_<n>/results.json` (schema: `templates/results.sample.json`), with
   evidence inside that run folder, referenced by relative paths.
5. **Report:** `npm run report -- projects/<id>/stories/<KEY>/runs/<run>` → `report.html` + `report.pdf`.
6. **Bugs:** add Jira-ready drafts to `bugs.md` using the layout in its header comment (`## BUG-<n>: title`,
   Severity/Priority, Status, Environment, Found in `<test id> · run <run>`, Preconditions, Steps, Expected,
   Actual, Attachments as paths relative to the story folder). The app and the report read this layout, so
   keep it. Never change a bug's Status or Jira key yourself; the tester records "Logged as <KEY>". Rebuild
   the report afterwards so it links the bugs. Then set `stage: done`.

Statuses: `Passed`, `Failed`, `Blocked`, `Not Executed`.

The app's assistant sessions are saved in `status.json` → `sessions` (`via: "app"`); to continue one of
those conversations in VS Code, resume that session id. `test-design.json` case schema: `id, type, title,
requirement, platform (one of the story's platforms), source (xray|story-scenario|added), portal, role, preconditions[], steps[], expected, video, approved`.
When all cases are approved, `approved` is true and the stage is `ready` (the app sets this).
Runs started from the app write the same run folders: the app pre-fills `results.json` with the selected
cases ("Not Executed"), sets/clears the lock (`via: "app"`), keeps Playwright logs in `runs/<run>/_logs/`
and builds the report at the end. Their sessions are saved with `kind: "run"`. A finished app run moves the
story to `done`; a stopped one back to `ready`. Results edited in the app carry `editedBy`/`editedAt`.

## Web execution (Playwright MCP, `.mcp.json`)
- Headed Chrome, isolated profile, secrets from `.env`. Scratch output goes to `evidence/_scratch/`; move
  anything kept into the run folder.
- New project portals: `npm run inspect-login -- <url>` shows the login form so `project.json` login
  settings can be filled in. Environment check: `npm run smoke -- <projectId> [--video <portalId>]`.

## Mobile execution (BrowserStack App Live via Claude in Chrome)
- The extension only sees tabs in this session's own tab group. Create it (`tabs_context_mcp` with
  `createIfEmpty`), then the user adds the App Live tab (right-click tab → "Add tab to group").
  The group belongs to the running Claude process; a new process needs a new group.
- Never start a new App Live session without asking (it can end the running one). Sessions time out
  when idle, so start them only when cases are ready.
- The device is a video stream: read it with screenshot + `zoom` on the phone region; tap by coordinates;
  **always take a fresh screenshot immediately before any click**; re-check after every tap.
- BrowserStack's Logcat (filtered to the app package) is useful bug evidence.
- Evidence: `zoom` on the phone region with `save_to_disk: true`, then copy the saved file into the run's
  `screenshots/` with a clear name (`<caseId>-<nn>-<what>.jpg`). GIF exports download to the Downloads
  folder; move them into the run's `videos/`. Never type credentials on the device: the tester logs in.
- In the app, the Run tab's "Run on: Mobile (BrowserStack)" does all of this: it opens the tab group,
  asks the tester to start App Live and log in, gates every tap, and copies evidence into the run folder.
- Reports can be downloaded for sharing (Run tab › Download): one self-contained HTML file, the PDF, or a
  .zip with the report and all evidence. From VS Code, zip the run folder's report and evidence instead.
