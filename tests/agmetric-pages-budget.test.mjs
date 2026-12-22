import test from 'node:test';
import assert from 'node:assert/strict';
import {checkPagesBudget} from '../scripts/agmetric-pages-budget.mjs';

const pagesBudget = {files:71,requests:15,cssBytes:2275874};
const release = {version:'3.1.229',pagesBudget};
const files = Array.from({length:69},(_,i)=>({path:i+'.js',bytes:20}));
files.push({path:'assets/app-styles.css',bytes:2257974},{path:'assets/grower-inspections.css',bytes:17900});

test('accept exact limits and historical rollback seals, reject missing or inflated receipts',()=>{
  const start = performance.now();
  checkPagesBudget(release,{files});
  const elapsed = performance.now()-start;
  assert.ok(elapsed<50);
  process.stdout.write('Budget check '+elapsed.toFixed(3)+' ms\n');
  checkPagesBudget({version:'3.1.228'},{files:[]});
  assert.throws(()=>checkPagesBudget({version:'3.1.230'}),/budget/);
  for (const [name,max] of Object.entries(pagesBudget)) {
    for (const value of [max+1,0,NaN,1.2]) {
      assert.throws(()=>checkPagesBudget({...release,pagesBudget:{...pagesBudget,[name]:value}}),/budget/);
    }
  }
});

test('current receipts reserve one of 70 slots for the seal and cap requests at 14',()=>{
  const current = {version:'3.1.258',pagesBudget:{...pagesBudget,files:69,requests:14}};
  checkPagesBudget(current,{files:files.slice(2)});
  for (const invalid of [{files:70},{requests:15}]) {
    assert.throws(()=>checkPagesBudget({...current,pagesBudget:{...current.pagesBudget,...invalid}}),/budget/);
  }
});

test('a smaller descriptor cannot conceal a larger sealed inventory or stylesheet',()=>{
  assert.throws(()=>checkPagesBudget(release,{files:[...files,files[0]]}),/sealed/);
  const changed = structuredClone(files);
  changed.at(-2).bytes++;
  assert.throws(()=>checkPagesBudget(release,{files:changed}),/sealed/);
  changed.at(-1).bytes--;
  assert.throws(()=>checkPagesBudget(release,{files:changed}),/sealed/);
});
