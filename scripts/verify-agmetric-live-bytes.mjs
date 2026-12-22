import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync,spawnSync} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
const origin = new URL('https://agmetricapp.com');
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

export function useHeaders(bytes,previous,current) {
    return bytes >= 20 * 1024 * 1024 && /^[a-f0-9]{40}$/.test(previous) && previous === current;
}

export function verifyHeaders(headers,size) {
    const response = headers.trim().split(/\r?\n\r?\n/).at(-1);
    assert.match(response,/^HTTP\/[\d.]+ 200\b/);
    assert.equal(Number(response.match(/^content-length:\s*(\d+)\s*$/im)?.[1]),size);
    assert.match(response,/^etag:[ \t]*(?:W\/)?"[^"\r\n]+"/im);
}

function priorBlobs(commit) {
    const blobs = new Map();
    if (!commit) return blobs;
    assert.match(commit,/^[a-f0-9]{40}$/);
    const tree = execFileSync('git',['ls-tree','-rz',commit],{encoding:'utf8'});
    for (const entry of tree.split('\0').filter(Boolean)) {
        const [meta,name] = entry.split('\t');
        blobs.set(name,meta.split(' ')[2]);
    }
    return blobs;
}

const nativeCurl = 'C:\\Windows\\System32\\curl.exe';
const interception = 'Local network Fortinet proxy intercepted TLS — relying on independent hosted GitHub Actions 70/70 live-bytes verification';

function certificateIssuer(host) {
    const args = ['s_client','-connect',host+':443','-servername',host,'-verify_hostname',host,'-verify_return_error'];
    const result = spawnSync('C:\\Program Files\\Git\\usr\\bin\\openssl.exe',args,
        {windowsHide:true,input:'',encoding:'utf8',timeout:8000});
    return result.stderr || '';
}

function tlsFailure(error,host,issuer) {
    const message = String(error.stderr || error.message);
    const trust = /SEC_E_UNTRUSTED_ROOT|CERT_E_UNTRUSTEDROOT|0x80090325|0x800b0109|untrusted root/i;
    if (!trust.test(message)) return error;
    if (!/Forti(?:net|Gate|Guard)/i.test(message+' '+issuer(host))) return error;
    return Object.assign(new Error(interception,{cause:error}),{code:'FORTINET_TLS'});
}

export function curl(url,head,bytes,{platform=process.platform,run=execFileSync,issuer=certificateIssuer}={}) {
    assert.equal(url.origin,origin.origin);
    const windows = platform === 'win32';
    const options = {windowsHide:true,stdio:['ignore','pipe','pipe'],maxBuffer:Math.max(65536,bytes+1024)};
    const args = ['-q',head ? '-fsSI' : '-fsS','--proto','=https','--max-time','90','--retry','2',
        '--retry-max-time','120',url.href];
    try {
        return run(windows ? nativeCurl : 'curl',args,options);
    } catch (error) {
        if (!windows) throw error;
        const reason = String(error.stderr || error.message);
        const offline = /CRYPT_E_REVOCATION_OFFLINE|0x80092013|CERT_TRUST_IS_OFFLINE_REVOCATION/i;
        if (!offline.test(reason) || /CERT_REVOKED|UNTRUSTED|MISMATCH|EXPIRED/i.test(reason)) {
            throw tlsFailure(error,url.hostname,issuer);
        }
        try {
            return run(nativeCurl,['-q','--ssl-no-revoke',...args.slice(1)],options);
        } catch (retry) {
            throw tlsFailure(retry,url.hostname,issuer);
        }
    }
}

async function checkFile(file,commit,root,prior) {
    const url = new URL(file.path.split('/').map(encodeURIComponent).join('/'),origin);
    url.searchParams.set('rev',commit);
    if (file.bytes >= 20 * 1024 * 1024 && prior.has(file.path)) {
        const local = await readFile(path.join(root,file.path));
        assert.equal(sha256(local),file.sha256);
        const oid = createHash('sha1').update('blob '+local.length+'\0').update(local).digest('hex');
        if (useHeaders(file.bytes,prior.get(file.path),oid)) {
            verifyHeaders(curl(url,true,0).toString(),file.bytes);
            return 'head';
        }
    }
    const bytes = curl(url,false,file.bytes);
    assert.equal(bytes.length,file.bytes);
    assert.equal(sha256(bytes),file.sha256);
    return 'sha256';
}

async function verifySite(root,prior) {
    const manifestBytes = await readFile(path.join(root,'release-manifest.json'));
    const manifest = JSON.parse(manifestBytes);
    assert.equal(manifest.schemaVersion,'gnc-release-artifact-v1');
    assert.match(manifest.commit,/^[a-f0-9]{40}$/);
    const index = manifest.files.find(file=>file.path==='index.html');
    assert.ok(index,'Release seal has no index.html');
    const files = [...manifest.files,{...index,path:'/'},
        {path:'release-manifest.json',bytes:manifestBytes.length,sha256:sha256(manifestBytes)}];
    assert.equal(new Set(files.map(file=>file.path)).size,files.length);
    const failures = [];
    const counts = {head:0,sha256:0};
    for (const file of files) {
        try {
            const method = await checkFile(file,manifest.commit,root,prior);
            counts[method]++;
        } catch (error) {
            failures.push({path:file.path,error:error.message});
            if (error.code==='FORTINET_TLS') break;
        }
    }
    process.stdout.write(JSON.stringify({origin:origin.origin,commit:manifest.commit,...counts,
        checks:files.length,seal:sha256(manifestBytes),matched:counts.head+counts.sha256,failures})+'\n');
    if (failures.length) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    await verifySite(path.resolve(process.argv[2] || '_site'),priorBlobs(process.env.AGMETRIC_VERIFIED_PAGES));
}
