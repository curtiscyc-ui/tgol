# Run TGOL on a Mac

Follow these steps to build and open TGOL on your Mac.

## Quick start

1. Use macOS 13 (Ventura) or later on either Apple silicon or Intel. Install [Node.js 24](https://nodejs.org/en/download).
2. From the GitHub repo, choose **Code → Download ZIP** and unzip it, or clone the repository with Git.
3. Open Terminal in the extracted or cloned folder and run:

```sh
npm ci
npm run build
npm run desktop
```

Stay online through the first `npm run desktop`. The `npm ci` step installs the locked dependencies, but Electron may download its runtime on first launch. Once the desktop window opens, your personal workspace works offline. No browser is required.

## Bring over a Windows workspace

On Windows, use **Settings → Backup & restore → Download backup**. On Mac, choose **Settings → Backup & restore → Preview a backup to restore**. Try a fictional workspace first. Restoring replaces the current personal workspace on the Mac; the app won’t migrate your Windows data automatically.

Portable backups can include personal task attachments and timetable data. Treat them like private documents. Old filename-only records still don’t contain actual files. Profile photos stay on the original device.

## Preview status

The first beta is an offline personal planner. Multiplayer is planned for a future update and isn't included in the beta. The release workflow tests packaged builds on Apple silicon and Intel. The Mac ZIPs are not notarized.

Developers testing the separate, opt-in collaboration preview can follow the [Shared Projects testing guide](SHARED-TESTING.md).
