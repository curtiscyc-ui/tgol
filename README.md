<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/brand/tgol-logo-dark.png">
    <img src="public/brand/tgol-logo.png" alt="TGOL" width="240">
  </picture>
</p>

<h1 align="center">The Game of Life</h1>
<p align="center"><strong>Your projects, deadlines, and study plans in one desktop workspace.</strong></p>
<p align="center">
  <a href="https://tgol-launch.vercel.app/"><strong>Visit the website ↗</strong></a> &nbsp;·&nbsp;
  <a href="https://tgol-launch.vercel.app/downloads.html"><strong>Download TGOL</strong></a>
</p>

TGOL is an offline personal planner for Windows and Mac. See what needs attention on Home, switch between project views without duplicating tasks, and plan your study from the same workspace. The first beta is built for one person and doesn't require an account.

**Download Beta 5** &nbsp; [**Windows x64**](https://github.com/curtiscyc-ui/tgol/releases/download/v0.1.0-beta.5/TGOL-Setup.exe) · [**Mac (Apple silicon)**](https://github.com/curtiscyc-ui/tgol/releases/download/v0.1.0-beta.5/TGOL-Apple-Silicon.dmg) · [**Mac (Intel)**](https://github.com/curtiscyc-ui/tgol/releases/download/v0.1.0-beta.5/TGOL-Intel.dmg)

[**Installation help**](#get-the-app) · [**Set it up with a coding assistant**](#set-it-up-with-a-coding-assistant) · [**Make it yours**](#make-it-yours)

<a href="https://tgol-launch.vercel.app/watch.html"><picture><source media="(prefers-reduced-motion: reduce)" srcset="docs/readme/take-control.jpg"><img width="100%" src="https://tgol-launch.vercel.app/media/take-control-768.webp" alt="Watch the 25-second TGOL launch film with sound"></picture></a>

<a href="docs/readme/dashboard.png"><img width="100%" src="docs/readme/dashboard.png" alt="TGOL Dashboard with the next class, tomorrow’s deadline, today’s focus, project progress, and the app-open heatmap"></a>

**Dashboard** · Next class, tomorrow’s deadlines, and the tasks you’ve picked for today.

Open **Up next** for your class countdown and room, or jump straight into an assignment from **Due tomorrow**. **Today’s focus** is a shortlist you choose, so the rest of your project backlog can stay out of the way.

## Plan projects

<a href="docs/readme/board.png"><img width="100%" src="docs/readme/board.png" alt="Short Film project Board with tasks in Backlog, To Do, In Progress, and Done"></a>

**Board** · See what’s in progress and open any card for its dates, assignee, and subtasks.

<a href="docs/readme/timeline.png"><img width="100%" src="docs/readme/timeline.png" alt="Short Film Timeline with date bars and dependency arrows linking the rough edit, sound mix, and final export"></a>

**Timeline** · See which tasks depend on one another before dates slip.

The same task follows you between views. Put a due date on a Board card and it shows up in Calendar; add a start date and a dependency to see how it fits in Timeline.

| View | Use it to |
| --- | --- |
| **Board** | Move work between stages and spot what’s stuck in progress. |
| **List** | Scan open work and get straight to a task. |
| **Table** | Compare task fields like assignees, dates, and priorities across the project. |
| **[Calendar](docs/readme/calendar.png)** | See deadlines in a weekly or monthly grid. |
| **Timeline** | See how work overlaps and what needs to finish first. |

## Study with a next step

<a href="docs/readme/study.png"><img width="100%" src="docs/readme/study.png" alt="Study page with assignments, timetable, mistakes scheduled for retry, topic confidence, and assessment results"></a>

**Study** · Log where you lost marks, pick what to practise, and set a retry date.

The **Mistake to retry** list keeps the follow-up specific: *Redo two quadratic graph questions and check the turning points by substitution* is more useful than *Revise maths*. Record topic confidence separately from grades. Put comparable assessments in the same comparison group to see the change in marks without mixing unrelated results.

## Get the app

Already using TGOL? Export a backup from **Settings → Backup & restore**, then quit the app before updating.

- **Windows x64** — [Download TGOL Setup](https://github.com/curtiscyc-ui/tgol/releases/download/v0.1.0-beta.5/TGOL-Setup.exe), open it and select **Install**. Select **Finish** to launch TGOL. You can reopen it from **Start → TGOL**. Stay online during setup if you need Microsoft WebView2.
- **Mac, macOS 13 or later** — Download the [Apple silicon DMG](https://github.com/curtiscyc-ui/tgol/releases/download/v0.1.0-beta.5/TGOL-Apple-Silicon.dmg) or [Intel DMG](https://github.com/curtiscyc-ui/tgol/releases/download/v0.1.0-beta.5/TGOL-Intel.dmg). Open it, drag **The Game of Life** into **Applications** and open it from there. Check **Apple menu → About This Mac** for an Apple chip or Intel processor.

Windows Setup is unsigned and the Mac app isn’t notarized. Your system may show a warning or block the first launch. See the [Beta 5 notes, portable ZIPs and SHA-256 checksums](https://github.com/curtiscyc-ui/tgol/releases/tag/v0.1.0-beta.5).

The Windows installer and portable app use the same workspace. The Windows source build uses a separate workspace. To move your data between them, use **Settings → Backup & restore**.

Once the app opens, create a task in **Projects → My Board**, give it a deadline, and switch to **Calendar** to find it. To start studying, choose **New project → Study**. To try a workspace that is already filled out, use the [fictional demo workspace](#try-the-demo-workspace) in a separate profile.

### Set it up with a coding assistant

Paste this into **Codex or Claude Code with access to your computer**, not an ordinary chat window:

```text
Set up and open TGOL on this computer:
https://github.com/curtiscyc-ui/tgol

Detect my OS and processor. Use the matching installer from
https://github.com/curtiscyc-ui/tgol/releases/tag/v0.1.0-beta.5
and check its SHA-256 against the release before opening it.

Windows x64: run TGOL-Setup.exe and open TGOL from Start.
Mac: open the DMG, copy The Game of Life to Applications,
and open it from there. See MAC-START.md for the source build.

Ask before replacing an existing app or installing system software.
Keep security protections on. Verify the desktop window opens.
Don’t overwrite my workspace or publish anything.
```

## Make it yours

Choose **Edit sidebar** to preview **List**, **Large icons** or **Covers** for your projects. Pick **Plain**, **Color** or **Blocks** for the navigation icons and the footer separately. In **Settings → Appearance**, choose **Default** or **Raised** for card depth.

Looking for archived work? Press **Ctrl+K**, then choose **Go to Archive** to view or restore it.

Have a checkout? Start with one change and rebuild from source to see it in the desktop app. The portable Windows ZIP won’t pick up changes made in your checkout automatically.

| Change | Start here |
| --- | --- |
| Colors, spacing, and other shared style values | [Design tokens](src/styles/tokens.css) |
| What appears on Home or inside a widget | [Home](src/pages/home.js) and [dashboard widgets](src/features/personal.js) |
| How tasks appear in Board, Calendar, or Timeline | [Project views](src/views/) |
| How mistake records and retry dates are stored | [Revision retries](src/core/revision-retries.js) |

## What stays on your device

Personal projects work offline without an account. Export a backup from **Settings → Backup & restore** if you want to keep a separate copy or move a workspace to another computer. Backups can include private files or timetable data; treat them like personal documents. There’s no automatic sync between your personal workspaces.

### Multiplayer · Coming in a future update

Multiplayer isn't included in the personal beta. The plan is to sync only the projects you explicitly choose to share. Your other projects, timetable, grades, and settings stay on your device.

*Some screenshots and demo footage show development builds, so you may see controls that aren't in the personal beta.*

## Try the demo workspace

**Use a separate OS user account or a spare computer.** A second download or checkout can still open your real workspace, and restoring the demo replaces that workspace.

[Download the fictional workspace](docs/readme/tgol-demo-workspace.json?raw=true) used in the screenshots. In your test account, open **Settings → Backup & restore → Preview a backup to restore**. The demo’s tasks are dated around December 16, 2026.

## More screenshots

<details>
<summary>Projects (2 screenshots)</summary>

**Projects**

<a href="docs/readme/projects.png"><img width="100%" src="docs/readme/projects.png" alt="Project library with template shortcuts and three project cards"></a>

**Project overview**

<a href="docs/readme/project-overview.png"><img width="100%" src="docs/readme/project-overview.png" alt="Short Film progress, dates and upcoming tasks"></a>

</details>

<details>
<summary>Task views (3 screenshots)</summary>

**List**

<a href="docs/readme/project-list.png"><img width="100%" src="docs/readme/project-list.png" alt="Project tasks grouped by status"></a>

**Table**

<a href="docs/readme/project-table.png"><img width="100%" src="docs/readme/project-table.png" alt="Task table with priority, assignees and due dates"></a>

**Calendar**

<a href="docs/readme/calendar.png"><img width="100%" src="docs/readme/calendar.png" alt="Short Film’s deadlines in the weekly calendar"></a>

</details>

<details>
<summary>Task details &amp; search (2 screenshots)</summary>

**Task details**

<a href="docs/readme/task-detail.png"><img width="100%" src="docs/readme/task-detail.png" alt="Task drawer with a due date, description, and dependency"></a>

**Quick search**

<a href="docs/readme/quick-search.png"><img width="100%" src="docs/readme/quick-search.png" alt="Command menu with matching tasks and projects"></a>

</details>

## For developers

See the [developer guide](docs/DEVELOPMENT.md) for building and packaging. [Shared Projects testing](SHARED-TESTING.md) is for a separate, opt-in developer build, not a hosted feature of the personal beta.

Built on [Gr8r Studio](https://github.com/gr8rstudio/gr8r-studio) · [Upstream notice](Upstream-LICENSE.txt) · [Lucide notices](Lucide-LICENSE.txt)

## Credits

TGOL is based on Gr8r Studio. See the [upstream MIT notice](Upstream-LICENSE.txt) and [Lucide's license notice](Lucide-LICENSE.txt).
