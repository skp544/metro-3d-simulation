import { useEffect, useMemo, useRef, useState } from "react";
import type { Network } from "../../data/loadNetwork";
import { resultFor, type Mission } from "../../game/explorer";
import { useExplorer } from "../../game/useExplorer";
import { useExplorerStore } from "../../store/useExplorerStore";
import { useMapStore, type Speed } from "../../store/useMapStore";
import type { Service } from "../../utils/trainSim";
import { createProjection, boundsCentre } from "../../utils/projection";
import "./explorer.css";

function Icon({ name, size = 20 }: { name: "train" | "arrow" | "pin" | "compass" | "medal" | "close"; size?: number }) {
  const paths = { train: <><rect x="5" y="3" width="14" height="15" rx="4" /><path d="M5 10h14M8 21l2-3m6 0 2 3M9 14h.01M15 14h.01M9 6h6" /></>, arrow: <path d="M4 12h15m-6-6 6 6-6 6" />, pin: <><path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0Z" /><circle cx="12" cy="10" r="2" /></>, compass: <><circle cx="12" cy="12" r="9" /><path d="m16 8-2 6-6 2 2-6 6-2Z" /></>, medal: <><circle cx="12" cy="9" r="6" /><path d="m8 14-1 7 5-3 5 3-1-7" /></>, close: <path d="m6 6 12 12M6 18 18 6" /> };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}
const time = (s: number) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, "0")}`;
const nameOf = (network: Network, id: string) => network.stations.features.find(f => f.properties.id === id)?.properties.name ?? id;

function Brand() {
  return <span className="ex-brand"><span className="ex-brand-icon"><Icon name="train" size={23} /></span><span>metro<span className="ex-brand-light">explorer</span><small>DELHI / NCR</small></span></span>;
}
function Help({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return <dialog ref={ref} className="ex-dialog" onClose={onClose} onClick={e => { if (e.target === ref.current) ref.current?.close(); }}>
    <button className="ex-icon-button ex-dialog-close" aria-label="Close how to play" onClick={() => ref.current?.close()}><Icon name="close" /></button>
    <span className="ex-eyebrow">YOUR FIRST ADVENTURE</span><h2>Every journey starts<br />with one stop.</h2>
    <ol className="ex-help-steps"><li><b>Find your boarding point.</b><span>Use W/S or ↑/↓ along the platform. A/D or ←/→ move across the bounded lane. Touch controls work too.</span></li><li><b>Catch your train.</b><span>Stand in the orange ring and press E or Board train. Skip wait advances the simulated service to its next arrival.</span></li><li><b>Enjoy the ride. Make the stop.</b><span>Orbit with the mouse or touch. Arrival assist pauses at your required stop; press E or Exit train. Changing platforms and visiting a landmark are explicit jumps.</span></li></ol>
    <p className="ex-muted">Times and trains are simulated. Station zones and architecture are nominal. Medals and discoveries save in this browser; active journeys restart after a reload.</p>
    <button className="ex-button ex-primary" onClick={() => ref.current?.close()}>Got it. Let’s explore <Icon name="arrow" /></button>
  </dialog>;
}

/** Decorative map uses the actual processed route geometry, with its real line colours. */
function NetworkArt({ network }: { network: Network }) {
  const art = useMemo(() => {
    const projection = createProjection(boundsCentre(network.lines));
    const routes = network.routes.features.map(f => ({ id: f.properties.id, line: f.properties.lineId,
      points: f.geometry.coordinates.map(p => projection.project(p as [number, number])) }));
    const all = routes.flatMap(r => r.points);
    const minX = Math.min(...all.map(p => p[0])), maxX = Math.max(...all.map(p => p[0]));
    const minZ = Math.min(...all.map(p => p[1])), maxZ = Math.max(...all.map(p => p[1]));
    return { routes, box: `${minX - 5000} ${minZ - 5000} ${maxX - minX + 10000} ${maxZ - minZ + 10000}` };
  }, [network]);
  return <div className="ex-network-art" aria-label="The mapped Delhi and NCR rail network">
    <div className="ex-art-top"><span><i className="ex-status-dot" /> A CITY IN MOTION</span><span>{network.lines.features.length} LINES / ONE ADVENTURE</span></div>
    <svg viewBox={art.box} className="ex-network-svg" aria-hidden="true">{art.routes.map(r => <polyline key={r.id} points={r.points.map(p => p.join(",")).join(" ")} fill="none" stroke={network.lines.features.find(l => l.properties.id === r.line)?.properties.color} strokeWidth="650" strokeLinecap="round" strokeLinejoin="round" opacity=".9" />)}</svg>
    <div className="ex-art-caption"><span className="ex-art-pin"><Icon name="pin" size={18} /></span><div><strong>Real places. New perspectives.</strong><small>{network.stations.features.length} stations · {network.landmarks.features.length} places to discover</small></div><span className="ex-north">N ↑</span></div>
  </div>;
}

function LineBadges({ mission, network }: { mission: Mission; network: Network }) {
  return <span className="ex-lines">{[...new Set(mission.journey.legs.map(l => l.lineId))].map(id => {
    const line = network.lines.features.find(f => f.properties.id === id)!.properties;
    return <span key={id}><i style={{ background: line.color }} />{line.name.replace(" Line", "")}</span>;
  })}</span>;
}

export function ExplorerMenu({ network, missions }: { network: Network; missions: Mission[] }) {
  const [selected, setSelected] = useState(missions[0]?.id);
  const [help, setHelp] = useState(false);
  const game = useExplorerStore();
  const mission = missions.find(m => m.id === selected);
  const points = Object.values(game.progress.best).reduce((a, r) => a + r.points, 0);
  return <div className="explorer ex-menu">
    <header className="ex-header"><Brand /><nav aria-label="Main navigation"><span className="ex-nav-active">Play</span><button onClick={() => game.leave("map")}>Free Explore <Icon name="arrow" size={15} /></button></nav><button className="ex-button ex-quiet ex-help-button" onClick={() => setHelp(true)}>How to play <span className="ex-question">?</span></button></header>
    <main className="ex-menu-main">
      <section className="ex-hero"><div className="ex-hero-copy"><span className="ex-eyebrow"><span className="ex-short-line" /> THE CITY IS YOUR PLAYGROUND</span><h1>Your city.<br />Your <span>next stop.</span></h1><p>A different way to see Delhi. Catch a train, make a connection and find a little adventure along the way.</p><div className="ex-hero-meta"><span><Icon name="compass" size={17} /> Explore at your pace</span><span><i className="ex-status-dot" /> Simulated world</span></div></div><NetworkArt network={network} /></section>
      <section className="ex-missions" aria-labelledby="mission-heading"><div className="ex-section-title"><div><span className="ex-eyebrow">A SMALL TRIP. A NEW STORY.</span><h2 id="mission-heading">Choose your adventure</h2></div><div className="ex-passport"><Icon name="medal" /><span><strong>{points} XP</strong><small>{Object.keys(game.progress.best).length} / {missions.length} missions complete</small></span></div></div>
        <div className="ex-mission-grid">{missions.map((m, i) => {
          const best = game.progress.best[m.id];
          return <button key={m.id} className={`ex-mission-card ${selected === m.id ? "is-selected" : ""}`} aria-pressed={selected === m.id} onClick={() => setSelected(m.id)} data-mission={m.id}>
            <span className="ex-card-top"><span className="ex-mission-number">0{i + 1}</span><span className="ex-card-tag">{best ? `${best.medal.toUpperCase()} MEDAL` : i === 0 ? "START HERE" : i === 1 ? "INTERCHANGE" : "DISCOVERY"}</span><span className="ex-selection-dot" /></span>
            <span className="ex-card-subtitle">{m.subtitle}</span><strong className="ex-card-title">{m.title}</strong><span className="ex-card-description">{m.description}</span>
            <span className="ex-card-route"><span>{nameOf(network, m.fromId)}</span><Icon name="arrow" size={16} /><span>{nameOf(network, m.toId)}</span></span>
            <span className="ex-card-footer"><LineBadges mission={m} network={network} /><span>{m.journey.stops} {m.journey.stops === 1 ? "stop" : "stops"} · ~{Math.ceil((m.journey.timeS + 180) / 480)} min play</span></span>
          </button>;
        })}</div>
        {mission && <div className="ex-launch-bar"><div><span className="ex-launch-icon"><Icon name="train" /></span><span><strong>{mission.title}</strong><small>Keyboard or touch · 3D adventure · Starts at {nameOf(network, mission.fromId)}</small></span></div><button className="ex-button ex-primary" onClick={() => game.start(mission)} data-action="start-mission">{game.progress.best[mission.id] ? "Play again" : "Start adventure"}<Icon name="arrow" /></button></div>}
        {!missions.length && <p>Mission routes are unavailable in this dataset. <button onClick={() => game.leave("map")}>Open Free Explore</button></p>}
      </section>
    </main>
    <footer className="ex-footer"><span>BUILT FOR THE CURIOUS. MADE FOR THE JOURNEY.</span><span>Map data © OpenStreetMap contributors (ODbL) · Trains simulated</span></footer>
    {help && <Help onClose={() => setHelp(false)} />}
  </div>;
}

function MovementPad() {
  const setMovement = useExplorerStore(s => s.setMovement);
  return <div className="ex-movement" role="group" aria-label="Move around platform">
    {([{ label: "Walk forward", text: "↑", along: 1, across: 0 }, { label: "Walk left", text: "←", along: 0, across: 1 }, { label: "Walk back", text: "↓", along: -1, across: 0 }, { label: "Walk right", text: "→", along: 0, across: -1 }]).map((b, i) =>
      <button key={b.label} className={`ex-move-${i}`} aria-label={b.label} onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); setMovement(b.along, b.across); }} onPointerUp={() => setMovement(0, 0)} onPointerCancel={() => setMovement(0, 0)} onLostPointerCapture={() => setMovement(0, 0)} onKeyDown={e => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); setMovement(b.along, b.across); } }} onKeyUp={() => setMovement(0, 0)} onBlur={() => setMovement(0, 0)}>{b.text}</button>)}
    <small>W A S D</small>
  </div>;
}

export function ExplorerHUD({ network, service, mission }: { network: Network; service: Service; mission: Mission }) {
  const game = useExplorerStore();
  const sim = useMapStore();
  const [help, setHelp] = useState(false);
  const [routeOpen, setRouteOpen] = useState(false);
  const play = useExplorer(mission, service);
  const { run, leg, riding, nearGate, boardable, exitable, arrival } = play;
  const destination = nameOf(network, leg.stationIds.at(-1)!);
  const elapsed = (run.finishedAt ?? play.now) - run.startedAt;
  const result = resultFor(run, mission);
  const line = network.lines.features.find(f => f.properties.id === leg.lineId)!.properties;
  const title = run.stage === "platform" ? nearGate ? boardable ? "Your train is here." : "Your next adventure is arriving." : "Find your boarding point."
    : run.stage === "riding" ? exitable ? `Welcome to ${destination}.` : "Watch the city go by."
    : run.stage === "transfer" ? "New line. Same adventure." : game.visitingPlace ? "A piece of history. Discovered." : "One last stop, beyond the station.";
  const description = run.stage === "platform" ? !nearGate ? "Walk along the platform to the orange ring. Use W / ↑ or the touch arrows." : `Take ${line.name} towards ${nameOf(network, leg.towardsId)}. ${boardable ? "The doors are open." : "Skip the wait or watch it arrive."}`
    : run.stage === "riding" ? exitable ? "Arrival assist has paused the simulation. Exit when you’re ready." : `Stay on board until ${destination}. We’ll pause at your stop.`
    : run.stage === "transfer" ? "Change to the next platform. This is a nominal platform jump, not a surveyed station walkway."
    : game.visitingPlace ? "Red Fort · Lahori Gate only. An approximate architectural model at its mapped location." : "Visit Red Fort’s Lahori Gate with a discovery jump. This does not represent a walking route.";
  const enabled = run.stage === "platform" ? boardable : run.stage === "riding" ? exitable : true;
  const action = run.stage === "platform" ? "Board train" : run.stage === "riding" ? "Exit train" : run.stage === "transfer" ? "Change platform" : game.visitingPlace ? "Stamp my passport" : "Visit Lahori Gate";

  return <div className="explorer ex-game-ui">
    <header className="ex-header ex-game-header"><button className="ex-brand-button" onClick={() => game.leave("menu")} aria-label="Leave mission and return to adventures"><Brand /></button><div className="ex-session-label"><i className="ex-status-dot" /> ADVENTURE IN PROGRESS</div><div className="ex-game-header-actions"><button className="ex-button ex-quiet ex-detail-button" aria-pressed={game.detail} onClick={game.toggleDetail} title="High detail adds shadows and more surrounding scenery">{game.detail ? "Detail on" : "Smooth"}</button><button className="ex-icon-button" onClick={() => { if (sim.playing) sim.togglePlay(); game.setMovement(0, 0); setHelp(true); }} aria-label="How to play">?</button><button className="ex-button ex-quiet" onClick={() => game.leave("menu")}>Leave mission</button></div></header>
    <div className="ex-game-topline"><span className="ex-location-chip"><Icon name="pin" size={16} />{riding ? exitable ? destination : `Next: ${nameOf(network, riding.nextStationId)}` : game.visitingPlace ? "Red Fort · Lahori Gate" : nameOf(network, run.stationId)}</span><span className="ex-timer"><i />{time(elapsed)} <small>SIMULATED JOURNEY</small></span></div>
    {!result && <>
      <aside className={`ex-objective ${routeOpen ? "is-open" : ""}`}><button className="ex-objective-toggle" onClick={() => setRouteOpen(!routeOpen)} aria-expanded={routeOpen}><span className="ex-eyebrow">YOUR MISSION</span><span>{routeOpen ? "−" : "+"}</span></button><h2>{mission.title}</h2><div className="ex-objective-route"><div className="ex-route-dots"><i /><span /><i /></div><div><span>{nameOf(network, mission.fromId)}</span><strong>{nameOf(network, mission.toId)}</strong></div></div><div className="ex-itinerary">{mission.journey.legs.map((l, i) => {
        const color = network.lines.features.find(f => f.properties.id === l.lineId)!.properties.color;
        return <div key={i} className={i < run.legIndex ? "is-done" : i === run.legIndex ? "is-current" : ""}><span className="ex-leg-dot" style={{ background: color }}>{i < run.legIndex ? "✓" : i + 1}</span><div><b>{nameOf(network, l.stationIds.at(-1)!)}</b><small>{i === 0 ? "Ride" : "Change & ride"} · {l.stationIds.length - 1} {l.stationIds.length === 2 ? "stop" : "stops"}</small></div></div>;
      })}{mission.placeId && <div><span className="ex-leg-dot ex-place-dot"><Icon name="pin" size={13} /></span><div><b>Discover Lahori Gate</b><small>Discovery jump from Lal Quila</small></div></div>}</div><div className="ex-objective-bottom"><Icon name="medal" size={16} /><span>Up to 300 XP</span><span>{run.visited.length} {run.visited.length === 1 ? "station" : "stations"} visited</span></div></aside>
      <div className="ex-game-tools"><button className="ex-icon-button" onClick={game.recenter} aria-label="Recenter on player" title="Recenter on player"><Icon name="compass" /></button></div>
      <div className="ex-line-chip"><i style={{ background: line.color }} />{run.stage === "discovery" ? "DISCOVERY" : run.stage === "transfer" ? "INTERCHANGE" : line.name}<span>{run.stage === "discovery" ? "MAPPED PLACE · MODEL NOMINAL" : riding ? `${Math.round(riding.speedKmh)} km/h` : "PLATFORM ZONE · NOMINAL"}</span></div>
      {run.stage === "platform" && <MovementPad />}
      <section className="ex-interaction" aria-label="Journey interaction"><div className="ex-interaction-copy"><span className="ex-eyebrow">{run.stage === "platform" ? `STEP ${nearGate ? "02 · CATCH YOUR TRAIN" : "01 · FIND THE ORANGE RING"}` : run.stage === "riding" ? exitable ? "YOUR STOP · ARRIVAL ASSIST" : `ON BOARD · ${riding?.train.id}` : run.stage === "transfer" ? "MAKE THE CONNECTION" : "DISCOVER DELHI"}</span><h2 aria-live="polite">{title}</h2><p>{description}</p></div><div className="ex-interaction-actions">
        {run.stage === "platform" && arrival && arrival.inS > 0 && <button className="ex-button ex-secondary" onClick={play.wait}>Skip wait <small>{time(arrival.inS)} sim</small></button>}
        <button className="ex-button ex-primary" disabled={!enabled} onClick={play.interact} data-action="interact">{action}<kbd>E</kbd></button>
      </div></section>
      <div className="ex-playback" role="group" aria-label="Game simulation speed"><button onClick={sim.togglePlay} aria-label={sim.playing ? "Pause journey" : "Resume journey"}>{sim.playing ? "Ⅱ" : "▶"}</button>{([1, 4, 8] as Speed[]).map(s => <button key={s} aria-pressed={sim.speed === s} onClick={() => sim.setSpeed(s)}>×{s}</button>)}<span>{sim.playing ? "SIMULATED" : "PAUSED"}</span></div>
    </>}
    {result && <div className="ex-results-scrim"><section className="ex-results" aria-labelledby="result-title"><span className={`ex-result-medal is-${result.medal}`}><Icon name="medal" size={48} /></span><span className="ex-eyebrow">{result.medal.toUpperCase()} MEDAL · MISSION COMPLETE</span><h1 id="result-title">That’s your stop.</h1><p>{mission.title} complete. Another little piece of Delhi, discovered.</p><div className="ex-result-stats"><div><strong>+{result.points}</strong><small>MISSION XP</small></div><div><strong>{time(result.elapsedS)}</strong><small>SIMULATED TIME</small></div><div><strong>{run.visited.length}</strong><small>STATIONS VISITED</small></div></div><p className="ex-save-note">{game.saveUnavailable ? "Browser storage is unavailable. Progress lasts for this session." : "Passport saved in this browser. Best results count toward your XP."}</p><button className="ex-button ex-primary" onClick={() => game.leave("menu")}>Choose another adventure <Icon name="arrow" /></button><button className="ex-button ex-quiet" onClick={() => game.start(mission)}>Play this journey again</button></section></div>}
    <p className="ex-game-note">© OpenStreetMap contributors (ODbL) · trains simulated · platform zones & architecture nominal</p>
    {help && <Help onClose={() => setHelp(false)} />}
  </div>;
}
