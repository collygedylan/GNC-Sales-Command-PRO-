import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';

/** Compare the complete Git tree with the externally bound seal before login or publication. */
export function verifyPagesFiles(manifest,entries,read) {
  assert.equal(entries.size,manifest.files.length+1,'Unexpected Pages tree size');
  assert.ok(entries.delete('release-manifest.json'),'Missing Pages seal');
  for (const {path,bytes,sha256} of manifest.files) {
    assert.ok(!path.endsWith('.map') && entries.has(path),'Missing, duplicate or private Pages path '+path);
    const data=read(entries.get(path));
    assert.equal(data.length,bytes,path+' byte count');
    assert.equal(createHash('sha256').update(data).digest('hex'),sha256,path+' SHA-256');
    entries.delete(path);
  }
  assert.equal(entries.size,0,'Unsealed Pages paths');
}

/** Read raw blobs so checkout filters and line endings cannot conceal differences. */
export function verifyPagesBlobs(ref,manifest) {
  const git=args=>execFileSync('git',args,{windowsHide:true,maxBuffer:192*1024*1024});
  const rows=git(['ls-tree','-r','-z',ref]).toString().split('\0').filter(Boolean);
  const entries=new Map();
  for (const row of rows) {
    const match=/^100(?:644|755) blob ([0-9a-f]{40})\t(.+)$/.exec(row);
    assert.ok(match,'Expected regular Pages file');
    entries.set(match[2],match[1]);
  }
  verifyPagesFiles(manifest,entries,oid=>git(['cat-file','blob',oid]));
}
