import {execFile} from 'node:child_process';

/** @param {object} child Owned audit process. @returns {void} Reap the timed-out process tree. */
function terminateAudit(child) {
  if (child.exitCode!==null || !child.pid) return;
  if (process.platform!=='win32') {
    child.kill('SIGTERM');
    return;
  }
  execFile('taskkill.exe',['/PID',String(child.pid),'/T','/F'],{windowsHide:true,timeout:3000},error=>{
    if (error && child.exitCode===null) child.kill();
  });
}

/** @param {Promise<object>} pending Browser command with its child process.
 * @param {number} started Wall-clock start. @returns {Promise<object>} On-time result only. */
export async function enforceSignedDeadline(pending,started) {
  const child=pending.child;
  let prefix='';
  let cleanup;
  let expired=false;
  child.stdout.on('data',chunk=>{
    if (prefix.length<128) prefix+=chunk.toString().slice(0,128);
  });
  const timer=setTimeout(()=>{
    expired=true;
    // Reject at the same deadline. Let the Docker owner finish its own labelled cleanup.
    if (prefix.startsWith('{"chromium":"Docker"}')) cleanup=setTimeout(()=>terminateAudit(child),15000);
    else terminateAudit(child);
  },Math.max(0,59500-(performance.now()-started)));
  try {
    const result=await pending;
    if (expired || performance.now()-started>=59500) throw Error('Chromium release gate exceeded its time limit');
    return result;
  } catch (error) {
    process.stdout.write(error.stdout || '');
    if (expired || performance.now()-started>=59500) throw Error('Chromium release gate exceeded its time limit');
    throw Error('Chromium release gate failed: '+(error.stderr || error.message));
  } finally {
    clearTimeout(timer);
    clearTimeout(cleanup);
  }
}
