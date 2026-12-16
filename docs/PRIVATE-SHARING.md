# Private Shared Projects pilot

These are operator instructions, not a deployed service. The desktop build does not include a server, email account, or public signup. With no managed service configured, personal projects still work offline; the manual local demo is in [Shared Projects testing](../SHARED-TESTING.md). Don't ship a fake default address or use a public tunnel to expose the local demo.

## Configure a pilot together

Choose one approved HTTPS origin to serve both the invite landing page and the Shared Projects API. Give only the intended test devices access. Use a trusted TLS certificate on both devices; don't work around a certificate warning. Keep the Node.js 24 service on loopback behind the private HTTPS ingress:

```sh
node server/local-server.mjs serve --host 127.0.0.1 --port 4317 --db /private/tgol-pilot/projects.sqlite --dist dist --native-origin
```

Use a real, access-controlled persistent directory in place of the example path, outside the static web directory. Run a single service instance against its own database on local storage that supports SQLite locking and hard links. Don't use a temporary runtime disk, a file-sync folder, a personal desktop database, or a database shared by independent service instances. Provision the initial owner with the [account command](../server/README.md), not a public registration form. The database stores shared project content, account details and security material. Treat backups the same way. See [backup and operator recovery](../server/README.md#back-up-and-review-a-separate-restored-copy).

Enable `--native-origin` only for a desktop pilot. It permits the exact Windows WebView and macOS Electron app origins. The ingress must preserve native-origin preflights and the `Authorization` header without logging credentials or request bodies, and must not broaden the CORS policy. A browser-only login splash or interactive proxy challenge won't necessarily work in the desktop app. Verify the actual desktop networking path before promoting. Network restriction and CORS do not replace TGOL sign-in or per-project membership checks. Sign-in and invited account creation share a limit of 30 unsuccessful attempts per socket address per 10 minutes. Behind one proxy, clients share that budget; the app deliberately does not trust forwarded identity headers. Set per-client limits at the trusted ingress and start with a small private pilot.

| Setting | Where it goes | Purpose |
| --- | --- | --- |
| `VITE_TGOL_SHARED_SERVICE_URL` | Trusted release build environment; rebuild web assets | The approved HTTPS Shared Projects origin, with no path, credentials, query or fragment. This is bundled and public to anyone with the app. It's not a secret. |
| `TGOL_INVITE_BASE_URL` | Shared service environment | The trusted HTTPS app origin used for emailed invite links. Use the same origin as above for this setup. |
| `TGOL_INVITE_WEBHOOK_URL` | Shared service environment | Approved HTTPS endpoint for your own mail integration. Configure the integration separately; nothing here creates a provider account or sends mail by itself. |
| `TGOL_INVITE_WEBHOOK_TOKEN` | Shared service's private secret configuration | Bearer token that authenticates the mail webhook request. Never put this token in Vite variables, Git, app packages, email text, URLs or logs. |

Set all three mail settings together or leave all three unset. Only a trusted release build should supply a managed origin. An emailed link does not grant permission to change where a desktop client sends sign-in credentials. If you change the configured origin, rebuild the desktop packages; don't redirect a bundled service to a different origin.

For a hosted candidate, pass the non-secret `VITE_TGOL_SHARED_SERVICE_URL` to the actual build subprocess: the Windows release gate invokes its own Vite build, and macOS packaging copies the `dist` created on each runner. A Mac workflow run without that environment configured is a non-hosted package test. Prefer a new isolated release candidate over modifying an already staged ZIP.

## Mail behavior

The webhook receives an HTTPS POST with a bearer token and JSON fields `to`, `subject`, `text`, `url` and `expiresAt`. Its 2xx response confirms it accepted the mail request, not inbox delivery. Don't label it “delivered.” The service rejects webhook redirects and times out the call after seven seconds. Protect the URL like a password: use an approved sender, authorize the intended recipients and keep invite links out of access logs, analytics, tracking redirects and support transcripts. Send the original URL unchanged, including the `#invite=` fragment.

Invite links expire after 72 hours and can only be used once. For a new invited address, account creation occurs on redemption; it is not open registration. An existing account signs in and accepts using the intended email. An owner can cancel or reissue an invite. When a replacement is accepted by the webhook and remains pending, TGOL activates its link and retires the old one. If the invite was cancelled or the recipient already joined while the webhook was pending, the delivered link will not work. If the webhook rejects the replacement, the old invitation remains valid unless already expired or cancelled. Don't resend blindly. The service permits 12 email attempts per owner per hour and four concurrent sends. In local QA, use synthetic addresses and the injected test transport; it records messages for assertions without contacting a mail provider or inbox. With no mail transport, use the manual copy-code workflow for accounts already provisioned on the service.

## Release checks

1. Test from the same reviewed commit you intend to package. First use a disposable database and synthetic owner, teammate and outsider. Run the service test suite. Confirm invites cannot be accepted by the wrong signed-in account, after revocation, twice, or past expiry. Verify one successful capture in the test transport and one simulated failure; neither is proof of email delivery.
2. For an authorized private HTTPS trial, set the approved origin in the build environment **before** producing the native packages. Rebuild; don't hand-edit `dist` or replace one file in a previously verified ZIP. On Windows x64, use **Shared Projects → Paste invitation link** with the original HTTPS link; there should be no server address to enter. The portable build does not register a Windows protocol handler. On macOS, test both Apple silicon and Intel packages and the browser landing page's **Open in TGOL for Mac** handoff to the installed app; if the OS cannot open it, use the same paste fallback. You can also accept in the browser, then sign in to Shared Projects in the desktop app with the same account. Beta package signing/notarization status is independent of service TLS.
3. Test on two devices with a third authorized test account that is not a project member. Verify project access, task assignment, a Board change and dates in Calendar/Timeline; then remove the teammate and verify access stops. Verify an offline personal project also works and isn't uploaded. Check that failed or unconfigured email is clearly reported without changing the personal workspace.
4. Actual inbox delivery is a separate approved test: configure the sender and transport on a private pilot, send only to a verified test recipient, confirm receipt and then redeem the exact link from the supported app. Do not use real group data or recipients until that test passes. A successful local smoke or webhook acknowledgement is not enough.

## Promote or roll back

Record the reviewed commit, artifact hashes and service origin. Keep the current desktop packages, service revision and settings (without copying secrets into the record). Before changing the service, take a verified backup and test recovery on an isolated copy; stop writes before any approved database cutover. Roll back the app and service separately. Do not point an older service at an incompatible newer database; use the approved recovery copy. Restore-copy revokes old sessions and invites and drops editor access, so verify owners and re-invite authorized collaborators. Stop the pilot when its approved window closes and retain or remove pilot data only as agreed.
