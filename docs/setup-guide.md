# QA Workbench: Setup Guide

This guide takes you from nothing to your first test run on your own Windows PC. Follow it top to bottom; every
step says exactly where to click and what you should see. Plan about 45 minutes the first time (most of it is
waiting for downloads).

> Everything runs on your PC. Nothing is hosted anywhere, nothing is uploaded, and the app never talks to Jira or Xray. You use your own Claude login.

## What you will set up

```mermaid
flowchart TB
  subgraph row1[" "]
    direction LR
    A["Check you have<br/>the accounts"] --> B["Step 1<br/>Get the workspace zip"] --> C["Steps 2-3<br/>Install Node.js and Chrome"] --> D["Step 4<br/>Install Claude Code, sign in"]
  end
  subgraph row2[" "]
    direction LR
    E["Step 5<br/>Run setup.cmd"] --> F["Step 6<br/>Start the app, checks green"] --> G["Steps 7-8<br/>Credentials, smoke check"] --> H["Optional<br/>VS Code, mobile"]
  end
  row1 --> row2
  style row1 fill:none,stroke:none
  style row2 fill:none,stroke:none
```

| Piece | What it is for | Needed for |
|-------|----------------|------------|
| Windows 10 or 11 | The app and scripts are made for Windows | Everything |
| Your Claude seat (Team, Enterprise, Pro or Max) | The engine that reads stories, designs cases and drives the browser. Uses your own login, no API key | Everything |
| Node.js 20 or newer (LTS) | Runs the app on your PC | Everything |
| Google Chrome | Web tests run in a visible Chrome window | Everything |
| Project logins from your lead | Test accounts for the application you test | Running tests |
| VS Code + Claude Code extension | The same workflow from VS Code instead of the app | Optional |
| Claude in Chrome extension + BrowserStack | Mobile testing on real devices (App Live) | Mobile only |

## Before you start

Check these with your lead first, so you are not stuck halfway:

1. **Claude seat.** You can sign in at https://claude.ai with your work email and your plan includes Claude Code. If you are unsure, ask your lead which plan the team uses.
2. **Project logins.** You have the test usernames and passwords for each portal of the project (for Shiftmed: OPS, Facility Portal, Agency Portal, and the HCP accounts). Keep them somewhere private; you will type them into the app once.
3. **Admin rights or IT help.** Installing Node.js and Chrome needs permission to install software. If your PC is locked down, ask IT to install Node.js LTS and Google Chrome for you.
4. **BrowserStack (mobile only).** A BrowserStack login with App Live access.

## Step 1: Get the workspace

