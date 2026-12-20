import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {verifyPagesFiles} from '../scripts/verify-pages-blobs.mjs';

test('sealed bundles require exact bytes, unique membership and no source maps',()=>{
  const path='assets/bundles/shared.js';
  const entry={path,bytes:2,sha256:createHash('sha256').update('ok').digest('hex')};
  const run=(paths,files,data='ok')=>{
    const entries=new Map(['release-manifest.json',...paths].map(name=>[name,name]));
    verifyPagesFiles({files},entries,()=>Buffer.from(data));
  };
  run([path],[entry]);
  assert.throws(()=>run([path],[entry],'no'),/SHA-256/);
  assert.throws(()=>run([path,'extra.js'],[entry]),/tree size/);
  assert.throws(()=>run([path,'extra.js'],[entry,entry]),/duplicate/);
  assert.throws(()=>run([path+'.map'],[{...entry,path:path+'.map'}]),/private/);
});
