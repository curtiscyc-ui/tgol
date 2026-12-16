# TGOL shared-project local preview

Requires Node.js 24 with the built-in SQLite module. This default setup runs on your computer and is not deployed. Begin with separate fake accounts and a test project. No public signup, emails, tunnel or cloud service are configured. If you administer an approved hosted pilot, see the [private HTTPS and email setup](../docs/PRIVATE-SHARING.md).

From the preview folder, build the web UI with `npm run build`. Provision each local account, piping in a unique password at least 12 characters long. This PowerShell example avoids putting passwords on the command line:

```powershell
$db = Join-Path $env:LOCALAPPDATA 'TGOL Multiplayer Test\projects.sqlite'
$pw = Read-Host 'Password for synthetic owner' -MaskInput
$pw | node server/local-server.mjs account --db $db --email owner@example.test --name "Fixture Owner"
Remove-Variable pw

$pw = Read-Host 'Password for synthetic editor' -MaskInput
$pw | node server/local-server.mjs account --db $db --email editor@example.test --name "Fixture Editor"
Remove-Variable pw

node server/local-server.mjs serve --db $db --dist dist
```

Open http://127.0.0.1:4317 in a browser. Use separate profiles for the two accounts. The project owner can mint a time-limited, one-use invite for the exact account email and share the code privately. It does not email anyone. Reissuing an invite for the same project/email invalidates the earlier outstanding code. Invitees can edit the one project; owners control invites and removal. Removing a member invalidates access on the server immediately; the browser cannot revoke copies they already viewed. Shared project deletion is not implemented.

The test SQLite database contains account identities, scrypt password verifiers, hashed sessions/invites, and cleartext shared project records. Keep it private. Local task history, settings, files, school/grades, and other workspaces are not synced. The server accepts only the shared schema; stale saves return HTTP 409. Existing project/member metadata is server-controlled. There is no automatic file upload or offline write queue.

By default only loopback is reachable and there is no cross-origin API. The separate Windows client may require a deliberate server `--native-origin` flag for the exact WebView origin; the browser route is the standard setup. A non-loopback bind requires both `--host <address>` and `--allow-network`, and the server itself does not provide TLS. **Do not expose this prototype directly to the internet or via an unaudited tunnel.** Remote testing with real users needs a trusted HTTPS deployment, permission controls, backup and account recovery review first. Do not type real credentials into this local preview.

Tests: `node --test server/local-server.test.mjs`.

## Back up and review a separate restored copy

The desktop Backup screen covers only the personal workspace. Shared projects live in the service's own SQLite file. Use a private, access-controlled folder on a filesystem that supports hard links (for example, NTFS on Windows), not a shared or synced folder. Backups can contain project text, account emails and password verifiers. Keep them private and do not attach them in chat.

From this repository, supply the actual service database only when you intend to back it up. The paths below are for a disposable fixture:

```powershell
node server/shared-recovery.mjs backup --db 'C:\private\demo-projects.sqlite' --out 'C:\private\demo-backup.sqlite'
node server/shared-recovery.mjs restore-copy --db 'C:\private\demo-backup.sqlite' --out 'C:\private\demo-recovered.sqlite'
node server/local-server.mjs serve --db 'C:\private\demo-recovered.sqlite' --dist dist --host 127.0.0.1 --port 4318
```

- **Backup:** Creates a consistent snapshot with [SQLite VACUUM INTO](https://www.sqlite.org/lang_vacuum.html), including committed changes still in the write-ahead log. It checks the copied schema, integrity and projects before publishing. The current server will not serve a marked backup directly.
- **Restore-copy:** Creates a new server database only. It preserves project content and owners as of the backup, invalidates all saved sessions and pending invites, and drops editor access. Former editor assignments become unassigned (including subtasks), and their comment text is kept without the old author link. Owners sign in again and explicitly re-invite verified editors. Accounts created after the snapshot won't be in the backup.
- **Verify before switching traffic:** Sign in as the owner on the isolated instance. Check the recovered tasks, comments, dates and owner; confirm old access is gone. For a future live service, stop writes before any authorized cutover and retain the original database, its SQLite sidecars, the private backup and the previous app version. Do not combine old sidecars with the recovered file. Neither command switches service configuration or overwrites an existing file. Copy/recovery is local only; automatic off-site retention is not configured.
- **Schema upgrades:** The current service recognizes the exact legacy shared schema and marks it version 1 in a transaction. It refuses unrelated databases and versions it does not recognize. Back up before upgrading a real service. A failed upgrade should leave the prior file intact; keep the pre-upgrade backup and original server version to roll back, rather than editing the schema marker manually.

Verification: `node --test server/shared-recovery.test.mjs` exercises live-service backup, isolated recovery, stale grants, fresh invitations and schema rejection.

## Reset a password (local operator only)

The person who administers the service database can reset one existing account. Use its exact email and the explicit path to the existing service database. This command refuses backups, unrelated files, and legacy databases that have not been opened by the current server.

```powershell
$db = 'C:\private\demo-projects.sqlite'
$pw = Read-Host 'New password for the existing account' -MaskInput
try {
  $pw | node server/local-server.mjs reset-password --db $db --email editor@example.test
} finally {
  Remove-Variable pw
}
```

Use a fresh password of at least 12 characters and no more than 256 UTF-8 bytes. Do not put it on the command line or send it in chat. Once the command succeeds, this account must sign in again; its prior sessions are revoked. Its projects, member roles, and outstanding invitations are unchanged. This does not introduce self-service recovery, a network endpoint, or an email workflow.