Your lead creates the package on their PC with `npm run share` (see [Sharing and updating](#sharing-and-updating)) and sends you a file called `QA-Workbench_<date>.zip` through Teams or OneDrive.

> Prefer Git? Clone the Workbench from GitHub instead: see [Setting up from Git](git-setup-guide.md). The clone has no projects; you get yours from the zip or create it.

1. Save the zip to your **Downloads** folder.
2. **Unblock it first** (this avoids "Windows protected your PC" warnings later): right-click the zip, choose **Properties**, tick **Unblock** at the bottom of the General tab (if it is there), click **OK**.
3. Create the folder `C:\QA` (in File Explorer: open `C:\`, right-click an empty area, **New > Folder**, name it `QA`).
4. Right-click the zip, choose **Extract All...**, set the destination to `C:\QA`, click **Extract**.
5. You now have `C:\QA\Claude-Manual-Testing`. Open it: you should see `setup.cmd`, `CLAUDE.md`, and the folders `docs`, `projects`, `qa-workbench`, `templates` and `tools`.

> Use a short path without spaces, and not a OneDrive-synced folder (Desktop and Documents are often synced). Syncing locks files while tests write evidence.

## Step 2: Install Node.js

1. Open https://nodejs.org in your browser.
2. Click the **LTS** download (it says "LTS" and "Recommended for most users"). You get a file like `node-v22.x.x-x64.msi`.
3. Run it. Click **Next** on every screen and keep all the defaults. You do not need the "Tools for native modules" option.
4. Click **Finish**.
5. Check it: press **Windows key**, type `PowerShell`, press **Enter**. In the blue window type `node -v` and press **Enter**. You should see `v20` or higher (for example `v22.11.0`). Close the window.

## Step 3: Install Google Chrome

Skip this if Chrome is already installed. Otherwise open https://www.google.com/chrome, click **Download Chrome**, run the installer and let it finish.

## Step 4: Install Claude Code and sign in

Claude Code is the engine the app uses. It runs under **your** Claude login.

1. Press **Windows key**, type `PowerShell`, press **Enter**.
2. Copy this line, paste it into PowerShell (right-click pastes), press **Enter**:

```
irm https://claude.ai/install.ps1 | iex
```

3. Wait until it says the installation is complete. **Close PowerShell and open a new one** (so it finds the new command).
4. Type `claude --version` and press **Enter**. You should see a version number.
5. Type `claude` and press **Enter**. Claude Code starts inside the PowerShell window.
6. If it asks you to choose a theme or to trust the folder, pick any option with the arrow keys and press **Enter**.
7. Type `/login` and press **Enter**. Choose **Claude account with subscription** (not "Anthropic Console / API"). Your browser opens: sign in with your work email, pick your organisation, click **Authorize**. Go back to PowerShell; it says you are logged in.
8. Type `/exit` and press **Enter**.
9. Check it: `claude auth status` should show `"loggedIn": true` and your email.

> If someone set the `ANTHROPIC_API_KEY` environment variable on your PC, the app ignores it and always uses your login. setup.cmd warns you if it is set.

## Step 5: Run setup.cmd

1. Open `C:\QA\Claude-Manual-Testing` in File Explorer.
2. Double-click **setup.cmd**. A window opens and walks through the checks. If Windows shows "Windows protected your PC", click **More info**, then **Run anyway** (or unblock the zip as in Step 1).
3. When it asks for **your full name**, type it as it should appear on reports ("Tested by Sarah Mitchell") and press **Enter**. When it asks **Create a "QA Workbench" shortcut on your desktop?**, type `Y` and press **Enter**. If Claude Code is missing, it offers to install it: type `Y`.
4. Wait for the packages to install (a few minutes the first time). Each line shows `[OK]` or `[!!]`.
5. At the end it says **All set**, or lists what is left to do with the exact fix. Press **Enter** to close.

What setup.cmd does, so nothing is a surprise:

| Check / action | Where | Notes |
|----------------|-------|-------|
| Node.js 20+, Chrome, Claude Code installed and signed in | Your PC | Only checks; tells you what to fix |
| Installs packages | `node_modules` in the workspace and in `qa-workbench` | From the public npm registry |
| Builds the app screens | `qa-workbench\web\dist` | |
| Downloads the browser tools | npm cache | `@playwright/mcp`, used for web tests |
| Creates your profile | `user.json` | Your name for reports. Only on this PC |
| Creates the credentials file | `.env` | Empty values. Only on this PC, never shared |
| Desktop shortcut "QA Workbench" | Your desktop | Starts the app |

You can run setup.cmd again any time (after an update, or if something broke). It never overwrites your `.env`, your profile or your stories.

## Step 6: Start the app and check it is ready

1. Double-click **QA Workbench** on your desktop (or `qa-workbench\start.cmd`).
2. A small black window called "QA Workbench" opens. **Leave it open** (minimise it): it is the app. Closing it stops the app.
3. After a few seconds your browser opens **http://localhost:4780** with the QA Workbench home page.
4. In the left sidebar, at the bottom, click your name (or **Your profile**). This is **Profile & setup**.
5. Under **Setup checks**, every row should have a green tick. Click **Re-check** after fixing anything.

| Setup check | If it is red |
|-------------|--------------|
| Claude Code | "Not installed": do Step 4. "Not signed in": open PowerShell, run `claude`, then `/login` |
| Google Chrome | Install Chrome (Step 3) |
| Playwright | Run setup.cmd again |
| Credentials file | Run setup.cmd again (it creates `.env`) |
| Node.js | Install the Node.js LTS (Step 2) |
| Your name | Type your name in the Profile card on the same page and click **Save profile** |
| Browser tools (.mcp.json) | The file is missing from the workspace: extract the zip again |

> The app only listens on your own PC (localhost). Nobody else on the network can open it.

## Step 7: Add your project logins

Logins are stored only in the `.env` file on your PC. The app can save them but never shows them back.

1. In the sidebar, click your project (for example **Shiftmed**).
2. Open the **Settings** tab and scroll to **Credentials**.
3. Each portal has an **Email / username** and a **Password** box. Type the logins your lead gave you, then click **Save** at the top right of the Credentials card (it shows how many values you typed, e.g. **Save 6**). Each saved box gets a green tick and shows "set, type to replace".
4. The small names next to each box (for example `SHIFTMED_OPS_USER`) are how tests refer to the logins. The values are typed into the application only by the browser tools and never appear in chat, results or reports.

If your project is not in the sidebar, it was not in the package. Ask your lead, or create it: see [Adding a new project](#adding-a-new-project).

## Step 8: Check the sprint and run a smoke check

Work is organised by sprint. Each sprint has its own environment URLs and its own stories; logins stay the same.

1. Open your project, then the **Sprints** tab. The sprint you are testing is marked **Current**.
2. Starting a new sprint: click **New sprint**, fill **Sprint name** (e.g. `Profile Picture`), **Environment name** (filled in for you from the sprint name; change it to the dynamic environment's name, e.g. `prof-pic-creds`), optional **Start date** / **End date**, and one URL per portal (**Copy URLs from the current sprint** helps when only part of the address changes). Keep **Make this the current sprint** ticked and click **Save**.
3. To change a sprint later, click its pencil icon (renaming the environment moves its stories with it). To remove one, click the bin icon: the sprint and its URLs are deleted, but its stories, runs and reports are kept and move to **No sprint**.
4. Open the **Smoke checks** tab. Under **Run a smoke check**, optionally tick **Record video for** a portal, then click **Run smoke check**. Chrome opens by itself, logs in to every portal and closes; the live log shows each step.
5. The result appears under **History** with a **Report** (and **PDF**) showing each portal with a screenshot. All green means the logins and URLs work. A red portal usually means a wrong password or URL: fix it in Settings or Sprints and run it again.

You are ready to test. Next: [Your first story](#your-first-story).

## Your first story

The full picture, with diagrams, is in [How it works](how-it-works.md). In short:

1. Project > **Stories**. The sprint picker at the top shows the current sprint's stories (switch to another sprint, **No sprint** or **All sprints**). Click **New story**, type the **Jira key** (e.g. `SM-1234`), pick the **Sprint** (the current one is preselected), the **Title** and tick every **Platform** the story is tested on (one, several, or **Select all**). Both can be changed later from the story header: the sprint picker and the platform badges next to the key. With several platforms, each test case is marked with the platform it runs on, and the Run tab preselects the cases for the target you choose (Web browser or Mobile). In **Workflow notes** you can describe where things are ("Shift Dash: OPS > Facilities > search the facility > Shift Dash"); the app remembers it for every later story.
2. **Intake** tab: drag in the Jira story and Xray test cases (screenshots, PDF or text; Ctrl+V pastes a screenshot), then click **Extract requirements**. Answer any **Open questions**.
   - **Clickable prototype (optional):** skip this when the story has no prototype; nothing waits for it. When there is one, under **3 · Clickable prototype**, click **Add prototype**. Upload the product owner's HTML prototype (one file, a whole folder, or a .zip; pick its sprint and, if it has several pages, the page it starts on), or pick one already added for the sprint under **From the library**: one prototype can serve every story of a sprint. In **For this story**, say which screens or flow the story is about (e.g. "Profile > Edit photo"). **Open** shows it in a new tab.
   - Click **Review prototype**. Chrome opens the prototype and tries every requirement in it (clicking and submitting is fine there: it is a mock-up). The result, **Prototype review**, lists each requirement as Matches, Differs or Not shown, with the exact on-screen text and a screenshot of each screen. Differences become **Open questions**, and test design and test runs use the review. The requirements always win over the prototype.
3. **Test design** tab: click **Design test cases**. The cases are written per requirement as **Positive**, **Negative** and **Edge** cases, each titled "<Type>: Verify that …" with the exact requirement text attached (the Xray Description). Filter by type, read each case, edit it (type, title, requirement, steps) or use **Ask for a revision**, then **Approve** each case (or **Approve all**). Only approved cases can run. A warning sign marks a case that would make a weak Xray row (title not starting with "Verify", too short, or no requirement text).
   - The cases are shown in two sections: **Provided test cases** (the ones that came with the story, from Xray or any other tool) and **Designed test cases** (written in test design). Each section has its own **Approve these** button.
   - **Xray CSV** downloads `<KEY>.csv` (columns `Link,TID,Summary,Description,Test Type`) to import in Xray: **All test cases**, **Provided cases only** or **Designed cases only**. **All, for Excel** is the same file with a marker that makes Excel show quotes and dashes correctly; use the others for Xray. On the Stories tab, **Xray CSV** exports all stories of the selected sprint in one file, with the same choices.
   - **Open questions** (Intake tab): click **Answer** under any question, type and/or **Attach file** (HTML prototype, PDF, screenshots; Ctrl+V pastes a screenshot), then **Submit answers** sends them all at once.
4. **Run** tab (web or BrowserStack): when the story has a reviewed prototype, the run follows its flows and screens and compares each screen with it; differences that the requirements don't settle are noted on the case as "Design difference" with a screenshot, without failing it. Choose the cases, the environment (the story's sprint is preselected) and **Ask for approval** (start with "Irreversible only"), then **Start run**. Chrome opens and you watch the steps. When it needs you, an orange card appears: **Allow**, **Deny** with a reason, or answer the question.
5. When it finishes: open the report, check the results (you can change any status or "actual" text), and use **Download** to share the HTML, PDF or full .zip.
6. **Bugs** tab: **Draft** bugs from the failed tests, edit them, **Copy for Jira**, and once logged set **Logged in Jira** with the key.

The **Assistant** panel on the right (or the orange **Assistant** button) knows the story and the project: ask it anything, or tell it things to remember.

## Optional: VS Code

Everything the app does can also be done from VS Code with prompts; both use the same files.

1. Install VS Code from https://code.visualstudio.com (defaults are fine).
2. Open VS Code, click the **Extensions** icon on the left (four squares), search **Claude Code**, choose the one published by **Anthropic**, click **Install**.
3. **File > Open Folder...** and pick `C:\QA\Claude-Manual-Testing`. If asked "Do you trust the authors", click **Yes, I trust the authors**.
4. Click the Claude icon in the sidebar (or the spark icon at the top right of an editor) to open Claude Code. If it asks you to sign in, type `/login` and sign in as in Step 4.
5. The first time, it asks to approve the **playwright** MCP server from `.mcp.json`: approve it. If it later says "failed to connect", use **Command Palette (Ctrl+Shift+P) > Developer: Reload Window**.
6. Prompts and the full VS Code workflow are in [Working in VS Code](vscode-guide.md).

## Optional: mobile testing (BrowserStack)

Mobile tests run on a real BrowserStack device inside **your own Chrome**, driven through the Claude in Chrome extension.

1. In Chrome, open the Chrome Web Store, search **Claude**, pick the extension by **Anthropic**, click **Add to Chrome**, then **Add extension**.
2. Click the puzzle icon in Chrome's toolbar and **pin** Claude. Click it and sign in with the **same** Claude account as Claude Code.
3. In the same Chrome, sign in to https://www.browserstack.com and open **App Live** once to check your access.
4. For VS Code only: in the Claude Code prompt box type `/chrome` and turn on **Enabled by default**, then reload the window. (The app turns it on by itself for its runs.)

Running a mobile story from the app:

1. Story > **Run** tab > **Run on: Mobile (BrowserStack)**. Fill **Device and app build** (e.g. `Samsung Galaxy S23 · Android 13 · build 4.12.0`); it goes on the report.
2. Click **Start run**. A **new Chrome window** opens with one empty tab inside a coloured tab group.
3. The app shows a card: in that tab, open BrowserStack App Live, start the app on the device, and log in to the app as the role it names. (Or right-click an App Live tab you already have and choose **Add tab to group**, then the new group.)
4. Click **Device ready** on the card. The run continues; leave that Chrome window alone while it runs.
5. Taps that save or change data wait for your approval. The run never starts or ends App Live sessions and never types passwords: if the app logs out, it asks you to log in again.

> App Live sessions end after a few minutes without activity. Start the device only when you are about to click Device ready.

## Adding a new project

1. Sidebar > **New project**. The wizard has four steps: **Basics** (name, what the application is, platforms), **Portals** (each web portal with its **Login style** and **Sign-in button text**), **Roles & look** (roles/user types and report colour) and **Environment** (first sprint name, environment name and one URL per portal). Click **Create project**.
2. Open the project > **Settings** > **Credentials** and fill the logins (the names are created from the project and portal names).
3. Not sure what to put in Login style? Ask the assistant, or in a terminal in the workspace folder run `npm run inspect-login -- https://<portal login page>`: it shows the login form's fields and buttons.
4. Run a smoke check (Step 8).
5. Then fill **Project brief** in Settings with anything a tester must know; the app reads it before every task.

## App knowledge (the project memory)

Each project remembers pages, workflows and test data in `projects/<project>/knowledge.md`, so you explain a path once and later test cases can just say "Go to Shift Dash". Open it under Project > **App knowledge**. It fills up from story workflow notes, from what you tell the assistant, from runs, and from **Explore the app** (a read-only session that looks around and records what it finds). Entries you gave are **Confirmed**; what the app found by itself is **Unverified** until you click **Confirm**.

## Sharing and updating

Creating a package for a teammate (the lead, or anyone with a working setup):

1. Open a terminal in the workspace folder (in VS Code: **Terminal > New Terminal**; or in File Explorer type `cmd` in the address bar and press Enter).
2. Run `npm run share`. It writes `QA-Workbench_<date>.zip` to your Desktop. Add `-- --out D:\Share` to choose another folder.
3. The package contains the app, tools, templates, guides and each project's settings, environments, brief and App knowledge. It **never** contains `.env` (credentials), `user.json`, chat history, evidence or stories; it also checks that no credential value appears in any file and stops if one does. Add `-- --with-stories` to include story definitions (still without runs and inputs).
4. Send the zip through Teams or OneDrive. Send logins separately and privately (never in the zip).
5. To share these guides with someone who will not install the app, send `docs\QA-Workbench-Setup-Guide.pdf` and `docs\QA-Workbench-How-It-Works.pdf`. After changing a guide, refresh the PDFs with `npm run docs-pdf` (the app must be running), or use **Print / PDF** on the Guides page.

Updating to a newer package:

1. Close the app (close the black "QA Workbench" window).
2. If you added App knowledge entries yourself, copy `projects\<project>\knowledge.md` somewhere safe first (the package has the lead's copy).
3. Extract the new zip into `C:\QA` and choose **Replace the files in the destination**. Your `.env`, `user.json` and stories are not in the zip, so they stay.
4. Run **setup.cmd** again, then start the app.

## Troubleshooting

| Problem | What to do |
|---------|------------|
| Browser says "This site can't be reached" at localhost:4780 | The app is not running: double-click the desktop shortcut and wait for the black window. If it closed straight away, run `qa-workbench\start.cmd` from a terminal to see the error |
| Black window says the port is already in use | The app is already running in another window. Close the other one, or just open http://localhost:4780 |
| "Claude Code is not installed" in Setup checks | Do Step 4, then click **Re-check** |
| "Installed but not signed in" | PowerShell: `claude`, then `/login`. Login can expire after a while; just sign in again |
| Assistant or run fails with "usage limit" | Your Claude seat hit its limit for now. Wait, or ask your lead about the plan |
| setup.cmd: "npm install failed" | Usually internet or a company proxy. Try again on the office network or VPN; if your company uses a proxy, ask IT for the npm proxy settings |
| setup.cmd: cannot run scripts / execution policy | Run it with the double-click on `setup.cmd` (it allows the script for that run only), not by opening `setup.ps1` |
| "Windows protected your PC" | Click **More info > Run anyway**, or unblock the zip before extracting (Step 1) |
| Smoke check: a portal fails to log in | Wrong password or URL: fix it in Settings > Credentials or in Sprints. If the login page changed, ask the assistant to inspect it |
| Chrome opens and closes immediately during a web run | Another automation Chrome is stuck: close all Chrome windows opened by tests and try again |
| Mobile run: the card never sees the App Live tab | The App Live tab must be inside the run's tab group: right-click the tab, **Add tab to group**, choose the group the run created |
| Mobile run: "Claude in Chrome" not connected | Make sure the extension is installed in the Chrome profile you use, signed in with the same Claude account, and Chrome is open |
| Story says "Being executed by ..." | Someone (or VS Code) holds the run lock. If that run is really over, starting a new run offers to take over the lock |
| Reports: PDF missing | Click **Rebuild report** on the run |

## Uninstalling

1. Close the app.
2. Delete `C:\QA\Claude-Manual-Testing` (this deletes your stories, evidence and credentials file; keep a copy of anything you need).
3. Delete the **QA Workbench** shortcut from your desktop.
4. Optional: uninstall Node.js from **Settings > Apps**, and delete `%USERPROFILE%\.local\bin\claude.exe` to remove Claude Code.
