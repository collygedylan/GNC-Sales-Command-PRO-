import assert from 'node:assert/strict';
import {createHash,createHmac} from 'node:crypto';
import test from 'node:test';
import {assertChromiumBudget,assertPagesProof,checkProductionBinding} from '../scripts/verify-agmetric-promotion.mjs';

test('Pages qualification requires a measured receipt below both browser budgets', () => {
  const receipt={elapsedMs:58000,peakBytes:499000000};
  assert.doesNotThrow(()=>assertChromiumBudget(receipt,59000));
  for(const rejected of [null,{}, {...receipt,peakBytes:500000000},{...receipt,elapsedMs:60000}]) {
    assert.throws(()=>assertChromiumBudget(rejected,59000),/budget was not confirmed/);
  }
  assert.throws(()=>assertChromiumBudget(receipt,60000),/budget was not confirmed/);
});

test('promotion binds the exact source, Git tree, manifest, hosting domain and release',()=>{
  const commit='1'.repeat(40),tree='2'.repeat(40);
  const seal=JSON.stringify({schemaVersion:'gnc-release-artifact-v1',commit,release:'AgData v3.1.85',sourceInputs:{sha256:'3'.repeat(64)}});
  const release={engineSourceCommit:commit,pagesTree:tree,sealSha256:createHash('sha256').update(seal).digest('hex'),version:'3.1.85',host:'agmetricapp.com'};
  const version={commit,version:release.version};
  assert.doesNotThrow(()=>checkProductionBinding(release,tree,seal,version,release.host));
  for(const args of [[commit,seal,version,release.host],[tree,seal+' ',version,release.host],
    [tree,seal,{...version,commit:tree},release.host],[tree,seal,version,'other.invalid']]) {
    assert.throws(()=>checkProductionBinding(release,...args),/differs/);
  }
});

test('Pages qualification accepts the signed tree and rejects changed inputs and forged proofs', () => {
  const key = Buffer.alloc(32, 7);
  const identity = JSON.stringify({tree: 'sealed-tree', source: 'qualified-source'});
  const mac = createHmac('sha256', key).update(identity).digest('hex');
  assert.doesNotThrow(() => assertPagesProof(key, identity, {mac}));
  assert.throws(() => assertPagesProof(key, identity + 'changed', {mac}), /stale or altered/);
  assert.throws(() => assertPagesProof(key, identity, {mac: '0'.repeat(64)}), /stale or altered/);
  assert.throws(() => assertPagesProof(key, identity, {}), /stale or altered/);
});
