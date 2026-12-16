# TGOL shared projects: local testing

You can test shared projects in a browser or in the Windows app. This walkthrough uses fictional accounts and a disposable local service. It does not deploy anything, expose a port to other devices, or modify the already installed Windows app or its SQLite workspace.

## 1. Start the local browser build

### Quick start (recommended)

In the staged multiplayer checkout, run `npm ci`, `npm run build`, then `node scripts/start-shared-demo.mjs` in your own terminal. The launcher binds only to `127.0.0.1`, chooses a free port and prints the URL plus freshly randomized fictional Alice, Bob and Casey sign-ins. It creates a separate temporary SQLite database and never opens a browser or modifies your personal Windows workspace. Open the printed URL in a browser. To use the Windows app, run the launcher with `--windows` and paste the printed URL into **Shared Projects → Server URL**. Ctrl+C stops the demo; it leaves the disposable database in the path printed in your terminal. Passwords are shown only when launched in an interactive terminal.

### Manual setup (optional)

Use **Node 24.x** and npm in a separate checkout or staging copy. Work with a fresh test database. Do not point these commands at your personal TGOL data or type a real account password into the fixture.

Run this in the staged multiplayer checkout, not beside the installed Windows EXE. Use a different synthetic password of at least 12 characters for each account. The password is passed through stdin, not a command-line argument.

```powershell
node --version  # Node 24.x
npm ci
npm run build

$fixture = Join-Path ([IO.Path]::GetTempPath()) ('tgol-shared-demo-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $fixture | Out-Null
$db = Join-Path $fixture 'projects.sqlite'

$pw = Read-Host 'New password for fictional owner Alice' -MaskInput
$pw | node server/local-server.mjs account --db $db --email alice@example.test --name 'Fixture Alice'
if ($LASTEXITCODE) { throw 'Alice provisioning failed' }
Remove-Variable pw

$pw = Read-Host 'New password for fictional editor Bob' -MaskInput
$pw | node server/local-server.mjs account --db $db --email bob@example.test --name 'Fixture Bob'
if ($LASTEXITCODE) { throw 'Bob provisioning failed' }
Remove-Variable pw

$pw = Read-Host 'New password for fictional outsider Casey' -MaskInput
$pw | node server/local-server.mjs account --db $db --email casey@example.test --name 'Fixture Casey'
if ($LASTEXITCODE) { throw 'Casey provisioning failed' }
Remove-Variable pw

node server/local-server.mjs serve --db $db --dist dist --host 127.0.0.1 --port 4317
```

Keep that terminal open while testing. Ctrl+C stops this fixture service; it does not remove the test database. The database contains private account verifier/session material and shared project records; keep it in your own profile. No actual emails are sent.

