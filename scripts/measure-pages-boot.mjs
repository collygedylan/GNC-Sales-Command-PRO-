import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {extname} from 'node:path';
import {gzipSync} from 'node:zlib';
import {chromium} from 'playwright';

const read = file=>readFile('/sealed/'+file);
const files = new Set(JSON.parse(await read('release-manifest.json')).files.map(file=>file.path));
const types = {'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css',
    '.json':'application/json','.woff2':'font/woff2','.png':'image/png','.webp':'image/webp'};
const errors = [];
const transfers = [];
const server = createServer(async (request,response)=>{
    const file = new URL(request.url,'http://localhost').pathname.slice(1) || 'index.html';
    if (!files.has(file)) {
        errors.push(file);
        response.writeHead(404).end();
        return;
    }
    const body = await read(file);
    const compressed = gzipSync(body);
    transfers.push({raw:body.length,gzip:compressed.length});
    response.writeHead(200,{'content-type':types[extname(file)],'cache-control':'no-store',
        'content-encoding':'gzip','content-length':compressed.length}).end(compressed);
});

async function observe(page,origin,urls) {
    page.on('pageerror',error=>errors.push(error.name));
    page.on('console',message=>{
        if (message.type()==='error' || /content.security.policy|violates .*directive/i.test(message.text())) {
            errors.push('console '+message.type());
        }
    });
    page.on('requestfailed',request=>errors.push('failed '+request.resourceType()));
    page.on('request',request=>{
        const url = new URL(request.url());
        if (url.origin!==origin) errors.push('unexpected origin');
        else urls.push(url.pathname);
    });
    await page.addInitScript(()=>{
        window.coldViolations = [];
        document.addEventListener('securitypolicyviolation',event=>window.coldViolations.push(event.effectiveDirective));
    });
}

async function checkSignIn(page,remaining) {
    const input = page.locator('#username-input');
    await input.fill('fixture',{timeout:remaining()});
    assert.equal(await input.inputValue({timeout:remaining()}),'fixture');
    await page.locator('#login-button').click({trial:true,timeout:remaining()});
    await page.waitForFunction(()=>typeof window.triggerLoginFromUI==='function',null,{timeout:remaining()});
    assert.equal(await page.locator('meta[http-equiv="Content-Security-Policy" i][content]').count(),1);
    assert.equal(await page.evaluate(()=>window.__gncAppRuntimeExecuted===true),false);
}

function checkRuntime(resources) {
    assert.ok(resources.includes('/assets/live-app-update.js') && resources.includes('/assets/app-styles.css'));
    assert.ok(resources.some(url=>url.includes('/live-app-runtime-')));
    assert.ok(!resources.some(url=>/\/(?:grower-workspace|historical-requests|alpha-command-center|assigned-items-table|bunch-|field-counting|request-sales-impact)/.test(url)));
}

async function measure(browser) {
    const {version,commit} = JSON.parse(await read('version.json'));
    const page = await browser.newPage({serviceWorkers:'block',viewport:{width:390,height:844}});
    const urls = [];
    const origin = 'http://127.0.0.1:'+server.address().port;
    await observe(page,origin,urls);
    const start = performance.now();
    const remaining = ()=>Math.max(1,Math.floor(12000-(performance.now()-start)));
    const response = await page.goto(origin+'/?shellv=AgData%20v'+version,{waitUntil:'load',timeout:remaining()});
    assert.equal(response.status(),200);
    const deferred = await page.locator('template[data-signin-deferred="workspace"]').count()===1;
    if (deferred) await checkSignIn(page,remaining);
    else await page.waitForFunction(()=>window.__gncAppRuntimeExecuted===true,null,{timeout:remaining()});
    assert.deepEqual(await page.evaluate(()=>window.coldViolations),[]);
    assert.deepEqual(errors,[]);
    const elapsedMs = Math.ceil(performance.now()-start);
    assert.ok(elapsedMs<12000,'Cold boot exceeded deadline');
    const rawBytes = transfers.reduce((sum,file)=>sum+file.raw,0);
    const gzipBytes = transfers.reduce((sum,file)=>sum+file.gzip,0);
    const resources = deferred ? urls : urls.filter(url=>url!=='/version.json');
    if (deferred) {
        assert.equal(transfers.length,2);
        assert.equal(resources.length,2);
        assert.equal(resources[0],'/');
        assert.match(resources[1],/^\/assets\/branding\/[^/]+\.(?:webp|png)$/);
        assert.ok(gzipBytes<120000,'Compiled cold boot exceeds gzip budget');
    } else checkRuntime(resources);
    process.stdout.write(JSON.stringify({version,commit,resources,deferred,elapsedMs,rawBytes,gzipBytes})+'\n');
}

await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const browser = await chromium.launch({headless:true});
try {
    await measure(browser);
} finally {
    await browser.close();
    server.close();
}
