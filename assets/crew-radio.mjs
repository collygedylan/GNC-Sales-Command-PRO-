var m=`:host {
    display:block;
    color-scheme:dark;
    background:#081c12;
    color:#edfff5;
    font:500 14px/1.35 system-ui,sans-serif;
    text-align:left;
    -webkit-font-smoothing:antialiased;
}
:host([hidden]),[hidden] {display:none!important}
* {box-sizing:border-box}
section {
    max-width:880px;
    margin:0 auto;
    padding:18px clamp(14px,3vw,26px);
    background:linear-gradient(115deg,#103220,#0b251a);
    border-bottom:1px solid #31583f;
}
header,.hold,[data-replay] {display:flex;align-items:center;gap:10px}
svg {width:28px;height:28px;stroke:currentColor;stroke-width:2.6;stroke-linecap:round;fill:none;color:#85efb2;flex:none}
.mark {width:36px;height:36px}
h2 {font-size:20px;line-height:1.1;letter-spacing:-.035em;margin:0;font-weight:750}
small,label span {color:#abccba;font-size:10px;text-transform:uppercase;font-weight:750;letter-spacing:.14em}
button,select {font:inherit;cursor:pointer;min-height:44px;border-radius:12px;color:inherit}
button {
    margin-left:auto;
    padding:8px 15px;
    font-size:13px;
    font-weight:700;
    color:#a5f9c8;
    background:#164b34;
    border:1px solid #408562;
}
button:disabled {opacity:.7}
button:active {background:#226343}
:focus-visible {outline:3px solid #a5f9c8;outline-offset:2px}
.blocked,[data-enabled] {
    margin-left:auto;
    border:1px solid #385c48;
    border-radius:28px;
    font-size:12px;
    color:#c0d9ca;
    background:#112e21;
    padding:6px 12px;
}
[data-enabled]::before,[data-status]::before {content:"";display:inline-block;width:7px;height:7px;background:#79eda7;border-radius:50%;margin-right:7px}
[data-hint] {margin:9px 0 0;color:#c9e9d6;font-size:clamp(11px,3vw,13px)}
[data-hint]:empty {display:none}
.deck {display:grid;grid-template-columns:minmax(160px,1fr) minmax(125px,.8fr) minmax(208px,1.1fr) 52px;gap:16px;align-items:center;margin-top:15px}
label {display:grid;gap:4px;min-width:0}
select {width:100%;padding:0 10px;background:#081c12;border:1px solid #43664f;font-weight:650;text-overflow:ellipsis}
[data-status] {font-size:13px;color:#c8e9d6;overflow-wrap:anywhere}
[data-state="busy"] {color:#ffdc97}
[data-state="busy"]::before {background:#ffce76}
[data-state="talking"] {color:#85efb2;font-weight:750}
[data-state="talking"]::before {box-shadow:0 0 0 4px #85efb22b}
.ring {
    width:50px;height:50px;display:grid;place-items:center;border-radius:50%;
    background:conic-gradient(#85efb2 calc(var(--remaining,1)*1turn),#264c37 0);
}
.ring span {
    display:grid;place-items:center;background:#0c261a;
    border-radius:50%;width:44px;height:44px;font-variant-numeric:tabular-nums;font-weight:750;
}
[data-replay] {margin-top:12px;border-top:1px solid #345441;padding-top:10px}
[data-replay] span {overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
[data-replay] button {min-width:78px}
@media(max-width:720px) {
    section {padding:12px}
    .deck {grid-template-columns:minmax(0,1fr) minmax(0,1fr) 50px;gap:10px;margin-top:10px}
    [data-status] {grid-column:2/4;text-align:right;padding-top:16px}
    .hold {grid-column:1/3}
    h2 {font-size:17px}
    header {gap:7px}
    .mark {width:28px}
    button,.blocked {font-size:12px;padding:8px 10px}
    header button {max-width:55%}
}
@media(max-height:500px) {
    section {padding:6px 12px}
    .deck {margin-top:4px}
    small,label span {display:none}
}
`;function f(o,e){let a=o.querySelector("[data-enable]"),t=o.querySelector("[data-hint]"),n=e.permission==="denied";a.hidden=e.needsHomeScreenInstall||!e.supported||e.subscribed,a.classList.toggle("blocked",n),a.textContent=n?"Radio alerts off \u2014 tap to fix":"Turn On Crew Radio",o.querySelector("[data-enabled]").hidden=!e.subscribed,t.textContent=e.needsHomeScreenInstall?"Tap Share \u2192 Add to Home Screen for locked-phone dings":"",!e.supported&&!e.needsHomeScreenInstall&&(t.textContent="Radio alerts unavailable on this device")}async function g(){let o=window.AudioContext||window.webkitAudioContext;if(!o)return;let e=new o;try{await e.resume();let a=e.createBufferSource();a.buffer=e.createBuffer(1,1,e.sampleRate),a.connect(e.destination);let t=new Promise(n=>{a.onended=n});a.start(),await t}finally{await e.close()}}function u(o,e){let a=o.querySelector("[data-enable]"),t=o.querySelector("[data-hint]"),n=0;async function i(){let d=++n,l=await getWalkiePushStatus();return!e.aborted&&d===n&&f(o,l),l}function r(d){e.aborted||(t.textContent="Could not enable alerts. Try again."),batteryRuntimeError(d)}async function s(){if(a.classList.contains("blocked")){t.textContent="Allow notifications in browser or device settings, then return here.";return}a.disabled=!0;try{let d=enrollMandatoryWalkiePush(!0);g().catch(batteryRuntimeError);let l=await d,c=await i();!l&&!c.subscribed&&c.permission==="granted"&&(t.textContent="Registration pending. Try again in a minute.")}finally{a.disabled=!1}}a.addEventListener("click",()=>{s().catch(r)},{signal:e}),window.addEventListener("focus",()=>{i().catch(r)},{signal:e}),i().catch(r)}var x=[["All Farm",/^all (farm|call)$/i],["Park Hill",/^park hill$/i],["Docks",/^docks(?: \d+)?$/i],["Shipping",/^shipping(?: \d+)?$/i],["Pulling",/^pulling(?: \d+)?$/i]];function w(o){let e=o.conversations.filter(n=>n.is_group),a=e.find(n=>/^shipping\s*\/\s*docks(?: \d+)?$/i.test(n.title)),t=x.map(([n,i])=>{let r=e.find(s=>i.test(s.title));return!r&&n==="All Farm"&&(r=e.find(s=>s.title===o.farm+" All")),!r&&a&&["Docks","Shipping"].includes(n)?[a.id,n+" \xB7 shared 154"]:[r?.id||"",n]});for(let n of o.conversations)t.some(([i])=>i===n.id)||t.push([n.id,commConversationName(n)]);return t}function y(o,e){let a=w(e),t=eligibleCommPeople("voice").map(i=>[i.username,i.name]),n=JSON.stringify([a,t]);if(o.dataset.options!==n){o.dataset.options=n,o.replaceChildren(new Option("Choose channel","")),o.options[0].disabled=!0;for(let[r,s]of a){let d=new Option(s,r);d.disabled=!r,o.add(d)}let i=document.createElement("optgroup");i.label="Direct \xB7 1-on-1",t.length||i.append(new Option("No recipients","")),i.disabled=!t.length;for(let[r,s]of t)i.append(new Option("Direct \xB7 "+s,"direct:"+r));o.append(i)}o.value=e.selected||"",o.disabled=e.opening||["live","starting","sending"].includes(bloomscapesWalkiePhase)}function v(o,e){let a=e.status?.match(/^(.+?) speaking · /)?.[1],t=/channel busy|floor interrupted/i.test(e.status||""),n=bloomscapesWalkiePhase==="live",i=o.querySelector("[data-status]"),r="Channel ready";e.selected||(r="Choose a channel"),a&&(r=(getBloomscapesCommPerson(a)?.name||a)+" talking\u2026"),n&&(r="You\u2019re talking\u2026"),t&&(r="Channel busy"),i.dataset.state=t?"busy":n||a?"talking":"ready",i.textContent!==r&&(i.textContent=r)}function k(o){let e=bloomscapesWalkieCapture?.recording,a=e?Math.max(0,30-Math.floor((Date.now()-e.startedAt)/1e3)):30,t=o.querySelector("[data-count]");t.textContent=a+"s",t.parentElement.style.setProperty("--remaining",String(a/30))}function h(o,e){let a=o.querySelector("select");return a.addEventListener("change",()=>{let t=a.value;if(!t)return;(t.startsWith("direct:")?chooseBloomscapesCommPeople([t.slice(7)],"","voice"):selectBloomscapesConversation(t)).catch(reportBloomscapesRadioInboxFailure)},{signal:e}),()=>{y(a,bloomscapesCommState),v(o,bloomscapesCommState),k(o)}}var C=`<section aria-label="Crew Radio">
    <header>
        <svg class="mark" viewBox="0 0 32 32" aria-hidden="true">
            <path d="M4 14v4m6-9v14m6-20v26m6-19v12m6-8v4"/>
        </svg>
        <div><small>AgMetric</small><h2>Crew Radio</h2></div>
        <button data-enable type="button" hidden>Turn On Crew Radio</button>
        <span data-enabled hidden>Alerts on</span>
    </header>
    <p data-hint role="status"></p>
    <div class="deck">
        <label><span>Channel</span><select aria-label="Radio channel"></select></label>
        <div data-status role="status"></div>
        <div class="hold"><slot></slot></div>
        <div class="ring" aria-label="Time remaining"><span data-count>30s</span></div>
    </div>
    <div data-replay hidden>
        <svg viewBox="0 0 32 32" aria-hidden="true"><path d="M4 13v6m6-11v16m6-13v10m6-16v22m6-14v6"/></svg>
        <span></span><button type="button">Play</button>
    </div>
</section>`,S=`@layer dispatch {
#view-push-to-talk [data-crew-radio] .radio-transmitter {
    display:flex!important; align-items:center; padding:0!important; gap:8px; width:100%;
}
#view-push-to-talk [data-crew-radio] [data-comm-talk] {
    display:flex!important; align-items:center; justify-content:center; gap:10px;
    touch-action:none!important; user-select:none; -webkit-touch-callout:none;
    width:100%!important; height:56px!important; min-width:0!important;
    padding:0 10px!important; border-radius:15px!important; letter-spacing:.04em;
    color:#082c1e!important; background:#85efb2!important; font:800 13px system-ui!important;
}
#view-push-to-talk [data-crew-radio] [data-comm-talk]:disabled {opacity:.48}
#view-push-to-talk [data-crew-radio] [data-comm-talk][data-phase="live"] {
    background:#124e36!important; color:#c4ffda!important; box-shadow:inset 0 0 0 2px #85efb2;
}
#view-push-to-talk [data-crew-radio] [data-comm-talk] svg {width:24px!important;height:24px!important}
#view-push-to-talk [data-crew-radio] [data-comm-cancel-record]:not([hidden]) {
    color:#f8fff9!important; padding:4px!important; min-width:44px; font-size:12px!important;
}
#view-push-to-talk [data-crew-radio] [hidden] { display:none!important; }
#view-push-to-talk [data-comm-hub]:has([data-crew-radio]) [data-radio-channels] {display:none!important}
}`;function R(o,e){let a=o.querySelector("[data-replay]"),t=a.querySelector("button"),n=null;function i(){let{selected:r,threads:s}=bloomscapesCommState;!n&&bloomscapesCommPlayback?.id&&(n={channelId:r,callId:bloomscapesCommPlayback.id});let d=n?.channelId===r&&s[r]?.rows?.find(p=>p.id===n.callId&&p.type==="voice");if(a.hidden=!d,!d)return;let l=bloomscapesCommPlayback?.id===d.id&&bloomscapesRadioInbox.audio?.paused===!1,c=getBloomscapesCommPerson(d.sender)?.name||d.sender;a.querySelector("span").textContent=c+" \xB7 "+Math.ceil(d.duration_ms/1e3)+"s",t.textContent=l?"Pause":"Play"}return t.addEventListener("click",()=>{a.hidden||n.channelId!==bloomscapesCommState.selected||playBloomscapesCommVoice(n.callId).then(i).catch(reportBloomscapesRadioInboxFailure)},{signal:e}),{render:i,showReplay(r){n=r,i()}}}function z(o){let e=o.querySelector(".radio-transmitter"),a=e.parentElement,t=document.createElement("div");t.dataset.crewRadio="",t.style.flex="0 0 auto";let n=document.createElement("style");n.textContent=S;let i=t.attachShadow({mode:"open"});i.innerHTML="<style>"+m+"</style>"+C,t.append(n,e),o.prepend(t);let r=new AbortController,{signal:s}=r,d=h(i,s),l=R(i,s);u(i,s);function c(){t.hidden=bloomscapesCommState.voiceAccess==="HIDDEN",!t.hidden&&(d(),l.render())}let p=new MutationObserver(c);return p.observe(o,{childList:!0,subtree:!0,attributes:!0,attributeFilter:["data-phase","data-mode","data-thread-open"]}),c(),{showReplay:l.showReplay,dispose(){r.abort(),p.disconnect(),(e.contains(document.activeElement)||bloomscapesWalkieCapture)&&stopBloomscapesWalkie(!0),a.append(e),t.remove()}}}export{z as mountCrewRadio};
