import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {enforceSignedDeadline} from '../scripts/signed-deadline.mjs';
import {nativeChromeEnvironment} from '../scripts/native-chrome-environment.mjs';

test('prefer native Windows ARM Chrome, preserve explicit selection and Docker fallback',()=>{
  const env={ProgramFiles:'C:/Program Files'};
  const pick=options=>nativeChromeEnvironment(options,'win32','arm64',()=>true);
  assert.match(pick(env).AGMETRIC_CHROMIUM_EXECUTABLE,/chrome.exe$/);
  assert.equal(pick({...env,AGMETRIC_USE_DOCKER_CHROMIUM:'1'}).AGMETRIC_CHROMIUM_EXECUTABLE,undefined);
  assert.equal(pick({...env,AGMETRIC_CHROMIUM_EXECUTABLE:'chosen'}).AGMETRIC_CHROMIUM_EXECUTABLE,'chosen');
  assert.equal(nativeChromeEnvironment(env,'win32','arm64',()=>false),env);
});

test('late Docker completion cannot qualify while the owner finishes cleanup',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const {promise,resolve}=Promise.withResolvers();
  promise.child={stdout:new EventEmitter(),exitCode:null};
  const result=enforceSignedDeadline(promise,performance.now());
  promise.child.stdout.emit('data','{"chromium":"Docker"}\n');
  t.mock.timers.tick(59500);
  resolve({stdout:'late receipt'});
  await assert.rejects(result,/time limit/);
});

test('on-time completion returns the measured output intact',async()=>{
  const receipt={stdout:'completed'};
  const promise=Promise.resolve(receipt);
  promise.child={stdout:new EventEmitter()};
  assert.equal(await enforceSignedDeadline(promise,performance.now()),receipt);
});
