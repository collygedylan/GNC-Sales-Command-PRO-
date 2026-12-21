import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';

import {createContext,runInContext} from 'node:vm';
import {parseExpressionAt} from 'acorn';

const {pagesTree}=JSON.parse(readFileSync('deployments/agmetric-production.json','utf8'));
assert.match(pagesTree,/^[a-f0-9]{40}$/);
const read=file=>execFileSync('git',['show',pagesTree+':'+file],{encoding:'utf8',maxBuffer:16*1024*1024});
const functions=['buildAvCardActions','renderDriveInventoryCardMarkup','getInventoryCardBottomCartButtonHtml',
    'getInventoryCardBottomRailHtml','handleInventoryCardBottomCartAction'];

function extract(source,name) {
    const start=source.indexOf('function '+name+'(');
    assert.ok(start>=0,name);
    const {end}=parseExpressionAt(source,start,{ecmaVersion:'latest'});
    return source.slice(start,end);
}

function controls() {
    const nodes=new Map();
    const button=()=>({classList:{add(){}},remove(){nodes.delete(this.id);}});
    const template=()=>({
        content:{firstElementChild:button()},
        set innerHTML(html) { this.content.firstElementChild.outerHTML=html; }
    });
    const host={
        ownerDocument:{createElement:name=>name==='template'?template():button()},
        append:node=>nodes.set(node.id,node),
        querySelector:selector=>nodes.get(selector.slice(1))
    };
    return {nodes,document:{getElementById:key=>key==='view-detail'?host:null}};
}

function fixture(item,role) {
    const empty=()=>'',no=()=>false,yes=()=>true;
    const selectedItems=new Set();
    return {...controls(),event:null,selectedItems,currentRole:role,currentUser:'tracey_tapscott',nativeAuthSessionActive:true,
        getSupabaseReadIdentityScope:yes,borrowedHelpPreview:no,getBloomscapesAllowedFarms:()=>['10-PH'],
        getBloomscapesFarm:()=>'10-PH',GncTaList:{detail:empty},resolveCanonicalInventoryRow:row=>row,
        GncUserRosterAccess:{effectiveCapabilities:()=>({canPerformAction:key=>key.endsWith('.create-request')})},
        firstNonEmptyValue:String,escapeHtml:String,esc:String,escJsAttrValue:String,findItemByDomId:id=>id===item.DOM_ID?item:null,
        getRoleAccessState:()=>({isRep:role==='sales_rep'}),canAddItemToBloomPicker:yes,restoreBloomCartSelection:empty,
        getBloomPickerCardIds:id=>[id],toggleGlobalItem:(id,on)=>on?selectedItems.add(id):selectedItems.delete(id),
        canCurrentUserUseDriveCardOptions:no,canCurrentUserSelectDriveWorkflowRow:no,buildInventoryCardTopTagColorHtml:empty,
        isBloomscapesDriveTour:yes,renderBloomscapesDriveShearBadge:empty,buildInventoryCardFieldChipsHtml:empty,
        buildCompletedRowBadge:empty,buildEvalOwnerBadge:empty,buildDriveEarlyABadgeHtml:empty,bloomscapesDriveCardActivation:empty,
        buildSharedInventoryCardLayout:(_,layout)=>layout.detailsHtml};
}

function exercise(scope,html,item) {
    assert.match(html,/Add To Bloom Picker/i);
    assert.match(html,/data-cart-dom-id="vinca-7"/);
    const handler=html.match(/onclick="return (handleInventoryCardBottomCartAction[^"]+)"/);
    assert.ok(handler);
    runInContext(handler[1],scope);
    assert.deepEqual([...scope.selectedItems],[item.DOM_ID]);
    assert.equal(scope.findItemByDomId(item.DOM_ID),item);
}

function checkRole(code,role,allowed) {
    const item={DOM_ID:'vinca-7',unique_id:'row-7',itemcode:'QT Vinca',locationcode:'A.01',lotcode:'7'};
    const scope=createContext(fixture(item,role));
    scope.window=scope;
    runInContext(code,scope);
    const queue=scope.AgMetricProductionQueue;
    scope.GncTaList={detail:()=>{}};
    assert.equal(queue.isShearConsumer(),allowed,role);
    if (!allowed) {
        assert.equal(queue.openShearForItems([item]),false);
        if (scope.initiateBatchAction) assert.equal(scope.initiateBatchAction('shear'),false);
    }
    for (const view of ['drive','av']) {
        scope.activeDetailSourceView=view;
        const context={item,sourceView:view,safeCardSourceViewKey:view,renderMeta:{}};
        const render=()=>view==='av'?scope.buildAvCardActions(context):scope.renderDriveInventoryCardMarkup(context);
        const html=render();
        if (!allowed) assert.doesNotMatch(html,/add to shear list/i);
        exercise(scope,html,item);
        assert.match(render(),/In Bloom Picker/);
        scope.selectedItems.clear();
        queue.syncDetailShear(item);
        assert.equal(scope.nodes.has('req-shear-action'),allowed,role);
        exercise(scope,scope.nodes.get('detail-bloom-action').outerHTML,item);
        queue.syncDetailShear(item);
        assert.match(scope.nodes.get('detail-bloom-action').outerHTML,/In Bloom Picker/);
        scope.selectedItems.clear();
    }
}

function sealedCode() {
    const transport=read('assets/prod-shadow-transport.js');
    const start=transport.indexOf('var AgMetricProductionQueue=');
    assert.ok(start>0);
    const runtime=read('assets/live-app-runtime-v2026082010.min.js');
    assert.match(runtime,/AgMetricProductionQueue.{0,4}syncDetailShear\(item\)/);
    assert.match(runtime,/AgMetricProductionQueue.{0,4}syncShearPicker\(/);
    assert.doesNotMatch(read('index.html'),/onclick="return submitShearApprovalRequestForActiveDetail/);
    return ['const __name=value=>value;'+transport.slice(start)+'\n'+extract(runtime,'initiateBatchAction'),runtime];
}

function verifyInventoryActions() {
    const [queue,runtime]=sealedCode();
    const code=[queue,...functions.map(name=>extract(runtime,name))].join('\n');
    for (const role of ['sales_rep','rep','sales','csr','buyer','unknown']) checkRole(code,role,false);
    for (const role of ['yard','eval','evaluator','grower','admin','super-admin']) checkRole(code,role,true);
}

verifyInventoryActions();
