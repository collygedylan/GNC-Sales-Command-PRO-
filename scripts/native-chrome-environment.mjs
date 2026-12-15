import {existsSync} from 'node:fs';
import {join} from 'node:path';

/** @param {object} env Signed runner environment.
 * @param {string} platform Host OS. @param {string} arch Node architecture.
 * @param {Function} installed Executable probe.
 * @returns {object} Prefer system Chrome over the emulated x64 Playwright browser on Windows ARM. */
export function nativeChromeEnvironment(env,platform=process.platform,arch=process.arch,installed=existsSync) {
  if (platform!=='win32' || arch!=='arm64' || env.AGMETRIC_CHROMIUM_EXECUTABLE) return env;
  if (env.AGMETRIC_USE_DOCKER_CHROMIUM==='1' || env.AGMETRIC_LOCAL_DOCKER_CHROMIUM==='1') return env;
  const roots=[env.ProgramFiles,env.LOCALAPPDATA].filter(Boolean);
  const file=roots.map(base=>join(base,'Google','Chrome','Application','chrome.exe')).find(path=>installed(path));
  return file ? {...env,AGMETRIC_CHROMIUM_EXECUTABLE:file} : env;
}
