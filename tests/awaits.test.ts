import {strict as assert} from "node:assert";
import {after,before,test} from "node:test";
import {resolve} from "node:path";
import {openBrowser,type BrowserSession} from "../src/browser.ts";
import {instrument} from "../src/instrument.ts";
import {explore,outcome} from "../src/explore.ts";
import {confirm} from "../src/confirm.ts";
import type {Options} from "../src/model.ts";

let browser:BrowserSession;
before(async()=>{browser=await openBrowser()});
after(async()=>{await browser?.close()});
const path = (file:string)=>resolve(import.meta.dirname,file);
const run=(file:string,options:Partial<Options>={})=>explore(browser,path(file),{depth:14,limit:100,awaits:true,...options});

test("TSX ranges skip strings, comments and JSX text, and preserve nested awaits",()=>{
  const text = 'const note = "await";\nconst button = <button onClick={async()=>await(await x)}>await</button>';
  const {contents,sites}=instrument(text,"File.tsx");
  assert.equal(sites.length,2);
  assert.deepEqual(sites.map(site=>site.line),[2,2]);
  assert.equal(sites[0].owner,"onClick");
  assert.match(contents,/>await<\/button>/);
  assert.equal(instrument('/** await call() */ const f=()=>42;', "test.ts").sites.length,0);
});

test("imported awaits, nested expressions, rejected completions, iteration and finally",async()=>{
  const file="AwaitCases.tsx";
  const checked=await run(file);
  const baseline=await run(file,{awaits:false});
  assert.equal(outcome(checked),"passed");
  assert.equal(outcome(baseline),"passed");
  const done=(result:typeof checked)=>result.nodes.filter(node=>!node.choices.length).map(node=>node.state.answer).sort();
  assert.deepEqual(done(checked),done(baseline));
  assert.deepEqual(done(checked),["OK/two/finally","refused/finally"]);
  assert.equal(checked.awaits?.length,5);
  assert.ok(checked.awaits?.every(s=>s.reached&&s.resumed));
  assert.ok(checked.awaits?.some(s=>s.file==="awaitHelper.ts"&&s.rejected));
  const started=checked.nodes[1];
  assert.equal(started.choices.some(a=>a.kind==="resume"),false);
  assert.ok(started.pending.some(p=>p.phase==="waiting"));
  const success=checked.nodes.find(n=>n.state.answer==="OK/two/finally");
  assert.ok(success);
  const replay=await run(file,{replay:success.path.map(a=>a.key)});
  assert.deepEqual(replay.nodes.at(-1)?.state,success.state);
});

test("a microtask-only discrepancy is classified as stress-only",async()=>{
  const file="../examples/Interrupt.tsx";
  const checked=await run(file,{stable:true});
  assert.equal(outcome(checked),"failed");
  assert.ok(checked.awaits?.[0].heldInput);
  assert.equal((await confirm(browser,path(file),checked))?.status,"stress-only");
});

test("a real out-of-order completion reproduces without the instrumenter",async()=>{
  const file="../examples/FarePicker.tsx";
  const checked=await run(file,{depth:4,replay:[
    '["click","Tokyo",1]','["click","Paris",1]','["reply",2,"Paris","Arrived"]',
    '["resume","FarePicker.tsx:14:20",2,"fulfilled"]','["reply",1,"Tokyo","Arrived"]',
    '["resume","FarePicker.tsx:14:20",1,"fulfilled"]'
  ]});
  assert.equal((await confirm(browser,path(file),checked))?.status,"reproduced");
});

test("a real failure wins a shortest-path tie with an artificial delay",async()=>{
  const file="../examples/FarePicker.tsx";
  const inputs=['["click","Tokyo",1]','["click","Paris",1]'];
  const tokyo='["reply",1,"Tokyo","Arrived"]';
  const paris='["reply",2,"Paris","Arrived"]';
  const showTokyo='["resume","FarePicker.tsx:14:20",1,"fulfilled"]';
  const showParis='["resume","FarePicker.tsx:14:20",2,"fulfilled"]';
  const natural=[...inputs,paris,showParis,tokyo,showTokyo];
  const checked=await run(file,{
    replay:[...inputs,tokyo,paris,showParis,showTokyo],
    otherTiming:natural
  });
  assert.equal(checked.nodes.filter(n=>Object.values(n.checks).includes(false)).length,2);
  assert.deepEqual(checked.nodes[checked.witness!].path.map(a=>a.key),natural);
  assert.equal((await confirm(browser,path(file),checked))?.status,"reproduced");
});

test("a permanently waiting await or an unvisited entry cannot certify",async()=>{
  assert.equal(outcome(await run("AwaitPending.tsx")),"inconclusive");
  assert.equal(outcome(await run("AwaitCases.tsx",{depth:0})),"inconclusive");
});

test("a recorded journey offers input before and after the same await",async()=>{
  const file="../examples/Interrupt.tsx";
  const checked=await run(file,{stable:true,journey:['["click","Load",1]','["click","Edit",1]']});
  assert.equal(outcome(checked),"failed");
  const leaves=checked.nodes.filter(n=>n.path.length===3).map(n=>n.path.map(a=>a.kind).join("-")).sort();
  assert.deepEqual(leaves,["click-click-resume","click-resume-click"]);
});
