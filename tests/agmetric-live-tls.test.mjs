import test from 'node:test';
import assert from 'node:assert/strict';
import {curl} from '../scripts/verify-agmetric-live-bytes.mjs';

const url = new URL('https://agmetricapp.com/version.json');
const native = 'C:\\Windows\\System32\\curl.exe';

function mockCurl(platform,errors,head=false,issuer=()=> '') {
    const calls = [];
    function run(file,args) {
        calls.push({file,args});
        assert.equal(args[0],'-q');
        assert.equal(args[args.indexOf('--proto')+1],'=https');
        assert.ok(!args.some(flag=>/^-[^-]*k|^--(?:proxy-)?insecure/.test(flag)));
        assert.equal(args.at(-1),url.href);
        if (errors.length) throw new Error(errors.shift());
        return Buffer.from('ok');
    }
    return {calls,request:()=>curl(url,head,128,{platform,run,issuer})};
}

test('Windows uses only native Schannel for GET and HEAD and hosted Linux uses curl',()=>{
    for (const platform of ['win32','linux']) {
        for (const head of [true,false]) {
            const {calls,request}=mockCurl(platform,[],head);
            assert.equal(request().toString(),'ok');
            assert.equal(calls[0].file,platform==='win32'?native:'curl');
            assert.ok(calls[0].args.includes(head?'-fsSI':'-fsS'));
            assert.ok(!calls[0].args.includes('--ssl-no-revoke'));
        }
    }
});

test('only offline Schannel revocation lookup permits a single retry',()=>{
    const {calls,request}=mockCurl('win32',['CRYPT_E_REVOCATION_OFFLINE']);
    request();
    assert.deepEqual(calls.map(c=>c.args.includes('--ssl-no-revoke')),[false,true]);
    for (const reason of ['CERT_REVOKED','CERT_E_EXPIRED','hostname mismatch','SEC_E_UNTRUSTED_ROOT']) {
        const attempt=mockCurl('win32',[reason]);
        assert.throws(attempt.request,new RegExp(reason));
        assert.equal(attempt.calls.length,1);
    }
    const linux=mockCurl('linux',['CRYPT_E_REVOCATION_OFFLINE']);
    assert.throws(linux.request,/OFFLINE/);
    assert.equal(linux.calls.length,1);
});

test('Fortinet attribution requires issuer evidence and remains a failed local check',()=>{
    const attempt=mockCurl('win32',['SEC_E_UNTRUSTED_ROOT'],false,()=> 'O=Fortinet, CN=FG100F');
    assert.throws(attempt.request,{code:'FORTINET_TLS',message:
        'Local network Fortinet proxy intercepted TLS — relying on independent hosted GitHub Actions 70/70 live-bytes verification'});
    assert.equal(attempt.calls.length,1);
    const retry=mockCurl('win32',['0x80092013','CERT_REVOKED']);
    assert.throws(retry.request,/CERT_REVOKED/);
    assert.equal(retry.calls.length,2);
});
