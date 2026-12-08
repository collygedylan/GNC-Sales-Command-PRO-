import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import test from 'node:test';
import {openProductionFarmScope} from '../src/core/production-farm-scope.js';
import {createProductionFarmTransport} from '../src/services/production-farm-transport.js';
import {readDriveNurseryFlags,saveDriveNurseryFlag} from '../src/services/drive-nursery-flag-transport.js';
import {readProductionBedSpace,readProductionSchedulePage} from '../src/services/production-bed-space.js';
import {readProductionFarmResource} from '../src/services/production-farm-reads.js';
import {confirmProductionTaList,readProductionTaQueue} from '../src/services/production-ta-list.js';

const farm = '10-PH';
const actor = 'dylan_collyge';
const host = 'https://kzrnyjsosryejjejliii.supabase.co';
const revision = '02347589-33b8-4c5e-83aa-75c6275b7a04';
const applied = '12347589-33b8-4c5e-83aa-75c6275b7a04';
const command = '22347589-33b8-4c5e-83aa-75c6275b7a04';
const flag = {row_id:'exact-row',revision,farm,ta_list_queued:true,dead_pulled_flag_color:'Orange',
    dead_pulled_at:'now',dead_pulled_by:actor,ta_list_queued_at:'now',ta_list_queued_by:actor};
const choice = {row_id:flag.row_id, revision, qty:3};
const archive = {command_id:command, event_id:command, farm, rows:[
    {...flag,revision:applied,ta_list_queued:false,confirmed_ta_qty:3,submitted_by:actor,submitted_at:'now'}
]};
const otherChoice = {...choice,row_id:'other-lot',qty:5};
const batchArchive = {...archive, rows:[
    ...archive.rows,
    {...archive.rows[0],row_id:otherChoice.row_id,confirmed_ta_qty:otherChoice.qty}
]};

function createFixture(send, changes = {}) {
    const state = {origin:host, actor, scope:'active-native', epoch:1, permission:'1', farm, ...changes};
    const requests = [];
    const transport = createProductionFarmTransport({
        headers: async refresh => state.headers ? state.headers(refresh) : {Authorization:'Bearer native-example',apikey:'public-example'},
        send: async (url,input,timeout) => {
            assert.equal(new URL(url).origin,host);
            assert.equal(input.cache,'no-store');
            assert.equal(input.referrerPolicy,'no-referrer');
            assert.ok(input.signal || timeout === 15000 || timeout === 8000);
            requests.push({url,input});
            return send(url,input);
        }
    });
    const scope = openProductionFarmScope(() => state.farm,{...transport, identity:() => ({...state})});
    return {scope,requests,state};
}

const rpcPath = url => new URL(url).pathname.split('/').at(-1);

async function assertFlagsAndReferences() {
    const sha = 'b'.repeat(64);
    const schedule = {schedule_row_id:revision,warehouse_id:farm,production_year:2027,source_sha256:sha};
    const fixture = createFixture((url, input) => {
        const path = rpcPath(url);
        const args = input.body ? JSON.parse(input.body) : {};
        if (path === 'prod_gnc_drive_nursery_flags_read') {
            assert.deepEqual(args,{p_farm:farm,p_after:''});
            return Response.json([{unique_id:flag.row_id,drive_flag_metadata:flag}]);
        }
        if (path === 'prod_gnc_drive_nursery_flag_write') {
            assert.deepEqual(args,{p_farm:farm,p_uid:flag.row_id,p_action:'queue',p_color:null,p_revision:null});
            return Response.json(flag);
        }
        if (path === 'prod_read_bloom_work_bed_space_v1') {
            assert.deepEqual(args,{p_farm:farm,p_block:'B.04.000',p_itemcode:'123456.100.1',p_contsize:'#2'});
            return Response.json({farm,block:args.p_block,totalBlockBeds:42,sourceCpb:516,inventory:[],plantings:[]});
        }
        assert.equal(path,'prod_schedule_bed_space_reference');
        const query = new URL(url).searchParams;
        assert.equal(query.get('warehouse_id'),'eq.10-PH');
        assert.equal(query.get('production_year'),'eq.2027');
        return Response.json([schedule]);
    });
    assert.deepEqual((await readDriveNurseryFlags(fixture.scope)).get(flag.row_id),flag);
    assert.deepEqual(await readProductionTaQueue(fixture.scope),[flag]);
    assert.deepEqual(await saveDriveNurseryFlag(fixture.scope,{id:flag.row_id,action:'queue'}),flag);
    const page = await readProductionSchedulePage(fixture.scope,{year:2027});
    assert.deepEqual(page,{rows:[schedule],next:null,sourceSha:sha});
    const bed = await readProductionBedSpace(fixture.scope,{block:'B.04.000',itemcode:'123456.100.1',contsize:'#2'});
    assert.deepEqual([bed.totalBlockBeds,bed.sourceCpb],[42,516]);
}

