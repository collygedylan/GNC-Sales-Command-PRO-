import {nativeChromeEnvironment} from './native-chrome-environment.mjs';
import {createHash,createHmac,randomBytes,timingSafeEqual} from 'node:crypto';
import {execFile} from 'node:child_process';
import {mkdir,readFile,realpath,writeFile} from 'node:fs/promises';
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
  return parseProductionRelease(data);
}

export function parseProductionRelease(data) {
  const release=JSON.parse(data);
  const source=release.engineSourceCommit ?? release.engineCommit;
  if(release.host!=='agmetricapp.com' || release.project!=='kzrnyjsosryejjejliii' ||
      release.api!=='prod-app-api' || !oid(source) || !oid(release.pagesTree) ||
      (release.engineCommit !== undefined && release.engineCommit !== source) ||
      (release.qualificationCommit !== undefined && !oid(release.qualificationCommit)) ||
      !/^[a-f0-9]{64}$/.test(release.sealSha256) || !/^3\.\d+\.\d+$/.test(release.version))
    throw Error('Invalid production handoff receipt');
  return {...release,engineSourceCommit:source};
}

export function checkProductionBinding(release,tree,seal,version,cname) {
  const meta=JSON.parse(seal);
  if(tree!==release.pagesTree || sha(seal)!==release.sealSha256 || meta.commit!==release.engineSourceCommit ||
    meta.schemaVersion!=='gnc-release-artifact-v1' || !meta.sourceInputs?.sha256 || meta.release!=='AgData v'+release.version ||
    version.commit!==release.engineSourceCommit || version.version!==release.version || cname.trim()!==release.host ||
    (release.release !== undefined && version.release!==release.release))
    throw Error('Published tree, source revision, release seal or hostname differs from the qualified candidate');
}

async function git(cwd,...args) {
  return (await run('git',args,command(cwd))).stdout.trimEnd();
}

// Hosted checks inspect the committed Git tree. Local preflight qualifies the staged tree with the producer's full regression lock.
export async function verifyCommittedProduction(release,repo,ref) {
  if(!oid(ref)) throw Error('Exact Pages commit required');
  const [tree,seal,version,cname]=await Promise.all([
    git(repo,'rev-parse',ref+'^{tree}'),
    run('git',['show',ref+':release-manifest.json'],command(repo)).then(r=>r.stdout),
    git(repo,'show',ref+':version.json'),git(repo,'show',ref+':CNAME')
  ]);
  checkProductionBinding(release,tree,seal,JSON.parse(version),cname);
}

async function readStagedBinding(pages,release) {
  const pagesRoot=await realpath(await git(pages,'rev-parse','--show-toplevel'));
  if(pagesRoot!==await realpath(pages)) throw Error('A dedicated Pages checkout is required');
  const [tree,seal,version,cname,gitDir,head]=await Promise.all([
    git(pages,'write-tree'),readFile(path.join(pages,'release-manifest.json')),
    readFile(path.join(pages,'version.json'),'utf8'),readFile(path.join(pages,'CNAME'),'utf8'),
    git(pages,'rev-parse','--absolute-git-dir'),git(pages,'rev-parse','HEAD'),
    git(pages,'diff','--quiet','--')
  ]);
  checkProductionBinding(release,tree,seal,JSON.parse(version),cname);
  return {tree,seal,gitDir,head};
}

async function producingCheckout(sourceRoot,release) {
  const common=await git(sourceRoot,'rev-parse','--path-format=absolute','--git-common-dir');
  const engine=await realpath(process.env.AGMETRIC_RELEASE_SOURCE || path.resolve(common,'../../worktrees/prod-app-phase2'));
  const checkout=release.qualificationCommit ?? release.engineSourceCommit;
  if(await git(engine,'rev-parse','HEAD^{commit}')!==checkout) throw Error('Qualified engine checkout mismatch');
  const dirty=await git(engine,'status','--porcelain','--untracked-files=all');
  if(dirty) throw Error('Qualified engine checkout has uncommitted inputs');
  if(checkout!==release.engineSourceCommit) await verifyTestOnlyQualification(engine,release.engineSourceCommit,checkout);
  return engine;
}

async function sealedProducerCheckout(engine,release) {
  if(!release.qualificationCommit || release.qualificationCommit===release.engineSourceCommit) return engine;
  const producer=await realpath(process.env.AGMETRIC_SEALED_SOURCE || '');
  const revision=await git(producer,'rev-parse','HEAD^{commit}');
  if(revision!==release.engineSourceCommit || await git(producer,'status','--porcelain','--untracked-files=all')) {
    throw Error('Exact clean sealed producer checkout is required');
  }
  return producer;
}

