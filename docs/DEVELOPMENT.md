# TGOL developer guide

TGOL uses Vite for its frontend, WebView2 for the portable Windows build, and Electron for macOS and the desktop quick start from source. Desktop workspaces use local SQLite. Shared Projects use a separate optional server; see [Shared Projects testing](../SHARED-TESTING.md). For Mac setup, see [Mac quick start](../MAC-START.md).

## Getting started

Requires Node.js 24 (`.nvmrc` pins 24), including the shared service and its SQLite tests.

```bash
npm ci
npm run dev       # local frontend development only
npm run build     # production build in dist/
npm run preview   # serve the production build locally
npm run lint      # ESLint
npm run format    # Prettier
```

## Project structure

```
index.html              HTML entry; loads src/main.js
public/brand/           official TGOL mark and light/dark wordmarks
public/favicon.png      compact 64px mark
native/windows/TGOL.ico Windows executable icon
native/macos/TGOL.icns  macOS bundle icon
vite.config.js          Vite config, including the Lucide icon-subset plugin
eslint.config.js        lint rules (ESLint flat config); formatting by Prettier (.prettierrc.json)
.github/workflows/      macOS packaging, installer builds and smoke tests
src/
  main.js               entry: imports styles and modules, then boots the app
  styles/
    index.css           imports every stylesheet in cascade order
    tokens.css          colours, spacing, type, radius, the shared --gutter
    base.css  components.css  shell.css  panels.css  overlays.css  states.css  motion.css  responsive.css
    views/              list, board, table, calendar, timeline, projects & files
    pages/              settings, auth & onboarding
  core/                 utilities, constants, icons, store (state + lookups), theme
  data/seed.js          demo workspace data
  ui/                   shared render helpers, toasts, the select dropdown
  shell/                render loop and router, sidebar/topbar layout, skeletons, view engine
  components/           task list renderer
  pages/                one module per route
  views/                project views: board, table, calendar, timeline, files, overview
  overlays/             task drawer, modals, popovers, context menu, command palette
  features/             teams, subtasks, archive (rendering)
  actions/              user actions, event wiring, keyboard shortcuts, drag and drop
```

### Layers

Dependencies point downward:

1. `core/` and `data/` depend on nothing else in the app.
2. `ui/`, `shell/`, `components/`, `pages/`, `views/`, `overlays/` and `features/` render HTML from state.
3. `actions/` change state and re-render. Each action module registers its handlers on the
   shared action table (`A`) when it loads, so `main.js` imports them after `actions/actions.js`.

## Conventions

- **Rendering:** each page or view is a function that returns an HTML string from the store
  (`S`). `render()` rebuilds the shell and keeps focus and scroll positions.
- **Interactions:** elements declare `data-a="actionName"`. `actions/events.js` delegates the
  click to `A.actionName`. Inputs use `data-in`, blur handlers use `data-blur`.
- **Layout:** every page edge uses `var(--gutter)`, so the breadcrumb, page header, toolbar,
  list, table and board start on the same line.
- **Dropdowns:** write a normal `<select class="select">`. `ui/select.js` renders it as the
  design-system menu and keeps the native element as the source of truth.
