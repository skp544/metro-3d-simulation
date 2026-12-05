// Train-follow regression check against Vite dev; uses real service and renderer frame state.
// The production UI is separately captured with scripts/screenshot.mjs.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
const origin = process.argv[2] ?? 'http://localhost:4173';
const port = 9335;
const out = 'docs/review/train-follow';
await mkdir(out, { recursive: true });
const binary = process.env.CHROME_PATH ?? (process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : 'google-chrome');
const chrome = spawn(binary, ['--headless=new', `--remote-debugging-port=${port}`, '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--hide-scrollbars', '--no-first-run', `--user-data-dir=${join(tmpdir(), `metro-follow-qa-${Date.now()}`)}`, 'about:blank'], { stdio: 'ignore' });
let ws;
const errors = [];
try {
  let target;
  for (let i = 0; i < 60 && !target; i++) { await sleep(250); try { target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === 'page'); } catch {} }
  assert.ok(target, 'Chrome debugging connection');
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise(r => ws.addEventListener('open', r));
  let seq = 0; const pending = new Map();
  ws.addEventListener('message', e => {
    const m = JSON.parse(e.data);
    if (m.id) { pending.get(m.id)?.(m.result ?? m.error); pending.delete(m.id); }
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
  });
  const send = (method, params = {}) => new Promise(r => { pending.set(++seq, r); ws.send(JSON.stringify({ id: seq, method, params })); });
  const evaluate = async expression => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result?.value;
  };
  const until = async (expression, label, timeout = 25000) => {
    const start = Date.now();
    while (Date.now() - start < timeout) { if (await evaluate(expression)) return; await sleep(200); }
    await shot('failure');
    console.log('diagnostic', await evaluate('({text:document.body.innerText.slice(-1500),player:window.qa?.g.getState().player,movement:window.qa?.g.getState().movement,hidden:document.hidden})'), errors);
    throw new Error(`Timed out: ${label}`);
  };
  const shot = async name => { const r = await send('Page.captureScreenshot', { format: 'png' }); await writeFile(`${out}/${name}.png`, Buffer.from(r.data, 'base64')); };
  await send('Runtime.enable'); await send('Page.enable');
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await send('Page.bringToFront');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: origin + '/?mode=explorer' });
  await until('!!document.querySelector("[data-action=start-mission]")', 'mission menu');
  assert.equal(await evaluate('document.hidden'), false, 'test page must be visible for gameplay input');
  await evaluate(`(async()=>{const g=await import('/src/store/useExplorerStore.ts');const s=await import('/src/store/useMapStore.ts');const n=await import('/src/data/loadNetwork.ts');const e=await import('/src/game/explorer.ts');const t=await import('/src/utils/trainSim.ts');const network=await n.loadNetwork();window.qa={g:g.useExplorerStore,s:s.useMapStore,sim:s.simSeconds,missions:e.buildMissions(network),service:t.buildService(network.routes)};})()`);
  await evaluate(`(()=>{
    qa.workers={near:0,context:0,replies:[],errors:[]};
    const NativeWorker=window.Worker;
    window.Worker=class extends NativeWorker {
      constructor(...args){super(...args);this.addEventListener('message',({data})=>{
        if(data.error)qa.workers.errors.push(data.error);
        else qa.workers.replies.push({kind:data.kind,buildMs:data.buildMs,chunks:data.city.chunks.length});
      });this.addEventListener('error',e=>qa.workers.errors.push(e.message));}
      postMessage(data,...rest){if(data.kind in qa.workers)qa.workers[data.kind]++;return super.postMessage(data,...rest);}
    };
    qa.longTasks=[];new PerformanceObserver(list=>qa.longTasks.push(...list.getEntries().map(e=>e.duration))).observe({type:'longtask',buffered:false});
    qa.g.getState().leave('map');qa.s.getState().setView('3d');
  })()`);
  await until('!!document.querySelector("canvas")', '3D canvas');
  await evaluate(`(async()=>{
    const fiber=await import('/node_modules/.vite/deps/@react-three_fiber.js');
    qa.root=fiber._roots.get(document.querySelector('canvas')).store;
    const geometry=await import('/src/components/scene3d/geometry.ts');
    const network=await (await import('/src/data/loadNetwork.ts')).loadNetwork();
    qa.scene=geometry.buildScene3D(network);qa.pointAt=geometry.pointAt;
    qa.frameTime=(await import('/src/utils/simulationClock.ts')).frameSimSeconds;
    const route=qa.service.routes.find(r=>r.lineId==='airport_express');
    const train=qa.service.trains.find(t=>t.routeId===route.routeId);
    const leg=route.legs.filter(l=>l.motion).sort((a,b)=>(b.t1-b.t0)-(a.t1-a.t0))[0];
    qa.train=train;qa.path=qa.scene.paths.find(p=>p.routeId===route.routeId);
    qa.startTime=leg.t0+(leg.t1-leg.t0)*.3-train.offsetS+route.cycleS*10000;
    qa.s.setState({playing:false,clock:{simAtBase:qa.startTime,realAtBase:performance.now()}});
    qa.s.getState().followTrain(train.id);
  })()`);
  await until('qa.workers.replies.some(r=>r.kind==="near"&&r.chunks>0)&&qa.workers.replies.some(r=>r.kind==="context"&&r.chunks>0)', 'worker scenery ready', 60000);
  await sleep(1600);
  const stable = await evaluate('qa.workers.near'); await sleep(1600);
  assert.equal(await evaluate('qa.workers.near'), stable, 'stationary view does not keep rebuilding city');
  await evaluate(`(()=>{
    qa.samples=[];
    qa.unsubscribe=qa.root.getState().internal.subscribe({current:state=>{
      const s=qa.s.getState(),now=qa.frameTime(s,state.clock),train=qa.service.stateAt(qa.train,now,s.trainControls),at=qa.pointAt(qa.path.points,qa.path.km,train.km).position,target=state.controls.target;
      qa.samples.push({wall:performance.now(),gap:Math.hypot(target.x-at[0],target.y-at[1],target.z-at[2]),follow:s.follow?.trainId??null,km:train.km});
    }},0,qa.root);
    qa.longTasks=[];qa.s.getState().setSpeed(8);qa.s.getState().togglePlay();
  })()`);
  await sleep(12000);
  const metrics = await evaluate(`(()=>{
    qa.unsubscribe();const samples=qa.samples,intervals=samples.slice(1).map((s,i)=>s.wall-samples[i].wall).sort((a,b)=>a-b);
    return {frames:samples.length,maxCameraErrorM:Math.max(...samples.map(s=>s.gap)),followLost:samples.filter(s=>s.follow!==qa.train.id).length,travelledM:Math.abs(samples.at(-1).km-samples[0].km)*1000,medianFrameMs:intervals[Math.floor(intervals.length*.5)],p95FrameMs:intervals[Math.floor(intervals.length*.95)],maxLongTaskMs:Math.max(0,...qa.longTasks),worker:qa.workers};
  })()`);
  assert.ok(metrics.frames>5,'continuous frames rendered');
  assert.ok(metrics.travelledM>500,'moving express train actually travelled');
  assert.equal(metrics.followLost,0,'camera follow never cancelled itself');
  assert.ok(metrics.maxCameraErrorM<.01,'camera and train remain aligned across streaming updates');
  assert.deepEqual(metrics.worker.errors,[],'worker builds succeed');
  assert.deepEqual(errors,[],'no runtime exceptions');
  await shot('following-express');
  const report={checkedAt:new Date().toISOString(),metrics,note:'SwiftShader software renderer; timing is diagnostic, not a real-GPU benchmark. Checks use actual service, geometry, frame subscriptions and worker results.'};
  await writeFile(`${out}/browser-checks.json`,JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify(report,null,2));
} finally { ws?.close();chrome.kill(); }
