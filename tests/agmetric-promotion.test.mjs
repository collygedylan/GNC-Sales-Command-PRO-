import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {checkProductionBinding} from '../scripts/verify-agmetric-promotion.mjs';

test('promotion binds the exact source, Git tree, manifest, hosting domain and release',()=>{
  const commit='1'.repeat(40),tree='2'.repeat(40);
  const seal=JSON.stringify({schemaVersion:'gnc-release-artifact-v1',commit,release:'AgData v3.1.85',sourceInputs:{sha256:'3'.repeat(64)}});
  const release={engineCommit:commit,pagesTree:tree,sealSha256:createHash('sha256').update(seal).digest('hex'),version:'3.1.85',host:'agmetricapp.com'};
  const version={commit,version:release.version};
  assert.doesNotThrow(()=>checkProductionBinding(release,tree,seal,version,release.host));
  for(const args of [[commit,seal,version,release.host],[tree,seal+' ',version,release.host],
    [tree,seal,{...version,commit:tree},release.host],[tree,seal,version,'other.invalid']]) {
    assert.throws(()=>checkProductionBinding(release,...args),/differs/);
  }
});
