import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {readFile,realpath} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {clearForeignGitEnvironment} from './source-git-environment.mjs';

const run=promisify(execFile);
const releasePath='deployments/agmetric-production.json';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const oid=value=>/^[0-9a-f]{40}$/.test(value);
function command(cwd) {
  const env={...process.env};
  clearForeignGitEnvironment(env);
  return {cwd,env,windowsHide:true,maxBuffer:8*1024*1024};
}

export async function readProductionRelease(sourceRoot=root) {
  const data=await readFile(path.join(sourceRoot,releasePath),'utf8').catch(error=>{
    if(error.code!=='ENOENT') throw error;
    return null;
  });
  if(data===null) return null;
  const release=JSON.parse(data);
  if(release.host!=='agmetricapp.com' || release.project!=='kzrnyjsosryejjejliii' ||
      release.api!=='prod-app-api' || !oid(release.engineCommit) || !oid(release.pagesTree) ||
      !/^[a-f0-9]{64}$/.test(release.sealSha256) || !/^3\.\d+\.\d+$/.test(release.version))
    throw Error('Invalid production handoff receipt');
  return release;
}

export function checkProductionBinding(release,tree,seal,version,cname) {
  const meta=JSON.parse(seal);
  if(tree!==release.pagesTree || sha(seal)!==release.sealSha256 || meta.commit!==release.engineCommit ||
    meta.schemaVersion!=='gnc-release-artifact-v1' || !meta.sourceInputs?.sha256 || meta.release!=='AgData v'+release.version ||
    version.commit!==release.engineCommit || version.version!==release.version || cname.trim()!==release.host)
    throw Error('Published tree, source revision, release seal or hostname differs from the qualified candidate');
}

async function git(cwd,...args) {
  return (await run('git',args,command(cwd))).stdout.trimEnd();
}

// Hosted checks inspect the committed Git tree. The workstation checks the proposed Pages
// index and also runs the producer's complete mandatory source-to-artifact regression lock.
export async function verifyCommittedProduction(release,repo,ref) {
  if(!oid(ref)) throw Error('Exact Pages commit required');
  const [tree,seal,version,cname]=await Promise.all([
    git(repo,'rev-parse',ref+'^{tree}'),
    run('git',['show',ref+':release-manifest.json'],command(repo)).then(r=>r.stdout),
    git(repo,'show',ref+':version.json'),git(repo,'show',ref+':CNAME')
  ]);
  checkProductionBinding(release,tree,seal,JSON.parse(version),cname);
}

export async function verifyStagedProduction(sourceRoot,pages,release) {
  const pagesRoot=await realpath(await git(pages,'rev-parse','--show-toplevel'));
  if(pagesRoot!==await realpath(pages)) throw Error('A dedicated Pages checkout is required');
  const [tree,seal,version,cname]=await Promise.all([
    git(pages,'write-tree'),readFile(path.join(pages,'release-manifest.json')),
    readFile(path.join(pages,'version.json'),'utf8'),readFile(path.join(pages,'CNAME'),'utf8'),
    git(pages,'diff','--quiet','--')
  ]);
  checkProductionBinding(release,tree,seal,JSON.parse(version),cname);
  const common=await git(sourceRoot,'rev-parse','--path-format=absolute','--git-common-dir');
  const engine=await realpath(process.env.AGMETRIC_RELEASE_SOURCE || path.resolve(common,'../../worktrees/prod-app-phase2'));
  if(await git(engine,'rev-parse','HEAD')!==release.engineCommit) throw Error('Qualified engine checkout mismatch');
  await git(engine,'diff','--quiet','HEAD','--','scripts','assets','src','package.json','version.json');
  const proof=await run(process.execPath,['scripts/fast-regression-lock.mjs','--artifact-root',pages],command(engine));
  if(!proof.stdout.includes('FAST REGRESSION LOCK PASS')) throw Error('Producer regression lock did not confirm the staged artifact');
}

if(process.argv[1] && fileURLToPath(import.meta.url)===path.resolve(process.argv[1])) {
  const release=await readProductionRelease();
  if(!release) throw Error('Production handoff receipt missing');
  await verifyCommittedProduction(release,root,process.argv[2]);
  process.stdout.write('Verified sealed AgMetric Pages tree and producing source revision\n');
}