- **Icons:** call `ic('name')` with any [Lucide](https://lucide.dev) icon name. The
  `virtual:icons` plugin bundles only the icons the source uses.

## Test the Beta 5 installers

Run **Actions → TGOL desktop installers → Run workflow**. Packaging and app changes on `installers/**` branches also trigger it. Each job builds a personal app from the checked-out source. The pinned Beta 4 downloads seed a fictional workspace with active and archived tasks. Each installed Beta 5 app must reopen that workspace, restore the archived task with the command palette and retain sidebar preferences after a restart.

- Windows x64 uses Inno Setup 6 and a Microsoft-signed WebView2 bootstrapper. Tests cover a fresh install, a Beta 4 upgrade, the Start menu shortcut, reinstallation, removal and the wizard’s Finish action.
- Apple silicon and Intel each use their own native runner. Tests mount the image, check its Finder layout and app signature, copy the bundle to Applications, eject the image and launch the installed copy.

These tests write to the disposable GitHub-hosted runner’s applications folder or Start menu. Successful jobs retain installers, portable ZIPs and SHA-256 checksums for seven days. Publishing is separate. For each release, update the package versions, upgrade fixtures, expected checksums and download links together.

## macOS build and tests

The manually triggered workflow runs repository tests, builds the Apple silicon or Intel ZIP, and runs desktop smoke tests before retaining the artifact. When run for both architectures, it can attach the verified ZIPs to an existing prerelease draft targeting that exact commit. It does not publish the draft. Run `npm test` locally to check the repository. See [Mac quick start](../MAC-START.md) for platform requirements.

## Windows desktop build

Use Windows x64, the Windows .NET Framework C# compiler, Node 24 (see `.nvmrc`), and the WebView2 Runtime. Install the pinned npm dependency tree with `npm ci`. The build also needs an extracted Microsoft.Web.WebView2 SDK **1.0.4370.26** from a trusted NuGet package. The script checks the SDK DLLs against known SHA-256 hashes, and does not download or install anything.

```powershell
pwsh -File .\scripts\package-windows.ps1 -WebView2SdkDirectory C:\path\to\extracted-sdk -OutputDirectory C:\path\to\new-TGOL-folder
```

Use a new output directory outside the checkout. The portable folder contains the x64 EXE, the WebView2 loader and libraries, fresh web assets, and `manifest.json` with SHA-256 checksums. It does not contain user data, profiles, or old bundles. Keep the folder contents together. The app still uses its existing local Windows app-data location; this is not an installer, signed release, or byte-identical native build guarantee. Install WebView2 Runtime separately if needed. The package and the native release checks require the Windows SDK inputs above.

### Private task attachments (Windows)

Open a personal task and choose **Attach file**, then select one or more small files. Download a copy from the task, even when offline. TGOL never opens the file contents inside the app. Limits are 256 KiB per file and 32 files or 2 MiB total across personal workspaces and their Recycle Bins. Removing an attachment does not delete the file you originally selected.

Windows personal backups include the bytes of local task attachments; keep those backups private. The Windows and Mac desktop apps can restore portable backups with attachments. Old project file records may still show a filename but have no downloadable contents. Shared projects and shared-server backups never receive these local files. Project-level uploads remain unsupported.

### Native Windows smoke test

Build the portable package first, then run this on Windows with WebView2 Runtime installed:

    pwsh -File .\scripts\smoke-windows.ps1 -PackageDirectory C:\path\to\portable-TGOL

Use a package that supports GR8R_SANDBOX for all profile paths. The smoke test copies the native executable and libraries into a temporary folder, supplies a synthetic web page, and checks the native bridge, SQLite persistence, timetable removal/reappearance, and that startup does not write private event details. No installed app or real workspace data is needed. The fixture path is printed for diagnosis. This is not a complete desktop UI or installer test.

### Windows release gate

On Windows x64 with Edge, WebView2 Runtime, PowerShell 7, Python 3.13 and the desktop build requirements above:

```powershell
python -m pip install playwright==1.62.0
python -B scripts/test_verify_windows_package.py
pwsh -File .\scripts\check-windows-release.ps1 -WebView2SdkDirectory C:\path\to\extracted-sdk
```

The gate builds in a new directory, checks that the exact package file list matches its SHA-256 manifest, then opens the real **Share** preview in the native app and verifies an offline task across a process restart. Separate, fictional browser sessions verify assignments, project views, invites, revocation and conflicts; the backup scope check ensures a shared project does not appear in a personal backup. Nothing is installed, uploaded, or sent to a real teammate; the gate does not read your existing workspace. Fresh build and fixture paths are printed for diagnosis. This checks a trusted local package, not its publisher's signature.

The Windows gate runs locally and does not publish a package. Passing it is not a substitute for a private HTTPS trial on two devices.

Use the new verified package directory for any handoff, not a copy of an existing installation directory. Keep the last known-good package separately for rollback and do not remove assets a running app could still use. This rolls back the app binaries/assets only; it does not restore the workspace database.

### Static module boundary check

npm test includes a static import-cycle regression check. Run node scripts/module-cycles.mjs for a detailed report. It audits static relative JavaScript imports and re-exports in src/ and reports strongly connected components and their cyclic edges. Dynamic imports, CSS, external packages, and Vite virtual modules are not modeled. Existing cycles are documented, not fixed; new cyclic edges fail, and removed edges must also be removed from the reviewed baseline.

For an intentional architectural change, inspect the graph and review the baseline diff. The command node scripts/module-cycles.mjs --snapshot prints the proposed baseline to stdout and never writes automatically.
