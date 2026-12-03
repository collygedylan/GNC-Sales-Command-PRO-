import {execFile} from 'node:child_process';
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';
import {promisify} from 'node:util';
import {parseProductionRelease,verifyCommittedProduction} from './verify-agmetric-promotion.mjs';
import {clearForeignGitEnvironment} from './source-git-environment.mjs';

const run = promisify(execFile);
const ledger = 'deployments/agmetric-production.json';
const main = 'refs/remotes/origin/main';
const pages = 'refs/remotes/origin/gh-pages';

async function git(repo,...args) {
  const env = {...process.env};
  clearForeignGitEnvironment(env);
  return (await run('git',args,{cwd:repo,env,windowsHide:true,maxBuffer:8*1024*1024})).stdout;
}

async function publicHeads(repo) {
  const refs = await Promise.all([main,pages].map(ref => git(repo,'rev-parse','--verify',ref+'^{commit}')));
  return {publicMainCommit:refs[0].trim(),publicPagesCommit:refs[1].trim()};
}

async function checkPublicBase(repo,base,tip) {
  if (!/^[a-f0-9]{40}$/.test(base)) throw Error('RELEASE_LIVE_BASE_INVALID');
  await git(repo,'merge-base','--is-ancestor',base,tip);
}

async function verifyRollback(repo,release,heads) {
  try {
    await Promise.all([
      checkPublicBase(repo,release.rollbackMainCommit,heads.publicMainCommit),
      checkPublicBase(repo,release.liveBaseCommit,heads.publicPagesCommit)
    ]);
    const prior = parseProductionRelease(await git(repo,'show',release.rollbackMainCommit+':'+ledger));
    await verifyCommittedProduction(prior,repo,release.liveBaseCommit);
  } catch (cause) {
    throw Error('RELEASE_LIVE_BASE_INVALID',{cause});
  }
}

export async function verifyPublicRelease(repo,expectedMain) {
  const heads = await publicHeads(repo);
  if (heads.publicMainCommit !== expectedMain) throw Error('RELEASE_MAIN_SUPERSEDED');
  const release = parseProductionRelease(await git(repo,'show',expectedMain+':'+ledger));
  await verifyRollback(repo,release,heads);
  await verifyCommittedProduction(release,repo,heads.publicPagesCommit);
  return {...heads,engineSourceCommit:release.engineSourceCommit,release:release.release,
    version:release.version,liveBaseCommit:release.liveBaseCommit,rollbackMainCommit:release.rollbackMainCommit,
    pagesTree:release.pagesTree,sealSha256:release.sealSha256};
}

async function liveMatches(repo,receipt,file) {
  const url = new URL(file,'https://agmetricapp.com/');
  url.searchParams.set('rev',receipt.publicPagesCommit);
  const response = await fetch(url,{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000)});
  if (!response.ok) throw Error('RELEASE_LIVE_HTTP_'+response.status);
  const expected = await git(repo,'show',receipt.publicPagesCommit+':'+file);
  if (!Buffer.from(await response.arrayBuffer()).equals(Buffer.from(expected))) {
    throw Error('RELEASE_LIVE_BYTES_MISMATCH:'+file);
  }
}

async function awaitLive(repo,receipt) {
  const files = ['version.json','deployment.json','deployment-fingerprint.json','release-manifest.json'];
  for (let attempt=1; attempt<=12; attempt++) {
    const checks = await Promise.allSettled(files.map(file => liveMatches(repo,receipt,file)));
    const failure = checks.find(check => check.status==='rejected');
    if (!failure) return;
    if (attempt===12) throw failure.reason;
    await delay(5000);
  }
}

async function fetchHeads(repo) {
  await git(repo,'fetch','--no-tags','origin','refs/heads/main:'+main,'refs/heads/gh-pages:'+pages);
}

export async function finalizePublicPromotion(repo,expectedMain,directory) {
  await fetchHeads(repo);
  const receipt = await verifyPublicRelease(repo,expectedMain);
  await awaitLive(repo,receipt);
  await fetchHeads(repo);
  const heads = await publicHeads(repo);
  if (heads.publicMainCommit!==expectedMain || heads.publicPagesCommit!==receipt.publicPagesCommit) {
    throw Error('RELEASE_PUBLICATION_SUPERSEDED');
  }
  const result = {...receipt,verifiedAt:new Date().toISOString()};
  await mkdir(directory,{recursive:true});
  await writeFile(path.join(directory,'agmetric-finalizer.json'),JSON.stringify(result,null,2)+'\n');
  return result;
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url) {
  const root = process.cwd();
  const expected = (await git(root,'rev-parse','HEAD')).trim();
  const receipt = await finalizePublicPromotion(root,expected,process.env.RELEASE_EVIDENCE_DIR);
  process.stdout.write(JSON.stringify(receipt)+'\n');
}
