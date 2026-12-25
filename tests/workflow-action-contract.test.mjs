import assert from 'node:assert/strict';
import {readdirSync,readFileSync} from 'node:fs';
import {test} from 'node:test';
import yaml from 'js-yaml';

const directory=new URL('../.github/workflows/',import.meta.url);
const approvedWrites={
    'codex-ops-maintenance.yml':['id-token'],
    'codex-ops.yml':['id-token'],
    'codex-ops.yml/publish':['contents','pull-requests','id-token'],
    'codex-ops.yml/record-guarded-failure':['id-token'],
    'codex-ops.yml/verify-live':['id-token'],
    'codex-ops.yml/rollback':['contents','pull-requests','id-token'],
    'drive-sync.yml':['contents'],
    'pages-static.yml/backend-publication':['actions'],
    'pages-static.yml/deploy':['contents','pages'],
    'production-auth-health.yml/probe':['issues'],
    'publish-candidate.yml':['actions','contents'],
    'release-finalize.yml':['actions']
};

function permissions(value,key) {
    assert.ok(value && typeof value==='object' && !Array.isArray(value),key+' requires scoped permissions');
    for (const [scope,level] of Object.entries(value)) {
        assert.ok(['read','write','none'].includes(level),key+' invalid level');
        if (level==='write') assert.ok(approvedWrites[key]?.includes(scope),key+' unexpected write to '+scope);
    }
}

function pinned(item,key) {
    if (!Object.hasOwn(item,'uses')) return 0;
    const ref=item.uses;
    assert.equal(typeof ref,'string');
    if (ref.startsWith('./')) return 0;
    assert.match(ref,/^[\w.-]+\/[\w.-]+(?:\/[\w./-]+)?@[0-9a-f]{40}$/,key+' unpinned '+ref);
    return 1;
}

function checkWorkflow(file,source) {
    const flow=yaml.safeLoad(source,{schema:yaml.JSON_SCHEMA});
    permissions(flow.permissions,file);
    if (file==='weather-hold-learning.yml') assert.deepEqual(flow.permissions,{contents:'read'});
    let count=0;
    for (const [name,job] of Object.entries(flow.jobs)) {
        const key=file+'/'+name;
        if (Object.hasOwn(job,'permissions')) permissions(job.permissions,key);
        count+=pinned(job,key);
        for (const step of job.steps || []) count+=pinned(step,key);
    }
    return count;
}

test('all workflows declare scoped permissions and immutable external actions',t=>{
    const files=readdirSync(directory).filter(f=>/\.ya?ml$/i.test(f));
    assert.ok(files.length>=25 && files.includes('weather-hold-learning.yml'));
    const counts=files.map(f=>checkWorkflow(f,readFileSync(new URL(f,directory),'utf8')));
    const actions=counts.reduce((sum,value)=>sum+value,0);
    assert.ok(actions>0);
    t.diagnostic(JSON.stringify({workflows:files.length,actions}));
});

test('reject mutable steps, remote reusable jobs and unapproved permissions',()=>{
    const valid='permissions: {contents: read}\njobs:\n  run:\n    steps:\n      - uses: "./local"\n';
    const check=s=>checkWorkflow('example.yml',s);
    assert.equal(check(valid),0);
    assert.equal(check(valid.replace('./local','owner/action/path@'+'a'.repeat(40))),1);
    assert.throws(()=>check(valid.replace('./local','owner/action@v6')),/unpinned/);
    assert.throws(()=>check(valid+'  second: {uses: "org/repo/.github/workflows/run.yml@main"}'),/unpinned/);
    assert.throws(()=>check(valid.slice(valid.indexOf('jobs:'))),/scoped permissions/);
    assert.throws(()=>check(valid.replace('{contents: read}','write-all')),/scoped permissions/);
    assert.throws(()=>check(valid.replace('read','write')),/unexpected write/);
});
