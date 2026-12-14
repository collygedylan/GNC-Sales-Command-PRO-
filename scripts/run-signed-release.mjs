import {spawnSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const audit = 'tests/agmetric-all-views-ui-lock.browser.mjs';
const root = fileURLToPath(new URL('../', import.meta.url));
const source = existsSync(resolve(root, audit)) ? root : process.env.AGMETRIC_QA_ROOT;
if (!source || !existsSync(resolve(source, audit))) {
  throw new Error('Set AGMETRIC_QA_ROOT to the trusted AgMetric engineering checkout for signed Chromium.');
}
if (!/^[a-f0-9]{40}$/.test(process.env.AGMETRIC_PREVIOUS_ENGINE || '')) {
  throw new Error('Set AGMETRIC_PREVIOUS_ENGINE to the prior engine commit for affected view coverage.');
}
const result = spawnSync(process.execPath, [audit], {cwd: source, stdio: 'inherit'});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
