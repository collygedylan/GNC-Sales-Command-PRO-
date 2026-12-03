import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtempSync,mkdirSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {verifyPublicRelease} from '../scripts/finalize-agmetric-promotion.mjs';
import {verifyTestOnlyQualification} from '../scripts/verify-agmetric-promotion.mjs';

function git(repo,...args) {
  const env = {...process.env,GIT_AUTHOR_DATE:'2026-01-01T00:00:00Z',GIT_COMMITTER_DATE:'2026-01-01T00:00:00Z'};
  return execFileSync('git',['-c','user.name=Fixture','-c','user.email=fixture@example.invalid',...args],
    {cwd:repo,env,encoding:'utf8',windowsHide:true,stdio:['ignore','pipe','pipe']}).trim();
}

function commit(repo,message,parent) {
  const tree = git(repo,'write-tree');
  return git(repo,'commit-tree',tree,'-m',message,...(parent ? ['-p',parent] : []));
}

function pagesFixture(repo,engine,parent,version) {
  const release = 'AgData v'+version;
  const seal = JSON.stringify({schemaVersion:'gnc-release-artifact-v1',commit:engine,release,sourceInputs:{sha256:'a'.repeat(64)}});
  writeFileSync(path.join(repo,'release-manifest.json'),seal);
  writeFileSync(path.join(repo,'CNAME'),'agmetricapp.com');
  writeFileSync(path.join(repo,'version.json'),JSON.stringify({commit:engine,version,release}));
  git(repo,'add','CNAME','release-manifest.json','version.json');
  const tip = commit(repo,release,parent);
  return {tip,record:{host:'agmetricapp.com',project:'kzrnyjsosryejjejliii',api:'prod-app-api',
    engineSourceCommit:engine,version,release,pagesTree:git(repo,'write-tree'),
    sealSha256:createHash('sha256').update(seal).digest('hex')}};
}

function ledgerCommit(repo,record,parent) {
  const dir = path.join(repo,'deployments');
  mkdirSync(dir,{recursive:true});
  writeFileSync(path.join(dir,'agmetric-production.json'),JSON.stringify(record));
  git(repo,'add','deployments');
  const tip = commit(repo,'Public promotion',parent);
  git(repo,'update-ref','refs/remotes/origin/main',tip);
  return tip;
}

function setup(root) {
  const repo = path.join(root,'public'), privateRepo = path.join(root,'engine');
  git(root,'init','-q',repo);
  git(root,'init','-q',privateRepo);
  const engine = commit(privateRepo,'Private source');
  const prior = pagesFixture(repo,engine,null,'3.1.89');
  const next = pagesFixture(repo,engine,prior.tip,'3.1.90');
  git(repo,'update-ref','refs/remotes/origin/gh-pages',next.tip);
  git(repo,'read-tree','--empty');
  const {engineSourceCommit,...historical} = prior.record;
  const baseMain = ledgerCommit(repo,{...historical,engineCommit:engineSourceCommit});
  const record = {...next.record,rollbackMainCommit:baseMain,liveBaseCommit:prior.tip};
  return {repo,engine,prior,next,baseMain,record};
}

function fixture(t) {
  const root = mkdtempSync(path.join(tmpdir(),'agmetric-finalizer-'));
  t.after(() => rmSync(root,{recursive:true,force:true}));
  return setup(root);
}

test('public checkout verifies both branch histories and a rollback seal with external engine provenance',async t => {
  const {repo,engine,prior,next,baseMain,record} = fixture(t);
  const main = ledgerCommit(repo,record,baseMain);
  assert.throws(() => git(repo,'cat-file','-e',engine));
  const result = await verifyPublicRelease(repo,main);
  assert.equal(result.publicMainCommit,main);
  assert.equal(result.publicPagesCommit,next.tip);
  assert.equal(result.liveBaseCommit,prior.tip);
  assert.equal(result.engineSourceCommit,engine);
});

test('missing, wrong-branch and unpaired public rollback bases fail closed',async t => {
  const {repo,baseMain,record,next} = fixture(t);
  for (const liveBaseCommit of [undefined,'f'.repeat(40),baseMain,next.tip]) {
    const tip = ledgerCommit(repo,{...record,liveBaseCommit},baseMain);
    await assert.rejects(verifyPublicRelease(repo,tip),/RELEASE_LIVE_BASE_INVALID/);
  }
});

test('malformed engine provenance and superseded main fail before finalization',async t => {
  const {repo,baseMain,record} = fixture(t);
  const tip = ledgerCommit(repo,{...record,engineSourceCommit:'origin/main'},baseMain);
  await assert.rejects(verifyPublicRelease(repo,tip),/Invalid production handoff/);
  await assert.rejects(verifyPublicRelease(repo,baseMain),/RELEASE_MAIN_SUPERSEDED/);
});

test('a qualification commit can advance the harness without changing sealed source',async t => {
  const {repo,baseMain}=fixture(t);
  git(repo,'read-tree',baseMain);
  mkdirSync(path.join(repo,'tests'),{recursive:true});
  writeFileSync(path.join(repo,'tests','geometry.mjs'),'export const geometry = true;\n');
  git(repo,'add','tests');
  const qualified=commit(repo,'Scoped browser qualification',baseMain);
  await verifyTestOnlyQualification(repo,baseMain,qualified);
  await assert.rejects(verifyTestOnlyQualification(repo,qualified,baseMain));
  writeFileSync(path.join(repo,'index.html'),'<title>changed</title>');
  git(repo,'add','index.html');
  const changed=commit(repo,'Different runtime bytes',qualified);
  await assert.rejects(verifyTestOnlyQualification(repo,baseMain,changed),/only tests/);
});
