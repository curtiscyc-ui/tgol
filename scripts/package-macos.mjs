// Local beta packaging. Requires matching-architecture macOS and Node 24.
// Electron runtime source: https://github.com/electron/electron/releases/tag/v45.7.0
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import console from 'node:console';
import { createReadStream, createWriteStream, readFileSync } from 'node:fs';
import { copyFile, cp, lstat, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import process from 'node:process';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath, URL } from 'node:url';
import handoff from '../desktop/invite-link.cjs';

const electron = '45.7.0';
const runtimeDigests = {
  arm64: '6ccded869a1211225ae94258a0988429fe02aedbdafd979e09fb91c9445a01b3',
  x64: '1c1610dd4f2176690ad8b89a4db62f1beef155c05db372bd5c5c4493f5bc3091',
};
const root = fileURLToPath(new URL('../', import.meta.url));
const title = 'The Game of Life';
const iconFile = 'TGOL.icns';
const iconSource = join(root, 'native', 'macos', iconFile);
const desktopFiles = ['main.cjs', 'preload.cjs', 'storage.cjs', 'invite-link.cjs'];
const inviteScheme = handoff.INVITE_SCHEME;
const sharingFixture = process.env.VITE_TGOL_ENABLE_SHARING === 'true';
const notices = ['Upstream-LICENSE.txt', 'Lucide-LICENSE.txt'];

function run(binary, args, { capture = false } = {}) {
  const result = spawnSync(binary, args, { encoding: 'utf8', stdio: capture ? ['ignore', 'pipe', 'inherit'] : 'inherit' });
  if (result.error || result.status !== 0) throw new Error(binary + ' failed: ' + (result.error?.message || result.status));
  return result.stdout?.trim();
}

async function sha256(file) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

async function assertPlainTree(path) {
  const info = await lstat(path);
  if (info.isDirectory()) {
    for (const entry of await readdir(path)) await assertPlainTree(join(path, entry));
  } else if (!info.isFile()) {
    throw new Error('Packaging input must be a regular file or directory: ' + path);
  }
}

function checkApp(app, arch) {
  const executable = join(app, 'Contents/MacOS/Electron');
  const architectures = run('/usr/bin/lipo', ['-archs', executable], { capture: true });
  if (architectures !== (arch === 'x64' ? 'x86_64' : 'arm64')) throw new Error('Packaged executable has the wrong architecture: ' + architectures);
  const plist = join(app, 'Contents', 'Info.plist');
  const icon = run('/usr/bin/plutil', ['-extract', 'CFBundleIconFile', 'raw', '-o', '-', plist], { capture: true });
  if (icon !== iconFile || !readFileSync(join(app, 'Contents', 'Resources', iconFile)).equals(readFileSync(iconSource)))
    throw new Error('Packaged TGOL icon is missing or incorrect.');
  if (sharingFixture) {
    const scheme = run('/usr/bin/plutil', ['-extract', 'CFBundleURLTypes.0.CFBundleURLSchemes.0', 'raw', '-o', '-', plist], { capture: true });
    if (scheme !== inviteScheme) throw new Error('Sharing fixture app is missing the invite link scheme.');
  } else {
    const schemes = spawnSync('/usr/bin/plutil', ['-extract', 'CFBundleURLTypes', 'xml1', '-o', '-', plist]);
    if (schemes.error || schemes.status !== 1) throw new Error('Personal-only app must not advertise a URL handler.');
  }
  run('/usr/bin/codesign', ['--verify', '--strict', '--deep', '--verbose=2', app]);
}

