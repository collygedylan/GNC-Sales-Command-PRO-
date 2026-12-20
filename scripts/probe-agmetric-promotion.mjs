import {verifyPagesBlobs} from './verify-pages-blobs.mjs';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {verifyDeploymentFingerprint} from './deployment-fingerprint-lib.mjs';
import {readProductionRelease,verifyCommittedProduction} from './verify-agmetric-promotion.mjs';

/** @param {Buffer|string} bytes Exact sealed bytes. @returns {string} SHA-256 in hex. */
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const descriptors = ['deployment.json','deployment-fingerprint.json','version.json','release-manifest.json'];

/**
 * @param {object} release Validated production ledger.
 * @returns {void} Require the installed Prod APP source manifest.
 */
function checkScript(release) {
  const file = 'deployments/agmetric-prod-app-script.json';
  assert.equal(release.appsScriptFingerprint,file);
  const script = JSON.parse(readFileSync(file,'utf8'));
  assert.equal(script.name,'Prod APP');
  assert.ok(Number.isSafeInteger(script.version) && script.version > 0 && script.deploymentId);
  assert.ok(Array.isArray(script.sourceFiles) && script.sourceFiles.length);
  assert.ok(script.sourceFiles.every(source => source.name && /^[a-f0-9]{64}$/.test(source.sha256)));
  assert.equal(digest(JSON.stringify(script.sourceFiles)),script.sourceManifestSha256);
}

/**
 * @param {object} release Production release and producer SHA.
 * @param {Map<string,Buffer>} files Raw committed descriptor bytes.
 * @returns {void} Verify the public brand and the internal deployment format independently.
 */
function checkDescriptors(release,files) {
  const manifest = JSON.parse(files.get('release-manifest.json'));
  assert.equal(release.release,'AgMetric v'+release.version);
  for (const [path,bytes] of files) {
    if (path === 'release-manifest.json') continue;
    const entries = manifest.files.filter(file => file.path === path);
    assert.equal(entries.length,1);
    assert.equal(entries[0].sha256,digest(bytes));
    assert.equal(entries[0].bytes,bytes.length);
  }
  const deployment = JSON.parse(files.get('deployment.json'));
  assert.ok(verifyDeploymentFingerprint(deployment,{
    commit:release.engineSourceCommit,release:manifest.release
  }).ok);
  assert.deepEqual(JSON.parse(files.get('deployment-fingerprint.json')),deployment);
}

/**
 * @param {string} url Absolute production endpoint.
 * @param {object} headers Headers restricted to the selected origin.
 * @returns {Promise<Buffer>} Response body after an exact HTTP 200.
 */
async function getBytes(url,headers) {
  const response = await fetch(url,{headers,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)});
  assert.equal(response.status,200,'Production check returned HTTP '+response.status);
  return Buffer.from(await response.arrayBuffer());
}

/**
 * @param {object} release Validated project binding.
 * @returns {Promise<void>} Verify the active QA profile against its Supabase Auth identity.
 */
async function checkIdentity(release) {
  const key = process.env.PRODUCTION_SUPABASE_SERVICE_ROLE_KEY;
  assert.ok(key,'Missing production health credential');
  const origin = 'https://'+release.project+'.supabase.co';
  const headers = {apikey:key,authorization:'Bearer '+key};
  const path = '/rest/v1/prod_profiles?select=id&username=eq.dylan_collyge&active=is.true&disabled_at=is.null&limit=2';
  const profiles = JSON.parse(await getBytes(origin+path,headers));
  assert.ok(Array.isArray(profiles) && profiles.length === 1 && /^[a-f0-9-]{36}$/.test(profiles[0].id));
  const account = JSON.parse(await getBytes(origin+'/auth/v1/admin/users/'+profiles[0].id,headers));
  assert.ok(account.id === profiles[0].id && account.email_confirmed_at && !account.deleted_at);
  assert.ok(!account.banned_until || Date.parse(account.banned_until) <= Date.now());
  process.stdout.write('Supabase Auth and active production profile matched (HTTP 200)\n');
}

/**
 * @param {string} ref Exact paired Pages commit.
 * @param {boolean} live Check served bytes and production identity after rollout.
 * @returns {Promise<void>} Validate promotion evidence without running the legacy login bridge.
 */
async function verifyPromotion(ref,live) {
  const release = await readProductionRelease();
  await verifyCommittedProduction(release,process.cwd(),ref);
  checkScript(release);
  const files = new Map();
  for (const name of descriptors) {
    files.set(name,execFileSync('git',['show',ref+':'+name],{windowsHide:true}));
  }
  checkDescriptors(release,files);
  verifyPagesBlobs(ref,JSON.parse(files.get('release-manifest.json')));
  if (live) {
    for (const [name,bytes] of files) {
      const url = 'https://'+release.host+'/'+name+'?rev='+ref;
      assert.ok(bytes.equals(await getBytes(url,{})),name+' live bytes differ');
    }
    await checkIdentity(release);
  }
  process.stdout.write('Verified '+release.release+' descriptors for '+release.engineSourceCommit+'\n');
}

await verifyPromotion(process.argv[2],process.argv[3] === '--live');
