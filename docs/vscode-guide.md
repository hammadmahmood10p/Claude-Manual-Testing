# Manual Testing with Claude Code in VS Code: User Guide

How to run the full manual-testing workflow from VS Code: intake → test design → execution (web and
mobile) → results → report → bugs. It works for any project in this workspace; Shiftmed is used in the
examples.

> The same files are used by the QA Workbench app. You can start a story in VS Code and continue it in the
> app, or the other way round. Installing everything: [Setup guide](setup-guide.md). How the pieces fit:
> [How it works](how-it-works.md).

---

## 1. One-time setup

| # | Step | How |
|---|------|-----|
| 1 | VS Code + Claude Code extension | Install the "Claude Code" extension and sign in with your own Claude account (`/login` in the prompt box). |
| 2 | Node.js + Google Chrome | Node 20+ and Chrome installed. |
| 3 | Workspace dependencies | Open a terminal in the workspace and run `npm install`. |
| 4 | Your profile | Edit `user.json`: your name (shown as "Tested by" on reports) and browser. |
| 5 | Credentials | Copy `.env.example` to `.env` and fill in the values. Never put credentials anywhere else. |
| 6 | Browser for web testing | Open the workspace in VS Code. When asked, approve the **playwright** MCP server. If it shows "failed to connect", reload the window (Command Palette → *Developer: Reload Window*). |
| 7 | Browser for mobile testing | Install the **Claude in Chrome** extension (v1.0.36+) and sign in with the same Claude account. In the Claude Code prompt box type `/chrome` → turn on **Enabled by default**, then reload the window. |

Check it worked:
```
Run the shiftmed smoke test.
```
Chrome opens, logs in to each portal and writes a run to `projects/shiftmed/smoke/runs/`.

---

## 2. How a story works

Every story lives in `projects/<project>/stories/<KEY>/`:

| File / folder | What it holds | Stage |
|---------------|---------------|-------|
| `inputs/` | The screenshots / PDFs / text you provide from Jira and Xray | Intake |
| `story.md` | Requirements, scenarios and Xray cases, extracted from inputs | Intake |
| `test-design.json` | Expanded test cases (steps, expected result) and your approval | Design |
| `runs/<date>_<n>/` | `results.json`, screenshots, videos, traces, `report.html`, `report.pdf` | Execute / Report |
| `bugs.md` | Jira-ready bug drafts | Bugs |
| `status.json` | Current stage, who is running it, session ids | All |

Claude never executes test cases you haven't approved, and never touches Jira or Xray. You copy bugs
and statuses into Jira yourself.

---

## 3. Start of a sprint (new environment)

Each sprint has its own environment URLs and stories; credentials stay the same. Sprints are the
entries of `environments.json` (`sprint` = display name, optional `startDate`/`endDate`), and a story's
`status.json` → `sprint` says which one it belongs to.

```
New Shiftmed sprint "Shift Swap", environment "shift-swap-v2":
OPS: https://<ops-url>
Facility: https://<facility-url>
Agency: https://<agency-url>
Make it the current sprint and run the smoke test with video for Facility.
```

---

## 4. Story workflow, step by step (with prompts)

### Step 1: Intake
Attach the Jira story and Xray test cases (screenshots, PDF export, or pasted text) to the prompt box,
then:
```
Work on shiftmed SM-1234. Here are the Jira story and the Xray test cases.
Do the intake: save the inputs, extract requirements, scenarios and test cases into story.md,
and list anything unclear.
```
You get: `story.md` plus a short list of open questions. Answer them in the chat, e.g.
```
For question 2: a Flex worker should NOT see the bonus banner.
```

Clickable prototype (optional, skip it when there is none): add it in the app (Intake > **3 · Clickable prototype** > **Add prototype**); it is saved in `projects/<id>/prototypes/` and linked to the story. With the app running, review it from VS Code:
```
Review the clickable prototype for shiftmed SM-1234 against its requirements
(http://localhost:4781/shiftmed/<prototype id>/index.html) and write prototype-review.md.
```

### Step 2: Test design (Positive, Negative and Edge cases)
```
Design the test cases for shiftmed SM-1234: Positive, Negative and Edge cases per requirement,
titled "<Type>: Verify that ...", with the exact requirement text, preconditions, steps and
expected result. Mark the story scenarios for video. Show them to me before saving.
```
Then export them for Xray (columns `Link,TID,Summary,Description,Test Type`):
```
npm run xray-csv -- projects/shiftmed/stories/SM-1234
```
This writes `SM-1234.csv` in the story folder. Several story folders give one file; `--only provided` or `--only designed` exports one section; `--excel` makes a copy that opens cleanly in Excel.
Review the table, then either correct it:
```
TC-03: the precondition should be a Multirole HCP, not a Shiftmed HCP. TC-05 also needs a check
that the shift disappears from the Open list. Update and show me again.
```
…or approve it:
```
Approved: all cases. (or: Approve TC-01 to TC-04, hold TC-05.)
```

### Step 3a: Execute web cases
```
Execute the approved web cases for shiftmed SM-1234 on the current environment.
```
- Chrome opens (visible); you can watch.
- Screenshots for every case; **video** only for story scenarios and bug reproductions; a trace for bugs.
- Claude **asks before irreversible actions** (final submits that create real records, deletes, sends),
  unless the approved case requires it.
- Credentials are typed by secret *name* and filled in by Playwright, so they never appear in chat or reports.

### Step 3b: Execute mobile cases (BrowserStack)
1. Tell Claude to prepare:
   ```
   Prepare for mobile testing of shiftmed SM-1234 on BrowserStack.
   ```
   Claude creates its Chrome tab group (a new window with an empty tab under a coloured label).
