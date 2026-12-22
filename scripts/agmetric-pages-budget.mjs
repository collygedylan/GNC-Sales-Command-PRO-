import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const ceiling = {files:71,requests:15,cssBytes:2275874};
const run = promisify(execFile);

export function checkPagesBudget(release,manifest) {
  const [major,minor,patch] = release.version.split('.').map(Number);
  if (minor===0 || (minor===1 && patch<229)) return;
  const budget = release.pagesBudget;
  const historical = major===3 && minor===1 && patch<258;
  const limits = historical ? ceiling : {...ceiling,files:69,requests:14};
  for (const [name,max] of Object.entries(limits)) {
    const value = budget?.[name];
    if (!Number.isSafeInteger(value) || value<=0 || value>max) throw Error('Pages budget exceeded or missing: '+name);
  }
  if (!manifest) return;
  const styles = manifest.files.filter(file=>file.path.endsWith('.css'));
  const cssBytes = styles.reduce((sum,file)=>sum+file.bytes,0);
  if (manifest.files.length!==budget.files || cssBytes!==budget.cssBytes ||
      !styles.some(file=>file.path==='assets/app-styles.css' && file.bytes<=2257974))
    throw Error('Pages budget differs from sealed bytes');
}

// Measure once during full qualification. The normal hook checks the authenticated
// proof and the exact seal, so a cold browser is outside the 50 ms comparison.
export async function verifyBootReceipt(engine,pages,release) {
  const script = fileURLToPath(new URL('./measure-pages-boot.mjs',import.meta.url));
  const mount = (source,target)=>['--mount','type=bind,source='+source+',target='+target+',readonly'];
  const args = ['--context','desktop-linux','run','--rm','--pull=never','--init','--network','none',
    '--shm-size=768m',...mount(join(engine,'node_modules'),'/task/node_modules'),
    ...mount(script,'/task/probe.mjs'),...mount(pages,'/sealed'),'-w','/task',
    'mcr.microsoft.com/playwright:v1.62.1-noble','node','probe.mjs'];
  const {stdout} = await run('docker',args,{windowsHide:true,timeout:30000});
  const receipt = JSON.parse(stdout);
  if (receipt.commit!==release.engineSourceCommit || receipt.version!==release.version ||
      receipt.resources.length!==release.pagesBudget.requests) throw Error('Cold boot receipt mismatch');
  process.stdout.write(stdout);
}
