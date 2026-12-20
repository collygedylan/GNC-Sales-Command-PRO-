import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {extname} from 'node:path';
import {chromium} from 'playwright';

const read = file=>readFile('/sealed/'+file);
const files = new Set(JSON.parse(await read('release-manifest.json')).files.map(file=>file.path));
const types = {'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css',
    '.json':'application/json','.woff2':'font/woff2','.png':'image/png','.webp':'image/webp'};
const errors = [];
const server = createServer(async (request,response)=>{
    const file = new URL(request.url,'http://localhost').pathname.slice(1) || 'index.html';
    if (!files.has(file)) {
        errors.push(file);
        response.writeHead(404).end();
        return;
    }
    response.writeHead(200,{'content-type':types[extname(file)],'cache-control':'no-store'}).end(await read(file));
});

async function measure(browser) {
    const {version,commit} = JSON.parse(await read('version.json'));
    const page = await browser.newPage({serviceWorkers:'block'});
    const urls = [];
    const origin = 'http://127.0.0.1:'+server.address().port;
    page.on('pageerror',error=>errors.push(error.message));
    page.on('request',request=>{
        const url = new URL(request.url());
        if (url.origin===origin && files.has(url.pathname.slice(1) || 'index.html')) urls.push(url.pathname);
    });
    const response = await page.goto(origin+'/?shellv=AgData%20v'+version,{waitUntil:'commit'});
    assert.equal(response.status(),200);
    await page.waitForFunction(()=>window.__gncAppRuntimeExecuted===true,null,{timeout:12000});
    assert.deepEqual(errors,[]);
    const resources = urls.filter(url=>url!=='/version.json');
    assert.ok(resources.includes('/assets/live-app-update.js') && resources.includes('/assets/app-styles.css'));
    assert.ok(resources.some(url=>url.includes('/live-app-runtime-')));
    assert.ok(!resources.some(url=>/\/(?:grower-workspace|historical-requests|alpha-command-center|assigned-items-table|bunch-|field-counting|request-sales-impact)/.test(url)));
    process.stdout.write(JSON.stringify({version,commit,resources})+'\n');
}

await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const browser = await chromium.launch({headless:true});
try {
    await measure(browser);
} finally {
    await browser.close();
    server.close();
}
