import {execFileSync} from 'node:child_process';
import {mkdtempSync, rmSync} from 'node:fs';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';

const require = createRequire(import.meta.url);

export function runElectronFixture(fixture: string, args: string[] = []) {
  const profile = mkdtempSync(join(tmpdir(), 'peek-electron-'));
  const env = {...process.env};
  delete env.ELECTRON_RUN_AS_NODE;
  try {
    return execFileSync(require('electron'), [resolve(fixture), ...args, `--user-data-dir=${profile}`], {
      encoding: 'utf8', windowsHide: true, timeout: 15_000, env,
    });
  } finally {
    rmSync(profile, {recursive: true, force: true, maxRetries: 5});
  }
}
