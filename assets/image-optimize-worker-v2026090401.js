if (typeof document!=='undefined') {
        "use strict";(()=>{function z(t,a,e){if(a+14>e||t.getUint32(a)!==1165519206)return 1;let r=a+6,i=t.getUint16(r)===18761,n=d=>t.getUint16(d,i),o=r+t.getUint32(r+4,i);if(o+2>e||n(r+2)!==42)return 1;let c=n(o);for(let d=0;d<c;d++){let u=o+2+d*12;if(u+12>e)break;if(n(u)===274&&n(u+2)===3)return n(u+8)}return 1}async function U(t,a){let e=new DataView(await t.slice(0,262144).arrayBuffer()),r=1;if(e.byteLength<4||e.getUint16(0)!==65496)return{};for(let i=2;i+4<=e.byteLength;){let n=e.getUint16(i),o=e.getUint16(i+2),c=i+2+o;if(o<2||c>e.byteLength||n===65498)break;if(n===65505&&r===1&&(r=z(e,i+4,c)),n>=65472&&n<=65475&&o>=8){let d=e.getUint16(i+7),u=e.getUint16(i+5),y=Math.min(1,a/Math.max(d,u)),x=r>=5&&r<=8;return{resizeWidth:Math.max(1,Math.round((x?u:d)*y)),resizeHeight:Math.max(1,Math.round((x?d:u)*y))}}i=c}return{}}async function w(t,a=1280){let e=await U(t,a);return createImageBitmap(t,{imageOrientation:"from-image",resizeQuality:"medium",...e})}function b(t,a,e){let r=Math.min(1,e/Math.max(t,a)),i=typeof document>"u"?new OffscreenCanvas(1,1):document.createElement("canvas");return i.width=Math.max(1,Math.round(t*r)),i.height=Math.max(1,Math.round(a*r)),i}function h(t){t.width=0,t.height=0}async function O(t,a){if(typeof ImageCapture=="function"&&ImageCapture.prototype.takePhoto)try{return await new ImageCapture(a).takePhoto()}catch(e){if(a.readyState!=="live")throw e}if(!t.videoWidth||!t.videoHeight)throw Error("Preview unavailable");return t}function P(t){let a=b(t.width,t.height,192);try{let e=a.getContext("2d");return e.drawImage(t,0,0,a.width,a.height),e.getImageData(0,0,a.width,a.height)}finally{h(a)}}function j(t,a){let{canvas:e}=t;return{frame:t.getImageData(0,0,e.width,e.height),small:P(e),focus:a}}async function k(t,{signal:a,url:e}){let r=new Worker(e,{name:"plant-portrait"}),i,n;try{return await new Promise((o,c)=>{n=()=>c(Error("Portrait interrupted")),r.onmessage=d=>o(d.data),r.onerror=r.onmessageerror=n,a.addEventListener("abort",n,{once:!0}),i=setTimeout(n,5e3),r.postMessage(t,t.blob?[]:[t.frame.data.buffer,t.small.data.buffer])})}finally{clearTimeout(i),a.removeEventListener("abort",n),r.terminate()}}function E(t,a){let e=t===a?a.videoWidth:t.width,r=t===a?a.videoHeight:t.height,i=b(e,r,1920);try{let n=i.getContext("2d",{alpha:!1,willReadFrequently:!0});return n.drawImage(t,0,0,i.width,i.height),n}catch(n){throw h(i),n}finally{t!==a&&t.close()}}async function S(t){let a=b(t.width,t.height,144);try{return a.getContext("2d").drawImage(t,0,0,a.width,a.height),a.convertToBlob?await a.convertToBlob({type:"image/jpeg",quality:.78}):await new Promise(e=>a.toBlob(e,"image/jpeg",.78))}finally{h(a)}}function C({blob:t,preview:a,ms:e}){if(!t?.size||!a?.size)throw Error("JPEG unavailable");return{preview:a,file:new File([t],Date.now()+".jpg",{type:t.type}),ms:e}}async function g(t,a){let{video:e,signal:r,portrait:i,focus:n}=a,o=E(t,e);try{if(r.aborted)throw Error("Capture canceled");let c=i?await k(j(o,n),a):null;c&&o.putImageData(c.frame,0,0);let d=await new Promise(u=>o.canvas.toBlob(u,"image/jpeg",.94));return C({blob:d,preview:await S(o.canvas),ms:c?.ms??null})}finally{h(o.canvas)}}async function T(t){let{video:a,track:e,signal:r,portrait:i,focus:n}=t,o=await O(a,e);if(r.aborted)throw Error("Capture canceled");if(o===a)return g(a,t);if(typeof OffscreenCanvas=="function"&&i){let c=await k({blob:o,portrait:i,focus:n},t);if(!c.fallback)return C(c)}try{let c=await w(o,1920);return g(c,t)}catch{if(r.aborted||e.readyState!=="live")throw Error("Capture canceled");return g(a,t)}}var I={audio:!1,video:{facingMode:{ideal:"environment"},width:{ideal:2560},height:{ideal:1920},frameRate:{ideal:30,max:30}}},W=`
dialog[data-rapid-camera][open]{display:flex;flex-direction:column;gap:8px;box-sizing:border-box;
 width:100vw;height:100vh;height:100dvh;max-width:none;max-height:none;margin:0;border:0;
 padding:max(10px,env(safe-area-inset-top)) 12px max(12px,env(safe-area-inset-bottom));
 background:linear-gradient(#103220,#081c12);color:#fff;font:600 15px system-ui}
[data-rapid-camera] header,[data-lens],[data-shots]{display:flex;align-items:center;gap:8px}
[data-rapid-camera] header{justify-content:space-between}
[data-rapid-camera] button:not([hidden]){min-height:44px;border-radius:24px;background:#185943;color:white;padding:8px 14px}
[data-rapid-camera] button:disabled{opacity:.48}
[data-rapid-camera] [data-preview]{position:relative;flex:1;min-height:0;background:#04150e;border-radius:18px;overflow:hidden}
[data-rapid-camera] video{width:100%;height:100%;object-fit:contain}
[data-rapid-camera] [data-ring]{position:absolute;border:2px solid #e2ff83;width:54px;height:54px;border-radius:50%;transform:translate(-50%,-50%);pointer-events:none}
[data-rapid-camera] [role=status]{position:absolute;bottom:8%;left:5%;width:90%;background:#081c12dc;border-radius:16px;text-align:center}
[data-rapid-camera] [role=status]:not(:empty){padding:10px}
[data-lens]{justify-content:center;flex-wrap:wrap}
[data-rapid-camera] [data-snap]{height:64px;min-width:64px;background:white!important;color:#103220!important;border:4px double #103220}
[data-shots]{overflow:auto;flex-shrink:0}
[data-shots] div{display:flex;align-items:center;gap:2px}
[data-shots] img{object-fit:cover;width:58px;height:54px;border-radius:9px}
`;function l(t){return t.valid()&&!document.hidden&&!t.paused}function f(t){clearTimeout(t.idle),t.snap.disabled=t.zoom.hidden=t.torch.hidden=!0,t.abort?.abort(),t.track&&(t.track.onended=null),t.track=null,t.focus=null,t.video.srcObject?.getTracks().forEach(a=>a.stop()),t.video.srcObject=null}function s(t,a){t.paused=!0,f(t),t.status.textContent=a,t.resume.hidden=!1}function v(t){clearTimeout(t.idle),l(t)&&(t.idle=setTimeout(()=>s(t,"Camera paused to save battery."),9e4))}function R(t,a,e,r){let{track:i}=t;a.hidden=!r,a.onclick=()=>A(t,a,e,i)}async function A(t,a,e,r){if(!l(t)||r!==t.track)return;let i=r.getSettings()[e],n=e==="torch"?!i:i>=2?1:2;try{if(await r.applyConstraints({advanced:[{[e]:n}]}),r!==t.track)return;a.textContent=e==="zoom"?n+"\xD7":n?"Torch on":"Torch"}catch{r===t.track&&(a.hidden=!0)}}function p(t,a){if(t.track===a&&(f(t),!!l(t))){if(++t.recoveries>2)return s(t,"Camera interrupted. Tap Resume.");t.status.textContent="Reconnecting\u2026",m(t)}}function H(t,a){let[e]=a.getVideoTracks();if(!l(t)||!e||e.readyState!=="live"){a.getTracks().forEach(i=>i.stop()),l(t)&&s(t,"No live camera. Tap Resume.");return}t.track=e,t.abort=new AbortController,e.onended=()=>p(t,e),t.video.srcObject=a;let r=e.getCapabilities?.()||{};t.zoom.textContent=(e.getSettings?.().zoom||1)+"\xD7",t.torch.textContent="Torch",R(t,t.zoom,"zoom",r.zoom?.min<=1&&r.zoom.max>=2),R(t,t.torch,"torch",r.torch),t.video.play().catch(()=>{t.track===e&&s(t,"Preview interrupted. Tap Resume.")}),v(t)}async function m(t){if(!(!l(t)||t.starting||t.track)){t.starting=!0,t.resume.hidden=!0,t.status.textContent="Opening camera\u2026",v(t);try{let a=await navigator.mediaDevices.getUserMedia(I);H(t,a)}catch{l(t)&&s(t,"Allow camera access for AgMetric, then tap Resume.")}finally{t.starting=!1}}}function B(t){!l(t)||t.track?.readyState!=="live"||!t.video.videoWidth||(t.snap.disabled=t.busy,t.status.textContent="")}function D(t,a){let{video:e,track:r,ring:i}=t;if(!r||!e.videoWidth)return;let n=Math.min(e.clientWidth/e.videoWidth,e.clientHeight/e.videoHeight),o=.5+(a.offsetX-e.clientWidth/2)/(e.videoWidth*n),c=.5+(a.offsetY-e.clientHeight/2)/(e.videoHeight*n);o<0||o>1||c<0||c>1||(t.focus={x:o,y:c},i.style.left=a.offsetX+"px",i.style.top=a.offsetY+"px",i.hidden=!1,clearTimeout(t.fade),t.fade=setTimeout(()=>i.hidden=!0,1200),navigator.mediaDevices.getSupportedConstraints?.().pointsOfInterest&&r.applyConstraints({advanced:[{pointsOfInterest:[t.focus]}]}).catch(()=>{r===t.track&&(t.status.textContent="Automatic focus \xB7 portrait point set")}))}function L(t){t.strip.replaceChildren(),t.shots.forEach(({url:a},e)=>{let r=document.createElement("div");r.innerHTML='<img alt="Shot"><button>\xD7</button><button>Retake</button>',r.firstChild.src=a,r.children[1].setAttribute("aria-label","Remove shot "+(e+1)),r.children[1].onclick=()=>{t.busy||(URL.revokeObjectURL(a),t.shots.splice(e,1),L(t))},r.lastChild.onclick=()=>M(t,e),t.strip.append(r)}),t.strip.scrollLeft=t.strip.scrollWidth,t.use.textContent="Use Photos ("+t.shots.length+")",t.use.disabled=!t.shots.length}async function M(t,a){if(!t.valid())return t.close();if(t.busy||t.snap.disabled||!l(t))return;t.recoveries=0;let{track:e}=t;if(e.readyState!=="live")return p(t,e);t.busy=t.snap.disabled=t.use.disabled=!0;try{let{file:r,preview:i,ms:n}=await T({...t,signal:t.abort.signal});if(!l(t)||e!==t.track)return;n!==null&&(t.d.dataset.portraitMs=String(n));let o={file:r,url:URL.createObjectURL(i)},c=a??(t.multiple?t.shots.length:0);t.shots[c]&&URL.revokeObjectURL(t.shots[c].url),t.shots[c]=o,L(t)}catch{e===t.track&&(t.status.textContent="Could not capture. Retry or turn Portrait off.")}finally{t.busy=!1,t.use.disabled=!t.shots.length,t.snap.disabled=!l(t)||t.track?.readyState!=="live"||!t.video.videoWidth}}function F(t){t.video.onplaying=t.video.onloadeddata=()=>B(t),t.video.onerror=()=>{t.track&&p(t,t.track)},t.video.onclick=r=>D(t,r),t.snap.onclick=()=>M(t),t.resume.onclick=()=>{t.paused=!1,t.recoveries=0,m(t)},t.use.onclick=()=>{t.busy||!t.shots.length||(t.valid()&&t.accept(t.shots.map(r=>r.file)),t.close())};let a=t.d.querySelector("[data-portrait]");a.onclick=()=>{t.portrait=!t.portrait,a.textContent="\u2728 Portrait: "+(t.portrait?"ON":"OFF"),a.setAttribute("aria-pressed",String(t.portrait))},t.d.addEventListener("click",()=>v(t));let e=()=>{if(document.hidden)return f(t);if(!t.valid())return t.close();if(t.track&&t.track.readyState!=="live")return p(t,t.track);m(t)};document.addEventListener("visibilitychange",e),t.cleanup=()=>{document.removeEventListener("visibilitychange",e),f(t),clearTimeout(t.fade),t.strip.replaceChildren(),t.shots.splice(0).forEach(r=>URL.revokeObjectURL(r.url))}}function q(t){let{d:a}=t;a.insertAdjacentHTML("beforeend",`<style>${W}</style>
      <div data-preview><video playsinline muted autoplay></video><span data-ring hidden></span><div role="status"></div></div>
      <div data-shots></div>
      <div data-lens><button data-portrait aria-pressed="true">\u2728 Portrait: ON</button>
      <button data-zoom hidden>1\xD7</button><button data-torch hidden>Torch</button></div>
      <div data-lens><button data-resume hidden>Resume</button><button data-snap disabled>Capture</button><button data-use disabled>Use Photos (0)</button></div>`);let e=r=>a.querySelector(r);Object.assign(t,{video:e("video"),status:e("[role=status]"),ring:e("[data-ring]"),zoom:e("[data-zoom]"),torch:e("[data-torch]"),strip:e("[data-shots]"),snap:e("[data-snap]"),resume:e("[data-resume]"),use:e("[data-use]"),portrait:!0,shots:[],recoveries:0,busy:!1}),t.video.muted=!0,F(t),m(t)}globalThis.AgMetricCamera={mountPortrait:q};})();

    } else if (self.name==='plant-portrait') {
        "use strict";(()=>{function B(e,t,n){if(t+14>n||e.getUint32(t)!==1165519206)return 1;let a=t+6,o=e.getUint16(a)===18761,r=i=>e.getUint16(i,o),s=a+e.getUint32(a+4,o);if(s+2>n||r(a+2)!==42)return 1;let c=r(s);for(let i=0;i<c;i++){let f=s+2+i*12;if(f+12>n)break;if(r(f)===274&&r(f+2)===3)return r(f+8)}return 1}async function z(e,t){let n=new DataView(await e.slice(0,262144).arrayBuffer()),a=1;if(n.byteLength<4||n.getUint16(0)!==65496)return{};for(let o=2;o+4<=n.byteLength;){let r=n.getUint16(o),s=n.getUint16(o+2),c=o+2+s;if(s<2||c>n.byteLength||r===65498)break;if(r===65505&&a===1&&(a=B(n,o+4,c)),r>=65472&&r<=65475&&s>=8){let i=n.getUint16(o+7),f=n.getUint16(o+5),g=Math.min(1,t/Math.max(i,f)),u=a>=5&&a<=8;return{resizeWidth:Math.max(1,Math.round((u?f:i)*g)),resizeHeight:Math.max(1,Math.round((u?i:f)*g))}}o=c}return{}}async function M(e,t=1280){let n=await z(e,t);return createImageBitmap(e,{imageOrientation:"from-image",resizeQuality:"medium",...n})}function x(e,t,n){let a=Math.min(1,n/Math.max(e,t)),o=typeof document>"u"?new OffscreenCanvas(1,1):document.createElement("canvas");return o.width=Math.max(1,Math.round(e*a)),o.height=Math.max(1,Math.round(t*a)),o}function b(e){e.width=0,e.height=0}function D(e){let t=x(e.width,e.height,192);try{let n=t.getContext("2d");return n.drawImage(e,0,0,t.width,t.height),n.getImageData(0,0,t.width,t.height)}finally{b(t)}}function v(e,t){let{canvas:n}=e;return{frame:e.getImageData(0,0,n.width,n.height),small:D(n),focus:t}}function C(e,t){let n=e===t?t.videoWidth:e.width,a=e===t?t.videoHeight:e.height,o=x(n,a,1920);try{let r=o.getContext("2d",{alpha:!1,willReadFrequently:!0});return r.drawImage(e,0,0,o.width,o.height),r}catch(r){throw b(o),r}finally{e!==t&&e.close()}}async function P(e){let t=x(e.width,e.height,144);try{return t.getContext("2d").drawImage(e,0,0,t.width,t.height),t.convertToBlob?await t.convertToBlob({type:"image/jpeg",quality:.78}):await new Promise(n=>t.toBlob(n,"image/jpeg",.78))}finally{b(t)}}function j(e,t,n,a){let o=new Uint8Array(t*n),r=a?.x??.5,s=a?.y??.43;for(let c=0;c<n;c++){let i=c/n,f=(i-s)/.43,g=i>s+.17&&i<s+.51;for(let u=0;u<t;u++){let l=c*t+u,h=(u/t-r)/.41,m=e[4*l],w=e[4*l+1],p=e[4*l+2],d=Math.min(1,Math.max(0,(2*w-m-p)/50)),y=Math.max(0,Math.min(1,(m-w)/55,(m-p+45)/70)),E=1-h*h-f*f,I=g?.47-(i-s)*.36-Math.abs(u/t-r)*1.65:-1,U=Math.max(E-.42+.59*Math.max(d,y),I);o[l]=Math.max(0,Math.min(255,128+U*620))}}return o}function L(e){return Array.from({length:24},(t,n)=>{let a=e*Math.sqrt(n/24);return{x:Math.round(Math.cos(n*2.399963)*a),y:Math.round(Math.sin(n*2.399963)*a)}})}function O(e,t,n,a){let o=new Uint8ClampedArray(e.length);for(let r=0;r<a;r++){let s=L(2+Math.round(5*(1-r/a)));for(let c=0;c<n;c++){let i=r*n+c;t[i]!==255&&S(e,t,o,i,n,a,c,r,s)}}return o}function S(e,t,n,a,o,r,s,c,i){let f=0,g=0,u=0,l=0;for(let h=0;h<i.length;h++){let m=Math.max(0,Math.min(o-1,s+i[h].x)),p=Math.max(0,Math.min(r-1,c+i[h].y))*o+m,d=255-t[p];f+=d*e[4*p],g+=d*e[4*p+1],u+=d*e[4*p+2],l+=d}n[4*a]=f/l,n[4*a+1]=g/l,n[4*a+2]=u/l}function R(e,t,n,a){let{data:o,width:r,height:s}=e,c=t.data,i=t.width/r;for(let f=0;f<s;f++){let g=Math.floor(f*t.height/s)*t.width;for(let u=0;u<r;u++){let l=g+Math.floor(u*i),h=4*(f*r+u),m=4*l;if(!n[l]){o[h]=a[m],o[h+1]=a[m+1],o[h+2]=a[m+2];continue}let w=o[h+1]-c[m+1],p=Math.min(1,n[l]*(1+Math.abs(w)*.015)*.003922),d=Math.min(5,Math.max(-5,w*.12)),y=1-p;o[h]=a[m]*y+(o[h]+d)*p,o[h+1]=a[m+1]*y+(o[h+1]+d)*p,o[h+2]=a[m+2]*y+(o[h+2]+d)*p}}}function k({frame:e,small:t,focus:n}){let a=performance.now(),o=j(t.data,t.width,t.height,n),r=O(t.data,o,t.width,t.height);return R(e,t,o,r),{frame:e,ms:performance.now()-a}}async function T({blob:e,focus:t,portrait:n}){let a=await M(e,1920),o=C(a);try{let r=null;if(n){let c=k(v(o,t));o.putImageData(c.frame,0,0),r=c.ms}let s=await o.canvas.convertToBlob({type:"image/jpeg",quality:.94});self.postMessage({blob:s,preview:await P(o.canvas),ms:r})}finally{b(o.canvas)}}self.onmessage=({data:e})=>{if(e.blob){T(e).catch(()=>self.postMessage({fallback:!0}));return}let t=k(e);self.postMessage(t,[t.frame.data.buffer])};})();

    } else {
        /** @param {object} bitmap Decoded photo. @param {number} width Target width.
 * @param {number} height Target height. @param {string} type Encoder. @param {number} quality JPEG quality. @returns {Promise<Blob>} Compressed frame. */
async function encodeWorkerFrame(bitmap,width,height,type,quality) {
    const canvas = new OffscreenCanvas(width, height);
    try {
        const context = canvas.getContext('2d', { alpha: false, desynchronized: true });
        if (!context) throw new Error('Image canvas unavailable.');
        context.imageSmoothingEnabled = true;
        context.imageSmoothingQuality = 'high';
        context.fillStyle = '#ffffff';
        context.fillRect(0, 0, width, height);
        context.drawImage(bitmap, 0, 0, width, height);
        return await encodePhotoJpeg(canvas, type,quality);
    } finally {
        canvas.width = 0;
        canvas.height = 0;
    }
}

function photoOrientation(view,start,end) {
    if (start+14>end || view.getUint32(start)!==0x45786966) return 1;
    const base=start+6;
    const little=view.getUint16(base)===0x4949;
    const word=offset=>view.getUint16(offset,little);
    const directory=base+view.getUint32(base+4,little);
    if (directory+2>end || word(base+2)!==42) return 1;
    const count=word(directory);
    for (let n=0;n<count;n++) {
        const entry=directory+2+n*12;
        if (entry+12>end) break;
        if (word(entry)===274 && word(entry+2)===3) return word(entry+8);
    }
    return 1;
}

async function photoResizeOptions(blob,edge) {
    const view=new DataView(await blob.slice(0,262144).arrayBuffer());
    let orientation=1;
    if (view.byteLength<4 || view.getUint16(0)!==0xffd8) return {};
    for (let p=2;p+4<=view.byteLength;) {
        const marker=view.getUint16(p);
        const length=view.getUint16(p+2);
        const end=p+2+length;
        if (length<2 || end>view.byteLength || marker===0xffda) break;
        if (marker===0xffe1 && orientation===1) orientation=photoOrientation(view,p+4,end);
        if (marker>=0xffc0 && marker<=0xffc3 && length>=8) {
            const w=view.getUint16(p+7);
            const h=view.getUint16(p+5);
            const scale=Math.min(1,edge/Math.max(w,h));
            const swap=orientation>=5 && orientation<=8;
            return {resizeWidth:Math.max(1,Math.round((swap?h:w)*scale)),
                resizeHeight:Math.max(1,Math.round((swap?w:h)*scale))};
        }
        p=end;
    }
    return {};
}

/** @param {Blob} blob Camera original. @param {number} maxWidth Longest oriented edge.
 * @returns {Promise<ImageBitmap>} Caller owns the resulting bitmap. */
async function decodeResizedPhotoBitmap(blob, maxWidth = 1280) {
    const dimensions=await photoResizeOptions(blob,maxWidth);
    return createImageBitmap(blob,{imageOrientation:'from-image',resizeQuality:'medium',...dimensions});
}

;
function detectImageEncoding(bytes = new Uint8Array()) {
    if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
    if (bytes.length >= 12
        && String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF'
        && String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP') return 'image/webp';
    return '';
}


;
/* Plant-photo optimizer. Produces one bounded display image and two static thumbnails. */
const DISPLAY_MAX_EDGE = 1280;
const DISPLAY_MAX_BYTES = 225_280;
const THUMBNAIL_LIMITS = Object.freeze({ 144: 81_920, 320: 163_840 });

async function blobHasEncoding(blob, expectedType) {
  const bytes = new Uint8Array(await blob.slice(0, 16).arrayBuffer());
  return detectImageEncoding(bytes) === expectedType;
}

function fitDimensions(width, height, maxEdge) {
  const edge = Math.max(width, height);
  const scale = edge > maxEdge ? maxEdge / edge : 1;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

async function encodePhotoJpeg(canvas, type,quality) {
  const blob = await canvas.convertToBlob({ type, quality });
  if (!(blob instanceof Blob) || !blob.size || !(await blobHasEncoding(blob, type))) {
    throw new Error('IMAGE_ENCODER_UNAVAILABLE');
  }
  return blob;
}

async function encodeBounded(bitmap, target, type, maxBytes,quality=0.80) {
  let width = target.width;
  let height = target.height;
  for (let resizeAttempt = 0; resizeAttempt < 4; resizeAttempt += 1) {
    const blob = await encodeWorkerFrame(bitmap,width,height,type,quality);
    if (blob.size <= maxBytes) return { blob, width, height };
    const shrink = Math.max(0.62, Math.min(0.88, Math.sqrt(maxBytes / blob.size) * 0.94));
    width = Math.max(1, Math.round(width * shrink));
    height = Math.max(1, Math.round(height * shrink));
  }
  throw new Error('PHOTO_COMPRESSION_LIMIT');
}

async function encodePhotoSet(bitmap, type, mainOnly,detail) {
  const displayTarget = fitDimensions(bitmap.width, bitmap.height, detail ? 1920 : DISPLAY_MAX_EDGE);
  const display = await encodeBounded(bitmap, displayTarget, type, detail ? 2097152 : DISPLAY_MAX_BYTES,detail ? 0.90 : 0.80);
  if (mainOnly) return {display,thumbnail144:null,thumbnail320:null};
  const thumbnail144 = await encodeBounded(bitmap, fitDimensions(bitmap.width, bitmap.height, 144), type, THUMBNAIL_LIMITS[144]);
  const thumbnail320 = await encodeBounded(bitmap, fitDimensions(bitmap.width, bitmap.height, 320), type, THUMBNAIL_LIMITS[320]);
  return { display, thumbnail144, thumbnail320 };
}

self.onmessage = async (event) => {
  const id = event.data && event.data.id;
  const input = event.data && event.data.blob;
  let bitmap = null;
  try {
    if (!(input instanceof Blob)) throw new Error('Missing image blob.');
    bitmap = await decodeResizedPhotoBitmap(input, event.data.detail ? 1920 : DISPLAY_MAX_EDGE);
    const type = 'image/jpeg';
    const encoded = await encodePhotoSet(bitmap, type, event.data?.mainOnly === true,event.data.detail);
    const digest = await crypto.subtle.digest('SHA-256', await encoded.display.blob.arrayBuffer());
    const hash = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
    self.postMessage({
      id,
      ok: true,
      blob: encoded.display.blob,
      thumbnail144Blob: encoded.thumbnail144?.blob,
      thumbnail320Blob: encoded.thumbnail320?.blob,
      type,
      extension: 'jpg',
      hash,
      width: encoded.display.width,
      height: encoded.display.height,
      thumbnail144Width: encoded.thumbnail144?.width,
      thumbnail144Height: encoded.thumbnail144?.height,
      thumbnail320Width: encoded.thumbnail320?.width,
      thumbnail320Height: encoded.thumbnail320?.height,
    });
  } catch (error) {
    self.postMessage({ id, ok: false, error: String(error && error.message || error || 'Image optimization failed.') });
  } finally {
    if (bitmap && typeof bitmap.close === 'function') bitmap.close();
  }
};

    }