async function main() {
  if (process.platform !== 'darwin' || Number(process.versions.node.split('.')[0]) !== 24)
    throw new Error('Mac packaging requires Node.js 24 on a macOS runner. No archive was made.');
  if (process.env.VITE_TGOL_SHARED_SERVICE_URL) throw new Error('This beta packager does not accept a managed sharing service.');
  const [arch, requestedOutput] = process.argv.slice(2);
  if (!Object.hasOwn(runtimeDigests, arch) || process.arch !== arch || !requestedOutput || process.argv.length !== 4)
    throw new Error('Usage: node scripts/package-macos.mjs <matching arm64|x64> <new output directory>');
  const output = resolve(requestedOutput);
  const stage = await mkdtemp(join(tmpdir(), 'tgol-macos-package-'));
  try {
    const asset = 'electron-v' + electron + '-darwin-' + arch + '.zip';
    const download = join(stage, asset);
    const url = 'https://github.com/electron/electron/releases/download/v' + electron + '/' + asset;
    const response = await globalThis.fetch(url, { signal: globalThis.AbortSignal.timeout(180000) });
    if (!response.ok || !response.body) throw new Error('Electron runtime download failed: HTTP ' + response.status);
    await pipeline(response.body, createWriteStream(download, { flags: 'wx' }));
    if ((await sha256(download)) !== runtimeDigests[arch]) throw new Error('Official Electron download did not match the pinned SHA-256.');
    run('/usr/bin/ditto', ['-x', '-k', download, join(stage, 'runtime')]);
    const runtime = join(stage, 'runtime');
    const app = join(runtime, 'Electron.app');
    const resources = join(app, 'Contents', 'Resources');
    const plist = join(app, 'Contents', 'Info.plist');
    await copyFile(iconSource, join(resources, iconFile));
    for (const [key, value] of Object.entries({
      CFBundleIconFile: iconFile,
      CFBundleName: title,
      CFBundleDisplayName: title,
      CFBundleIdentifier: 'io.tgol.privatealpha',
    }))
      run('/usr/bin/plutil', ['-replace', key, '-string', value, plist]);
    if (sharingFixture)
      run('/usr/bin/plutil', [
        '-insert',
        'CFBundleURLTypes',
        '-json',
        JSON.stringify([{ CFBundleTypeRole: 'Viewer', CFBundleURLName: 'io.tgol.privatealpha.join', CFBundleURLSchemes: [inviteScheme] }]),
        plist,
      ]);
    const source = join(resources, 'app');
    await mkdir(join(source, 'desktop'), { recursive: true });
    await writeFile(
      join(source, 'package.json'),
      JSON.stringify({
        name: 'tgol-desktop',
        version: JSON.parse(await readFile(join(root, 'package.json'), 'utf8')).version,
        private: true,
        main: 'desktop/main.cjs',
      }),
    );
    await assertPlainTree(join(root, 'dist'));
    for (const name of ['index.html']) if (!(await lstat(join(root, 'dist', name))).isFile()) throw new Error('Build dist first using npm run build.');
    await cp(join(root, 'dist'), join(source, 'dist'), { recursive: true });
    for (const file of desktopFiles) {
      const input = join(root, 'desktop', file);
      if (!(await lstat(input)).isFile()) throw new Error('Missing desktop entry or helper: ' + file);
      await copyFile(input, join(source, 'desktop', file));
    }
    const licenseDir = join(resources, 'licenses');
    await mkdir(licenseDir);
    for (const file of notices) await copyFile(join(root, file), join(licenseDir, file));
    await copyFile(join(runtime, 'LICENSE'), join(licenseDir, 'Electron-LICENSE.txt'));
    await copyFile(join(runtime, 'LICENSES.chromium.html'), join(licenseDir, 'Chromium-LICENSES.html'));
    // Re-seal the modified app locally. Ad-hoc only: no Developer ID, identity or notarization.
    run('/usr/bin/codesign', ['--force', '--deep', '--sign', '-', app]);
    checkApp(app, arch);
    const bundle = join(stage, title + '.app');
    run('/usr/bin/ditto', [app, bundle]);
    const zipName = 'TGOL-macOS-' + arch + '-beta.zip';
    const tempZip = join(stage, zipName);
    run('/usr/bin/ditto', ['-c', '-k', '--sequesterRsrc', '--keepParent', bundle, tempZip]);
    const checked = join(stage, 'verified');
    run('/usr/bin/ditto', ['-x', '-k', tempZip, checked]);
    checkApp(join(checked, title + '.app'), arch);
    const digest = await sha256(tempZip);
    // No merge or overwrite with a prior package. Final output appears only after verification.
    await mkdir(output);
    await copyFile(tempZip, join(output, zipName));
    await writeFile(join(output, 'SHA256SUMS.txt'), digest + '  ' + zipName + '\n', { flag: 'wx' });
    console.log('Beta archive ready (ad-hoc only, not notarized): ' + join(output, zipName));
  } finally {
    // stage comes directly from mkdtemp and no user-supplied paths are removed.
    await rm(stage, { recursive: true, force: true });
  }
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