For the manual setup, open [http://127.0.0.1:4317](http://127.0.0.1:4317). For the launcher, open its printed URL. Use separate browser profiles. Two tabs in the same profile, or two private windows in the same browser session, do not isolate login cookies. Use three named browser profiles or three separate Playwright contexts.

## 2. Verify one project across three sessions

1. **Owner (Alice):** open **Shared Projects** and sign in (leave Server URL blank on this same-origin page). Create a fictional local project and task, then use **Share → Preview project copy → Create shared copy** after checking what will be copied. Under **Manage sharing**, generate a one-use invite for `bob@example.test`. Copy the code into Bob’s fixture profile; the app does not email an invite. Do not paste personal data into the project.
2. **Collaborator (Bob):** sign in in profile B, redeem Alice’s invite under **Shared Projects → Accept invitation**, open the shared project, create another task or change a status. In profile A, confirm the change arrives. Reload, sign in again, and reopen the project to confirm that it persisted. Assign one task to Bob and a different task to Alice. Open **My Tasks** from the shared toolbar in each profile: it only shows assignments for the signed-in person in this project. Use **Back to project** for Board, List, Table, Calendar, and Timeline.
3. **Outsider (Casey):** sign in in profile C. The shared project must not appear in the project list; attempting to open its known link must not reveal project data or grant edit access. If the tested build offers a viewer role, grant it explicitly in a separate synthetic session and verify that account cannot edit.
4. **Concurrent edits:** in isolated sessions, start from the same revision and edit two different existing task titles. Both should be saved. Repeat on one task: the later editor should see a conflict in the task drawer, with the two versions available to compare. Copies of unsaved edits remain available before reloading. If a task is deleted, moved, or linked during overlapping work, TGOL does not automatically replay those structural changes. No shared change should appear in the personal workspace.
5. **Offline and return:** after recording an acknowledged shared edit, stop only the fixture server. The shared view must show a connection problem rather than a successful save. Leaving shared mode must restore the independent personal project list; open a local task and confirm it still uses the normal local save path. Start the fixture server again to verify acknowledged shared state is durable. Unsaved in-memory changes do not count as durable.
6. **Sign-in expires with unsaved edits:** TGOL closes the shared view and keeps the pending edits in that window only. Go to **Shared Projects**, sign in to the same server and account, and select **Recover unsaved edits**. TGOL checks current edit access before showing anything. If the last save already reached the server, the project opens as saved; otherwise, use **Retry sync** or review any conflict. Confirm a different account/server, removed access, and closing the app cannot recover the draft. Use fixture data only.
7. **Scope checks:** while a shared project is open, local workspace undo, account/workspace switch, archive/recycle, portable export/restore and personal-task actions must not modify or serialize the shared state. If a feature is not available for a shared project, the UI should say so or not offer it there.

## 3. Actual second device (not set up here)

The loopback URL points back to whichever device opens it. A friend cannot use your loopback URL. For an actual two-device test, deploy the browser build and API together behind a privately reachable **HTTPS** hostname, provision real accounts through the intended operator process, and give access only to the people you want in that project. Verify the deployment's session, storage, and HTTPS settings and confirm that an unauthorized account cannot read the project before using real data. Do not reuse fictional test passwords or expose the local fixture database. No public deployment, tunnel, or second-device access is created by this walkthrough.

### Private two-device go/no-go checklist

Use an approved private HTTPS origin accessible to the two test devices, with access restricted before requests reach the app as well as TGOL's own per-project membership. Do not open or forward the local demo port. Serve the UI and API on the same origin for the first browser-to-browser trial; desktop-to-browser comes after. Run a **fresh fictional database** on persistent storage, not the operator's personal or live TGOL data. Assign one operator and record who may use the test endpoint and when it should shut down.

| Check                      | What must happen                                                                                                                                                         |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Separate devices and roles | An owner on device A and editor on device B use separate accounts. A third, authenticated non-member sees no project. No real passwords or data are reused in the trial. |
| Three ordinary edits       | Editor moves a task to Done, adds a subtask and comments. Owner sees all edits without a reload; check assignments and dates in normal project views on both devices.    |
| Network loss and conflict  | Disable network on device B for one edit. Neither device shows a false save. Reconnect and try two disjoint edits and then one overlapping edit.                         |
| Revocation                 | Revoke B while that device has the project open. Shared details disappear and a notice explains the return to the local workspace. The account cannot reopen it.         |
| Recovery                   | Restore a backup to a fresh database using the [operator procedure](server/README.md); verify acknowledged work, rejected old sessions, and no restored editor access.   |
| Shutdown                   | Disable the test endpoint when the agreed window ends. Keep test notes and remove any fixture accounts or data according to the approved retention plan.                 |

Do not mark the pilot ready until each row has an observed result from the real setup. Hosting, invites to real people, and test access beyond loopback are separate approvals.

## Installed Windows app

The personal Windows workspace stays local and offline. Shared Projects uses the separately configured server. The desktop WebView keeps its own trusted origin and sends personal saves only to its SQLite bridge. A localhost service started with `--windows` is for a fictional, same-PC trial; another device still needs a separately approved private HTTPS setup. The published portable Windows package does not bundle a shared server.

## Larger fictional projects

Run `node scripts/bench-shared-snapshot.mjs` to measure the pure data work and snapshot sizes at 50, 500 and 2,000 tasks without starting the app or reading a workspace. These are microbenchmarks, not startup measurements or guarantees. The packaged smoke separately uses real loopback requests to check unchanged polls and the 1 MiB request boundary. Share displays the size before upload; any one project still has to fit in that budget.

## Expected gaps when switching

| From / to                         | Expected behavior                                                                                                                                 |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Local → shared                    | Use the shared membership and server revision. Do not upload the personal workspace, timetable, preferences or personal backup.                   |
| Shared → local                    | Restore the original local project state and its edit history; shared undo must not enter the local history or save over a newer remote revision. |
| Shared → another shared project   | Close or resolve unsaved edits before switching; clear previous members, activity and access state. Reload the new project's own revision.        |
| Shared sign-out or revoked access | Stop edits and leave the old projection; it must not remain usable via Back, refresh, or stale actions.                                           |
| Shared disconnected               | Show offline/retry state. Do not silently become a local project using the same ID or report an unacknowledged edit as saved.                     |