export async function verifyTestOnlyQualification(engine,source,checkout) {
  if(!oid(source) || !oid(checkout)) throw Error('Exact source and qualification commits are required');
  await git(engine,'merge-base','--is-ancestor',source,checkout);
  const paths=await git(engine,'diff','--no-renames','--name-only','-z',source,checkout,'--');
  const files=paths.split('\0').filter(Boolean);
  if(!files.length || files.some(file=>!file.startsWith('tests/'))) throw Error('Qualification must change only tests');
}

async function verifySealFiles(pages,tree,seal) {
  const indexed=await git(pages,'ls-tree','-r','-z',tree);
  const entries=new Map(indexed.split('\0').filter(Boolean).map(entry => {
    const tab=entry.indexOf('\t');
    return [entry.slice(tab+1),entry.slice(0,tab)];
  }));
  const manifest=JSON.parse(seal);
  if(entries.size!==manifest.files.length+1) throw Error('Pages index and seal have different membership');
  for(const file of manifest.files) {
    const mode=entries.get(file.path);
    if(file.path==='release-manifest.json' || !mode?.startsWith('100')) throw Error('Unsealed or invalid Pages file');
    entries.delete(file.path);
    const bytes=await readFile(path.join(pages,file.path));
    if(bytes.length!==file.bytes || sha(bytes)!==file.sha256) throw Error('Sealed Pages file differs: '+file.path);
  }
  if(entries.size!==1 || !entries.get('release-manifest.json')?.startsWith('100')) throw Error('Missing staged Pages seal');
}

const proofMac=(key,identity)=>createHmac('sha256',key).update(identity).digest();
const proofFile='agmetric-pages-proof.json';

async function pagesProofIdentity(engine,producer,binding,release) {
  const guard=await readFile(fileURLToPath(import.meta.url));
  return JSON.stringify({engine,producer,release,head:binding.head,gitDir:binding.gitDir,guard:sha(guard)});
}

async function pagesProofKey(gitDir,create=false) {
  const file=path.join(gitDir,'agmetric-pages-proof-key');
  if(create) {
    await mkdir(gitDir,{recursive:true});
    await writeFile(file,randomBytes(32),{flag:'wx',mode:0o600}).catch(error=>{
      if(error.code!=='EEXIST') throw error;
    });
  }
  return readFile(file);
}

export function assertPagesProof(key,identity,proof) {
  const supplied=Buffer.from(proof.mac || '', 'hex');
  const expected=proofMac(key,identity);
  if(supplied.length!==expected.length || !timingSafeEqual(supplied,expected)) {
    throw Error('Pages qualification proof is stale or altered');
  }
}

export async function verifyStagedProduction(sourceRoot,pages,release) {
  const [binding,engine]=await Promise.all([readStagedBinding(pages,release),producingCheckout(sourceRoot,release)]);
  const producer=await sealedProducerCheckout(engine,release);
  const identity=await pagesProofIdentity(engine,producer,binding,release);
  const [key,raw]=await Promise.all([
    pagesProofKey(binding.gitDir),readFile(path.join(binding.gitDir,proofFile),'utf8'),
  ]).catch(error=>{
    if(error.code!=='ENOENT') throw error;
    throw Error('Pages qualification proof is missing. Run verify-agmetric-promotion.mjs --prepare-pages-proof first.');
  });
  assertPagesProof(key,identity,JSON.parse(raw));
}

