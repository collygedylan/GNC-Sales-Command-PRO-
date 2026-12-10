function shellNoticeData(data,targetUrl,assigned) {
    return {url:targetUrl,viewId:assigned?'managers':data.viewId || 'request',
        homeTab:assigned?'assigned-items-export':data.homeTab || '',approvalId:data.approvalId || '',
        taskView:data.taskView || '',folderName:data.folderName || '',conversationId:data.conversationId || '',
        messageId:data.messageId || '',channelId:data.channelId || '',callId:data.callId || '',
        calendarEventId:data.calendarEventId || '',type:data.type || '',radioCallId:data.radioCallId || '',farm:data.farm || ''};
}
function shellNoticeTarget(value) {
    const target=getRequestUrl(value || APP_SHELL_URL);
    return isProductionShellUrl(target) ? target.href : getAbsoluteAssetUrl(APP_SHELL_URL);
}
function shellNoticeOptions(data,assigned) {
    const requestedIcon=data.icon ? new URL(data.icon,self.registration.scope) : null;
    const icon=(requestedIcon ? getBrandingCanonicalUrl(requestedIcon) || requestedIcon
        : new URL('./assets/branding/ag-data-solutions-icon-v2026080925-192.png',self.registration.scope)).href;
    const target=getRequestUrl(data.url || APP_SHELL_URL);
    if(assigned && target)target.searchParams.set('assignedItems','unassigned');
    const options={body:data.body || 'You have a new message.',icon,badge:icon,
        data:shellNoticeData(data,shellNoticeTarget(target?.href),assigned),actions:[],
        vibrate:[200,100,200],silent:false,requireInteraction:true,timestamp:Date.now(),
        tag:assigned?'gnc-unassigned-itemcodes-summary':data.tag || 'ag-data-alert',renotify:!assigned};
    if(assigned)options.body+=String(options.body).includes('Review Managers')?'':' Review Managers → Assigned Items.';
    if(data.viewId==='suspend-tag-approval' && /^[0-9a-f-]{36}$/i.test(data.approvalId || '')) {
        options.actions=[{action:'approve',title:'Approve'},{action:'deny',title:'Deny'}];
    }
    if(data.type==='bloomscapes_radio') {
        options.actions=[{action:'play_radio',title:'▶ Play Radio Call'},{action:'open_walkie',title:'🎙️ Open Walkie'}];
        options.renotify=false;
    }
    return options;
}
function handleBloomscapesShellPush(event) {
    let data={};
    if(event.data) {
        try {data=event.data.json();}
        catch {data={title:'Ag Data Message',body:event.data.text()};}
    }
    if(data.type==='aura_dispatch_call') {
        event.waitUntil(showDispatchNotice(data));
        return;
    }
    const assigned=data.homeTab==='assigned-items-export';
    const title=data.type==='bloomscapes_radio' ? '📻 Walkie: '+String(data.sender || data.title || 'Team').replace(/^📻\s*/, '').split(' · ')[0]
        : assigned?'New Unassigned Item Code(s)':data.title || 'Ag Data Message';
    event.waitUntil(self.registration.showNotification(title,shellNoticeOptions(data,assigned)));
}
async function retainSuspendNoticeAction(event,payload) {
    if(payload.viewId!=='suspend-tag-approval' || !/^[0-9a-f-]{36}$/i.test(payload.approvalId || '')
        || !['approve','deny'].includes(event.action))return;
    const cache=await caches.open('gnc-suspend-notification-actions');
    await cache.put(new URL('./__suspend_action/'+payload.approvalId,self.registration.scope).href,
        new Response(JSON.stringify({decision:event.action,expiresAt:Date.now()+10*60*1000})));
}
function postShellNotice(client,payload,action) {
    client.postMessage({...payload,type:'GNC_OPEN_VIEW'});
    if(payload.type==='bloomscapes_radio')client.postMessage({type:'BLOOMSCAPES_RADIO_CALL',
        action,callId:payload.radioCallId,farm:payload.farm});
}
async function openShellNotice(event) {
    const payload=event.notification.data || {};
    if(payload.type==='aura_dispatch_call')return openDispatchNotice(payload);
    await retainSuspendNoticeAction(event,payload);
    const windows=await clients.matchAll({type:'window',includeUncontrolled:true});
    const client=windows.find(candidate=>isProductionShellUrl(candidate.url) && 'focus' in candidate);
    if(client) {
        await client.focus();
        postShellNotice(client,payload,event.action || 'play_radio');
        return client;
    }
    const target=new URL(shellNoticeTarget(payload.url));
    if(payload.type==='bloomscapes_radio') {
        target.searchParams.set('radioCall',payload.radioCallId);
        target.searchParams.set('radioAction',event.action || 'play_radio');
        target.searchParams.set('radioFarm',payload.farm);
    }
    const opened=await clients.openWindow?.(target.href);
    if(opened)postShellNotice(opened,payload,event.action);
    return opened;
}
function handleBloomscapesShellNotificationClick(event) {
    event.notification.close();
    event.waitUntil(openShellNotice(event));
}
self.addEventListener('push',handleBloomscapesShellPush);
self.addEventListener('notificationclick',handleBloomscapesShellNotificationClick);

const dispatchUuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const dispatchOwnerCache='gnc-dispatch-owner-v1';
const dispatchOwnerUrl=new URL('./__dispatch_owner',self.registration.scope).href;
let dispatchOwnerWrites=Promise.resolve();

async function readDispatchOwner() {
    const cache=await caches.open(dispatchOwnerCache);
    const response=await cache.match(dispatchOwnerUrl);
    return response ? response.json() : {owner:'',revision:0};
}

async function writeDispatchOwner(event) {
    const {owner,revision}=event.data;
    const client=await clients.get(event.source.id);
    if(!client || !isProductionShellUrl(client.url))return {ok:false};
    const previous=await readDispatchOwner();
    if(revision<previous.revision)return {ok:false};
    if(revision===previous.revision)return {ok:owner===previous.owner,owner:previous.owner,revision};
    const cache=await caches.open(dispatchOwnerCache);
    await cache.put(dispatchOwnerUrl,new Response(JSON.stringify({owner,revision})));
    return {ok:true,owner,revision};
}

function handleDispatchOwnerMessage(event) {
    const data=event.data || {};
    if(data.type!=='GNC_DISPATCH_OWNER' || !event.source?.id || !event.ports?.[0])return;
    if((data.owner!=='' && !dispatchUuid.test(data.owner || '')) || !Number.isSafeInteger(data.revision) || data.revision<1)return;
    const work=dispatchOwnerWrites.then(()=>writeDispatchOwner(event));
    dispatchOwnerWrites=work.then(()=>undefined,()=>undefined);
    event.waitUntil(work.then(result=>event.ports[0].postMessage(result),()=>event.ports[0].postMessage({ok:false})));
}

async function ownsDispatchNotice(data) {
    if(!dispatchUuid.test(data.dispatchCall || '') || !dispatchUuid.test(data.recipient || '') || data.farm!=='10-PH')return false;
    await dispatchOwnerWrites;
    return (await readDispatchOwner()).owner===data.recipient;
}

async function showDispatchNotice(data) {
    if(!await ownsDispatchNotice(data))return;
    const icon=new URL('./assets/branding/ag-data-solutions-icon-v2026080925-192.png',self.registration.scope).href;
    return self.registration.showNotification('New dispatch call',{
        body:'Open AgMetric to review your dispatch call.',icon,badge:icon,tag:'dispatch-'+data.dispatchCall,
        data:{type:'aura_dispatch_call',dispatchCall:data.dispatchCall,recipient:data.recipient,farm:'10-PH'},
        requireInteraction:true,renotify:false
    });
}

function postDispatchNotice(client,data) {
    client.postMessage({type:'GNC_OPEN_DISPATCH_CALL',dispatchCall:data.dispatchCall,recipient:data.recipient});
}

async function openDispatchNotice(data) {
    if(!await ownsDispatchNotice(data))return;
    const windows=await clients.matchAll({type:'window',includeUncontrolled:true});
    const roots=windows.filter(client=>isProductionShellUrl(client.url));
    const client=roots.find(candidate=>!cameraCaptureBlocked(candidate.id));
    if(client) {
        postDispatchNotice(client,data);
        return client.focus();
    }
    if(roots.length) {
        for(const candidate of roots)postDispatchNotice(candidate,data);
        return;
    }
    const target=new URL(APP_SHELL_URL,self.registration.scope);
    target.searchParams.set('dispatchCall',data.dispatchCall);
    return clients.openWindow?.(target.href);
}

async function releaseDispatchCapture(event) {
    const client=await clients.get(event.source.id);
    if(client && isProductionShellUrl(client.url))client.postMessage({type:'GNC_DISPATCH_CAPTURE_RELEASED'});
}

self.addEventListener('message',handleDispatchOwnerMessage);
self.addEventListener('message',event=>{
    if(event.data?.type==='CAMERA_CAPTURE_STATE' && event.data.active===false && event.source?.id) {
        event.waitUntil(releaseDispatchCapture(event));
    }
});
