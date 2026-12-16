import console from 'node:console';
import process from 'node:process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import { createLocalServer, openDatabase, provisionUser } from '../server/local-server.mjs';

const HOST = '127.0.0.1';
const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const demoNames = ['Alice', 'Bob', 'Casey'];

export async function startSharedDemo({ allowNative = false } = {}) {
  if (Number(process.versions.node.split('.')[0]) < 24) throw new Error('Use Node.js 24 or newer.');
  if (!(await stat(join(dist, 'index.html')).catch(() => null))?.isFile()) throw new Error('Build the preview first with npm run build.');

  const directory = await mkdtemp(join(tmpdir(), 'tgol-shared-demo-'));
  const databasePath = join(directory, 'projects.sqlite');
  const db = openDatabase(databasePath);
  try {
    const accounts = [];
    for (const name of demoNames) {
      const account = { name: 'Fixture ' + name, email: name.toLowerCase() + '@example.test', password: randomBytes(24).toString('base64url') };
      await provisionUser(db, account);
      accounts.push(account);
    }
    const server = createLocalServer({ db, dist, allowNative });
    server.once('close', () => db.close());
    const ready = once(server, 'listening');
    server.listen(0, HOST);
    await ready;
    return { server, url: 'http://' + HOST + ':' + server.address().port, accounts, databasePath };
  } catch (error) {
    db.close();
    throw error;
  }
}

async function main() {
  if (!process.stdout.isTTY) throw new Error('Run this demo in your own terminal so the fictional passwords are not redirected or logged.');
  if (process.argv.length > 3 || (process.argv[2] && !['--windows', '--desktop'].includes(process.argv[2])))
    throw new Error('Use the optional --desktop flag for a native client.');
  const { server, url, accounts, databasePath } = await startSharedDemo({ allowNative: !!process.argv[2] });
  const stop = () => server.close();
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  console.log('TGOL disposable local demo: ' + url);
  console.log(
    process.argv[2]
      ? 'In TGOL, open Shared Projects and paste the URL above into Server URL. Keep this terminal open.'
      : 'Open the URL manually in three separate browser profiles. Keep this terminal open.',
  );
  console.log('Test database (not your installed workspace): ' + databasePath);
  for (const { name, email, password } of accounts) console.log(name + '  ' + email + '  ' + password);
  console.log('Passwords are fresh for this run only. Press Ctrl+C to stop this local test server.');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    console.error(error.message || 'Could not start the local demo.');
    process.exitCode = 1;
  });
}
