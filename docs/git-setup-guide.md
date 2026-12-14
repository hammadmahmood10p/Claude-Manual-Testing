# QA Workbench: Setting Up from Git

This guide is for setting up the QA Workbench by cloning it from GitHub instead of extracting a zip, and then using
it for your own project. Plan about 45 minutes the first time. The machine setup is the same as in the
[Setup guide](setup-guide.md); this guide only covers what is different with Git.

> Everything still runs on your PC. Git only brings the Workbench itself to your PC; the app never talks to GitHub, Jira or Xray.

## What you get when you clone

The repository holds only the Workbench: the app, tools, templates and guides. **Projects are never in Git.** Each
person's projects (settings, sprints, environment URLs, App knowledge, stories, evidence and reports) stay on the
PC where they were created, and `.gitignore` keeps them out of every commit.

| Comes with the clone | Stays on each PC, never in Git |
|----------------------|--------------------------------|
| The app (`qa-workbench`), tools, templates, guides | Everything under `projects/` |
| `.mcp.json` (browser tools settings) | `.env` (logins) |
| `.env.example` (an empty credentials file) | `user.json` (your name on reports) |
| | `evidence/` scratch files, installed packages |

So after cloning and setting up, the sidebar is empty: you create your own project with **New project**. Projects
from other people's PCs never show up, and yours are never pushed.

## Step 1: Install the tools

1. Do Steps 2 to 4 of the [Setup guide](setup-guide.md): **Node.js LTS**, **Google Chrome**, **Claude Code** (signed in with `/login`).
2. Install **Git for Windows** from https://git-scm.com/download/win. Keep all the default options (in particular "Checkout Windows-style, commit Unix-style line endings": the `.cmd` scripts need it).
3. Check it: open a new PowerShell window and type `git --version`. You should see a version number.

## Step 2: Clone the Workbench

1. Create the folder `C:\QA` (short path, no spaces, not inside OneDrive).
2. In PowerShell:

```
cd C:\QA
git clone https://github.com/hammadmahmood10p/Claude-Manual-Testing.git
```

3. You now have `C:\QA\Claude-Manual-Testing` with the latest stable version (the `main` branch).

## Step 3: Set it up

1. Double-click **setup.cmd** in `C:\QA\Claude-Manual-Testing` and answer its questions (your name, desktop shortcut). It installs the packages, builds the app screens and creates your own `.env` and `user.json`. Details: Step 5 of the [Setup guide](setup-guide.md).
2. Start the app with the **QA Workbench** desktop shortcut. In **Profile & setup**, every setup check should be green.

## Step 4: Create your project

1. Sidebar > **New project** and go through the four steps (**Basics**, **Portals**, **Roles & look**, **Environment**). Details: [Adding a new project](setup-guide.md#adding-a-new-project).
2. Open the project > **Settings > Credentials** and type the test logins. They are saved only in your `.env`.
3. Run a **Smoke check** to confirm the logins and URLs work.
4. Write the **Project brief** in Settings with anything a tester must know.

You are ready for your first story: see [Your first story](setup-guide.md#your-first-story).

## Sharing a project with a teammate

Because projects are not in Git, a teammate who joins your project gets it from you as a zip:

1. On your PC, in a terminal in the workspace folder, run `npm run share` (add `-- --with-stories` to include the story definitions and test designs). It writes `QA-Workbench_<date>.zip` to your Desktop. It never contains `.env`, `user.json`, chat history, inputs, runs or evidence, and it stops if a credential value appears in any file.
2. Send the zip through Teams or OneDrive. Send the logins separately and privately.
3. Your teammate clones and sets up the Workbench (Steps 1 to 3), then extracts the zip somewhere temporary and copies only its `projects\<project>` folder into `C:\QA\Claude-Manual-Testing\projects\`.
4. They press F5 in the app: the project appears. They fill **Settings > Credentials** and run a smoke check.

To pass on later changes (new sprints, App knowledge), share again and copy the folder over. If they added App knowledge entries themselves, they should keep a copy of their `knowledge.md` first.

## Getting Workbench updates

1. Close the app (close the black "QA Workbench" window).
2. In PowerShell inside the workspace folder: `git pull`
3. If the update changed packages (`package.json` or `package-lock.json`), run **setup.cmd** again.
4. Start the app from the shortcut (it rebuilds the screens).

Your projects, logins and profile are not touched by an update.

## Contributing changes to the Workbench

Only for people who change the app, tools or guides themselves. All work happens on the `develop` branch; `main`
only gets changes merged from `develop` after they are checked.

1. Tell Git who you are (once per PC):

```
git config --global user.name "Sarah Mitchell"
git config --global user.email "sarah.mitchell@yourcompany.com"
```

2. Switch to the work branch and get the latest: `git switch develop`, then `git pull`.
3. Make the change, then check what changed with `git status`, and commit and push:

```
git add -A
git commit -m "Run tab: show the device name on the report"
git push
```

4. Open a pull request on GitHub from `develop` to `main`; it is merged once checked.

You need write access to the repository to push; ask the repository owner.

> The repository is public. Before committing, glance at `git status`: you should never see `projects/`, `.env`, `user.json` or `evidence/` in it. If you do, stop and check `.gitignore`. Never put client names, URLs, logins or screenshots into the app code, guides or templates.

## Troubleshooting

| Problem | What to do |
|---------|------------|
| `git` is not recognised | Install Git for Windows (Step 1), then open a **new** PowerShell window |
| The sidebar has no projects after setup | Expected: projects are not in Git. Create one with **New project**, or copy in a shared project folder |
| A shared project does not appear | The folder must be directly inside `projects\` (for example `projects\acme\project.json`). Press F5 |
| `setup.cmd` shows odd characters or fails right away | The `.cmd` files were checked out with Unix line endings. Run `git config --global core.autocrlf true`, delete the folder and clone again |
| `git pull` says your local changes would be overwritten | You changed Workbench files yourself. Commit them on `develop` (see Contributing), or undo them with `git restore .`, then pull again |
| Push is rejected | You need write access to the repository, or someone pushed first: run `git pull`, then push again |