2. In that group's tab, start App Live with the right build and device, or right-click an existing
   App Live tab → **Add tab to group** → choose Claude's group. Keep the empty tab open until the App Live
   tab is in the group, otherwise the group disappears.
3. Log in to the app as the right HCP type (or tell Claude which account to use), then:
   ```
   The device is ready, logged in as an External Worker. Execute the approved mobile cases
   for SM-1234. Use BrowserStack Record Session for the story scenarios.
   ```
- App Live sessions time out when idle, so start the device only when you're ready to run.
- Mobile is slower than web: Claude works from screenshots of the device stream.

### Step 4: Results and report
```
Write the results for this SM-1234 run and build the report.
```
You get `runs/<date>_<n>/report.html` (videos play inline) and `report.pdf`. To change a result:
```
In the SM-1234 results, mark TC-04 as Blocked: the facility had no open shifts. Rebuild the report.
```

### Step 5: Bugs
```
Write the Jira bug drafts for the failures in SM-1234.
```
Drafts go to `bugs.md` (BUG-1, BUG-2, …) with title, severity, environment, steps, expected, actual and the
evidence files to attach, then the report is rebuilt so it links them. Copy them into Jira and attach the
listed files from the run folder. Once logged, say "BUG-1 is logged as SM-4410" (or set it in the app's Bugs
tab) so the report shows the Jira key. The app's Bugs tab works on the same file.

### App knowledge: explain a path once
Each project keeps a memory in `projects/<project>/knowledge.md`: where pages are, how common workflows
go, which test data to use. Claude reads it before designing or executing and keeps it up to date, so you
explain a path once and later just write "Go to Shift Dash". The app's **App knowledge** tab shows and
edits the same file.

Teach it while you work (it saves this as Confirmed):
```
Shift Dash: in OPS open Facilities, search the facility (Diversicare of Jimbolia), open it, then Shift Dash.
Our Shiftmed HCP is Allen West and our External Worker is Tobi Hummel.
```
Or let it learn by looking around (read-only; findings are saved as Unverified until you confirm them):
```
Explore the shiftmed OPS portal and learn where timesheets are reviewed and how the Disputes section is
organised. Look only, don't change anything.
```
Check or fix what it knows:
```
What does App knowledge say about Shift Dash?
The Timesheets entry is right, mark it Confirmed.
```

### All in one (when you trust the flow)
```
Work on shiftmed SM-1234 with the attached story and Xray cases. Do intake and test design, then
stop and show me the cases for approval.
```

---

## 5. Handy prompts

| Need | Prompt |
|------|--------|
| Where was I? | `What's the status of shiftmed SM-1234?` |
| Re-run failures | `Re-run the failed and blocked cases of SM-1234.` |
| Same case, different role | `Re-check TC-02 of SM-1234 as a Flex Worker.` |
| Bug from what you just saw | `Write a bug for what just happened, record a video reproducing it.` |
| Quick exploratory check | `In the Facility Portal, check that the shift filters keep their values after refresh. Screenshots only.` |
| List stories | `List the shiftmed stories and their stages.` |
| Environment check | `Run the shiftmed smoke test.` |

---

## 6. Adding a new project

```
Create a new project "acme-clinic" for the Acme patient portal:
web only, portals "Patient Portal" https://<url> and "Admin" https://<url>,
roles Patient and Clinic Admin. Inspect the login pages and fill in project.json.
```
Then add its credentials to `.env` with the project prefix (e.g. `ACME_CLINIC_ADMIN_USER=` …). Claude
tells you the exact names. Write anything Claude should know about the app into
`projects/acme-clinic/project.md`, or ask Claude to draft it from the requirements.

---

## 7. What Claude always does (and won't do)

- Never writes "Claude", "AI", "bot" or "automation" in the app, test data, bugs or reports. Data looks
  human-entered (realistic names and notes).
- Uses only the environment URLs in the project's `environments.json`, never production.
- Never shows or stores credential values.
- Keeps evidence and reports on your PC; nothing is uploaded anywhere.
- Doesn't delete or bulk-change shared test data; creates its own records.
- Asks before irreversible actions, and before starting a new BrowserStack session.
- Marks a story as "in progress by <you>" while running it; if someone (or the app) already holds the
  lock, it stops and asks.

---

## 8. Troubleshooting

| Symptom | Fix |
|---------|-----|
| "playwright … failed to connect" | Reload the VS Code window. Check `.env` exists. |
| Claude can't see the BrowserStack tab | The tab must be inside Claude's tab group. Ask Claude to create the group again, then use right-click → *Add tab to group*. |
| "Session closed due to inactivity" on BrowserStack | Restart App Live in the group's tab and log in again; ask Claude to continue. |
| Login fails in smoke test | The portal's button labels may have changed. Ask: `Inspect the <portal> login page and fix project.json.` |
| "Credentials not set" | Add the missing `<PREFIX>…` entries to `.env`. |
| Story locked by someone else | Check `status.json`; if the lock is stale, ask Claude to clear it. |

---

## 9. Folder map

```
CLAUDE.md                     rules + workflow Claude follows (all projects)
user.json                     your name/browser for reports
.env / .env.example           credentials (yours only, never shared)
projects/<id>/                project.md, knowledge.md (app memory), project.json, environments.json,
                              smoke/, explore/, stories/
templates/story/              starter files for a new story
tools/                        build-report, smoke-login, inspect-login
docs/                         this guide, web app spec
qa-workbench/                 the web app (in progress)
```
