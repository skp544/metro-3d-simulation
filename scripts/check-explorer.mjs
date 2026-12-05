// Local browser integration checks. Run against Vite dev (uses its module URLs for clock control).
// The production UI is separately captured with scripts/screenshot.mjs.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
const origin = process.argv[2] ?? 'http://localhost:4173';
const port = 9334;
const out = 'docs/review/metro-explorer';
await mkdir(out, { recursive: true });
const binary = process.env.CHROME_PATH ?? (process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : 'google-chrome');
const chrome = spawn(binary, ['--headless=new', `--remote-debugging-port=${port}`, '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--hide-scrollbars', '--no-first-run', `--user-data-dir=${join(tmpdir(), `metro-explorer-qa-${Date.now()}`)}`, 'about:blank'], { stdio: 'ignore' });
let ws;
const errors = [];
const checks = [];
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
  const click = selector => evaluate(`document.querySelector(${JSON.stringify(selector)})?.click()`);
  const shot = async name => { const r = await send('Page.captureScreenshot', { format: 'png' }); await writeFile(`${out}/${name}.png`, Buffer.from(r.data, 'base64')); };
  await send('Runtime.enable'); await send('Page.enable');
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await send('Page.bringToFront');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: origin + '/?mode=explorer' });
  await until('!!document.querySelector("[data-action=start-mission]")', 'mission menu');
  assert.equal(await evaluate('document.hidden'), false, 'test page must be visible for gameplay input');
  await evaluate(`(async()=>{const g=await import('/src/store/useExplorerStore.ts');const s=await import('/src/store/useMapStore.ts');const n=await import('/src/data/loadNetwork.ts');const e=await import('/src/game/explorer.ts');const t=await import('/src/utils/trainSim.ts');const network=await n.loadNetwork();window.qa={g:g.useExplorerStore,s:s.useMapStore,sim:s.simSeconds,missions:e.buildMissions(network),service:t.buildService(network.routes)};})()`);
  await shot('menu-desktop');
  await click('.ex-help-button'); await until('!!document.querySelector("dialog[open]")', 'help opens');
  assert.equal(await evaluate('document.activeElement.closest("dialog") !== null'), true, 'native dialog focus');
  await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 });
  await until('!document.querySelector("dialog[open]")', 'help dismisses'); checks.push('Help dialog keyboard focus and Escape');
  for (const id of ['first-ride', 'change-lines', 'red-fort']) {
    await click(`[data-mission="${id}"]`); await click('[data-action=start-mission]');
    await until('!!document.querySelector("canvas") && qa.g.getState().run?.stage === "platform"', '3D platform');
    await sleep(id === 'first-ride' ? 6000 : 1800);
    console.log('mission', id);
    if (id === 'first-ride') await shot('platform-spawn');
    const count = await evaluate('qa.missions.find(m=>m.id===qa.g.getState().run.missionId).journey.legs.length');
    for (let index = 0; index < count; index++) {
      assert.equal(await evaluate('document.querySelector("[data-action=interact]").disabled'), true, 'cannot board away from gate');
      // Touch controls and keyboard both drive the same bounded player; no game state teleport.
      if (id === 'first-ride') {
        const rect = await evaluate('(()=>{const r=document.querySelector(".ex-move-0").getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()');
        await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...rect, button: 'left', clickCount: 1 });
        await until('Math.abs(qa.g.getState().player.along) < 2', 'touch-pad movement', 30000);
        await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...rect, button: 'left', clickCount: 1 });
        checks.push('Pointer movement reaches gate and clears after release');
      } else {
        await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'w', code: 'KeyW' });
        await until('Math.abs(qa.g.getState().player.along) < 2', 'keyboard movement', 30000);
        await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'w', code: 'KeyW' });
      }
      if (id === 'first-ride') await shot('platform-desktop');
      const skip = await evaluate('[...document.querySelectorAll("button")].find(b=>b.textContent.startsWith("Skip wait"))?.textContent');
      if (skip) await evaluate('[...document.querySelectorAll("button")].find(b=>b.textContent.startsWith("Skip wait")).click()');
      await until('!document.querySelector("[data-action=interact]").disabled', 'train dwelling at correct platform');
      await click('[data-action=interact]'); await until('qa.g.getState().run.stage === "riding"', 'board');
      if (id === 'first-ride') { await sleep(1200); await shot('riding-desktop'); }
      // Advance to the actual destination dwell on this exact simulated train, using its real leg times.
      await evaluate(`(()=>{const q=qa,r=q.g.getState().run,m=q.missions.find(m=>m.id===r.missionId),leg=m.journey.legs[r.legIndex],t=q.service.trains.find(t=>t.id===r.trainId),route=q.service.routes.find(x=>x.routeId===t.routeId),s=q.s.getState(),now=q.sim(s),phase=((now+t.offsetS)%route.cycleS+route.cycleS)%route.cycleS,dir=leg.spans[0][1]>leg.spans[0][0]?1:-1,dwell=route.legs.find(l=>!l.motion&&route.stationIds[l.stop]===leg.stationIds.at(-1)&&l.dir===dir);const dt=((dwell.t0-phase)%route.cycleS+route.cycleS)%route.cycleS;q.s.setState({clock:{simAtBase:now+dt+1,realAtBase:performance.now()}});})()`);
      await until('!document.querySelector("[data-action=interact]").disabled && !qa.s.getState().playing', 'arrival assist pauses');
      if (id === 'first-ride') await shot('arrival-desktop');
      await click('[data-action=interact]');
      if (index + 1 < count) {
        await until('qa.g.getState().run.stage === "transfer"', 'exit before transfer'); await shot('interchange-desktop');
        await click('[data-action=interact]'); await until('qa.g.getState().run.stage === "platform"', 'change platform');
      }
    }
    if (id === 'red-fort') {
      await until('qa.g.getState().run.stage === "discovery"', 'landmark awaits discovery');
      assert.equal(await evaluate('qa.g.getState().progress.places.includes("red-fort")'), false);
      await click('[data-action=interact]'); await sleep(3000); await shot('discovery-desktop');
      assert.equal(await evaluate('qa.g.getState().run.stage'), 'discovery');
      await click('[data-action=interact]');
    }
    await until('!!document.querySelector("#result-title")', 'mission completes');
    if (id === 'first-ride') await shot('result-desktop');
    checks.push(`${id}: board, ride, arrival pause, exit${id === 'change-lines' ? ', transfer' : id === 'red-fort' ? ', discovery and stamp' : ''}, reward`);
    await click('.ex-results .ex-primary'); await until('!!document.querySelector("[data-action=start-mission]")', 'back to menu');
  }
  assert.equal(await evaluate('Object.keys(qa.g.getState().progress.best).length'), 3);
  assert.equal(await evaluate('qa.g.getState().progress.places.includes("red-fort")'), true);
  await send('Page.reload'); await until('!!document.querySelector(".ex-passport")', 'progress reload');
  assert.ok((await evaluate('document.querySelector(".ex-passport").textContent')).includes('3 / 3')); checks.push('Three medals and discovered place survive reload');
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await sleep(400); assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true, 'mobile menu no horizontal overflow');
  await shot('menu-mobile');
  await click('[data-action=start-mission]'); await sleep(3500);
  assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true, 'mobile HUD no horizontal overflow');
  const overlap = await evaluate('(()=>{const a=document.querySelector(".ex-movement").getBoundingClientRect(),b=document.querySelector(".ex-interaction").getBoundingClientRect();return a.bottom>b.top})()');
  assert.equal(overlap, false, 'movement pad does not overlap interaction');
  await shot('platform-mobile'); checks.push('390×844 menu and game fit; movement controls avoid action card');
  await click('.ex-game-header-actions .ex-quiet:last-child'); await until('!!document.querySelector(".ex-menu")', 'leave game');
  await evaluate('[...document.querySelectorAll("nav button")].find(b=>b.textContent.includes("Free Explore")).click()');
  await until('!!document.querySelector("input[aria-controls=station-search-results]")', 'existing map tools'); checks.push('Free Explore restores existing map UI');
  assert.deepEqual(errors, [], 'no browser exceptions');
  const report = { checkedAt: new Date().toISOString(), checks, errors, note: 'Headless Chrome uses SwiftShader; actual GPU frame rate remains unmeasured. Browser clock advances use actual service dwell times.' };
  await writeFile(`${out}/browser-checks.json`, JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
} finally { ws?.close(); chrome.kill(); }