async function preparePagesProof(sourceRoot,pages,release) {
  const [binding,engine]=await Promise.all([readStagedBinding(pages,release),producingCheckout(sourceRoot,release)]);
  const producer=await sealedProducerCheckout(engine,release);
  const identity=await pagesProofIdentity(engine,producer,binding,release);
  await verifySealFiles(pages,binding.tree,binding.seal);
  const source=await run(process.execPath,['scripts/fast-regression-lock.mjs'],command(producer));
  const artifact=await run(process.execPath,['scripts/fast-regression-lock.mjs','--pages-artifact-only',pages],command(producer));
  if(!source.stdout.includes('FAST REGRESSION LOCK PASS') || !artifact.stdout.includes('FAST REGRESSION LOCK PASS')) {
    throw Error('Producer regression locks did not confirm source and staged artifact');
  }
  const browser=command(engine);
  browser.env.AGMETRIC_GEOMETRY_SITE=await realpath(pages);
  delete browser.env.AGMETRIC_GEOMETRY_REVISION;
  if(!oid(release.rollbackMainCommit)) throw Error('Exact prior public release commit required');
  const rollback=await git(sourceRoot,'show',release.rollbackMainCommit+':'+releasePath);
  browser.env.AGMETRIC_PREVIOUS_ENGINE=parseProductionRelease(rollback).engineSourceCommit;
  await runBlockingBrowserGate(browser);
  await verifySealFiles(pages,binding.tree,binding.seal);
  const after=await readStagedBinding(pages,release);
  const confirmedEngine=await producingCheckout(sourceRoot,release);
  const confirmedProducer=await sealedProducerCheckout(confirmedEngine,release);
  if(await pagesProofIdentity(confirmedEngine,confirmedProducer,after,release)!==identity) throw Error('Pages inputs changed during qualification');
  const key=await pagesProofKey(binding.gitDir,true);
  await writeFile(path.join(binding.gitDir,proofFile),JSON.stringify({mac:proofMac(key,identity).toString('hex')}));
  process.stdout.write(source.stdout+artifact.stdout);
}

/** @param {object} options Isolated signed environment. @returns {Promise<void>} Verify budget and receipt. */
async function runBlockingBrowserGate(options) {
  const started=performance.now();
  const audit=options.env.AGMETRIC_AUDIT_OUTPUT;
  if (!audit) throw Error('A signed audit receipt path is required');
  const args=['tests/agmetric-all-views-ui-lock.browser.mjs','--signed-release'];
  const pending=run(process.execPath,args,{...options,env:nativeChromeEnvironment(options.env)});
  const timer=setTimeout(()=>terminateAudit(pending.child),59500);
  const output=await pending.catch(error=>{
    process.stdout.write(error.stdout || '');
    throw Error(error.killed || performance.now()-started>=59500 ? 'Chromium release gate exceeded its time limit' : 'Chromium release gate failed: '+error.stderr);
  }).finally(()=>clearTimeout(timer));
  const elapsedMs=Math.round(performance.now()-started);
  process.stdout.write(output.stdout);
  const receipt=JSON.parse(output.stdout.trim().split('\n').at(-1)).chromiumBudget;
  assertChromiumBudget(receipt,elapsedMs);
  if (elapsedMs>=59500) throw Error('Chromium release gate exceeded its time limit');
  const rows=(await readFile(audit,'utf8')).trim().split('\n').map(line=>JSON.parse(line));
  const identities=new Set(rows.map(row=>[row.viewport.width,row.viewport.height,row.view].join('/')));
  if (rows.length!==120 || identities.size!==120 || rows.some(row=>row.ok!==true)) throw Error('Incomplete signed receipt');
  process.stdout.write(JSON.stringify({blockingBrowserGate:{elapsedMs,peakBytes:receipt.peakBytes}})+'\n');
}

/** @param {object} child Owned audit process. @returns {void} Reap the timed-out process tree. */
function terminateAudit(child) {
  if (child.exitCode!==null || !child.pid) return;
  if (process.platform!=='win32') {
    child.kill('SIGTERM');
    return;
  }
  execFile('taskkill.exe',['/PID',String(child.pid),'/T','/F'],{windowsHide:true,timeout:3000},error=>{
    if (error && child.exitCode===null) child.kill();
  });
}

/** @param {object} receipt Browser measurements. @param {number} elapsed Wall time. @returns {void} Enforce release budgets. */
export function assertChromiumBudget(receipt,elapsed) {
  if(!Number.isSafeInteger(receipt?.peakBytes) || receipt.peakBytes<=0 || receipt.peakBytes>=500000000 ||
    !Number.isSafeInteger(receipt?.elapsedMs) || receipt.elapsedMs<=0 || receipt.elapsedMs>=60000 ||
    !Number.isFinite(elapsed) || elapsed<=0 || elapsed>=60000) throw Error('Chromium release budget was not confirmed');
}

if(process.argv[1] && fileURLToPath(import.meta.url)===path.resolve(process.argv[1])) {
  const release=await readProductionRelease();
  if(!release) throw Error('Production handoff receipt missing');
  if(process.argv[2]==='--prepare-pages-proof' && process.argv.length===4) {
    await preparePagesProof(root,path.resolve(process.argv[3]),release);
  } else {
    await verifyCommittedProduction(release,root,process.argv[2]);
    process.stdout.write('Verified sealed AgMetric Pages tree and producing source revision\n');
  }
}