async function assertNativeTaWire(login, rows, receipt) {
    const fixture = createFixture((url,input) => {
        assert.equal(rpcPath(url),'prod_gnc_confirm_ta_list_v1');
        assert.equal(input.headers.Authorization,'Bearer ' + login);
        assert.deepEqual(JSON.parse(input.body),{p_farm:farm,p_command:command,p_rows:rows});
        return Response.json(receipt);
    }, {headers:() => ({Authorization:'Bearer ' + login,apikey:'public-example'})});
    assert.deepEqual(await confirmProductionTaList(fixture.scope,command,rows),receipt);
    assert.equal(fixture.requests.length,1);
}

async function assertNativeTa() {
    const sql = readFileSync(new URL('../supabase/migrations/20261208190200_prod_ta_list_submission.sql',import.meta.url),'utf8');
    assert.match(sql,/u\.username in \('dylan_collyge', 'sharon_combs', 'megan_kelly'\)/);
    assert.match(sql,/prod_ta_list_archive/);
    assert.match(sql,/from public, anon;/);
    for (const login of ['PIN','passkey','restored']) {
        await assertNativeTaWire(login,[choice],archive);
        await assertNativeTaWire(login,[choice,otherChoice],batchArchive);
    }
    const missing = createFixture(() => assert.fail('unauthenticated wire request'),{headers:() => null});
    await assert.rejects(confirmProductionTaList(missing.scope,command,[choice]),{code:'DATASET_AUTH_REQUIRED'});
    const restricted = createFixture(() => Response.json({code:'42501',message:'TA List access denied'},{status:403}));
    await assert.rejects(confirmProductionTaList(restricted.scope,command,[choice]),{code:'42501'});
    assert.equal(restricted.requests.length,1);
    const wrong = createFixture(() => Response.json({...archive,event_id:applied}));
    await assert.rejects(confirmProductionTaList(wrong.scope,command,[choice]),/archive did not confirm/);
    await assert.rejects(confirmProductionTaList(wrong.scope,command,[choice,choice]),/distinct physical rows/);
    assert.equal(wrong.requests.length,1);
    const partial = createFixture(() => Response.json(archive));
    await assert.rejects(confirmProductionTaList(partial.scope,command,[choice,otherChoice]),/archive did not confirm/);
    assert.equal(partial.requests.length,1);
}

async function assertReadRecovery() {
    let attempts = 0;
    const recovered = createFixture((url) => {
        assert.equal(rpcPath(url),'prod_gnc_read_farm_snapshot_revision');
        return ++attempts === 1 ? Response.json({code:'57014'},{status:503})
            : Response.json({farm_code:farm,revision:'verified'});
    });
    assert.equal((await readProductionFarmResource(recovered.scope,'snapshotRevision')).revision,'verified');
    assert.equal(attempts,2);
    const switched = createFixture(() => {
        switched.state.epoch++;
        return Response.json({farm_code:farm,revision:'stale'});
    });
    await assert.rejects(readProductionFarmResource(switched.scope,'snapshotRevision'),{code:'REQUEST_SCOPE_CHANGED'});
    assert.equal(switched.requests.length,1);
    for (const [resource,name] of [['syncPulse','prod_gnc_get_sync_revision_pulse'],
        ['fieldWorkQueue','prod_gnc_list_que_field_work'],['blockWater','prod_gnc_10_ph_read_block_water'],
        ['evalReports','prod_gnc_eval_reports_scope']]) {
        const fixture = createFixture(url => {
            assert.equal(rpcPath(url),name);
            return Response.json({});
        });
        await readProductionFarmResource(fixture.scope,resource);
    }
}

async function assertWriteRecovery() {
    const auth = createFixture((_,init) => init.headers.Authorization === 'Bearer expired'
        ? Response.json({code:'PGRST301'},{status:401}) : Response.json(archive),
    {headers:refresh => ({Authorization:refresh ? 'Bearer verified' : 'Bearer expired',apikey:'public-example'})});
    assert.deepEqual(await confirmProductionTaList(auth.scope,command,[choice]),archive);
    assert.equal(auth.requests.length,2);
    const uncertain = createFixture(() => Response.json({code:'57014'},{status:503}));
    await assert.rejects(confirmProductionTaList(uncertain.scope,command,[choice]),{status:503});
    assert.equal(uncertain.requests.length,1);
    const cancelled = new AbortController();
    cancelled.abort();
    await assert.rejects(readProductionFarmResource(uncertain.scope,'fieldWorkQueue',{signal:cancelled.signal}),{name:'AbortError'});
    assert.equal(uncertain.requests.length,1);
}

export async function assertProductionFarmAdapters() {
    await assertFlagsAndReferences();
    await assertNativeTa();
    await assertReadRecovery();
    await assertWriteRecovery();
    assert.throws(() => createFixture(assert.fail,{origin:'https://example.invalid'}),{code:'PRODUCTION_SCOPE_REQUIRED'});
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
    test('production farm reads, flags and TA native archive contract',assertProductionFarmAdapters);
}
