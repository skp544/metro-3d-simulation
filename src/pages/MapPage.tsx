import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { MetroMap } from "../components/map2d/MetroMap";
import { BottomDock } from "../components/ui/BottomDock";
import { ControlPanel } from "../components/ui/ControlPanel";
import { FollowCard } from "../components/ui/FollowCard";
import { KpiCards } from "../components/ui/KpiCards";
import { RoutePanel } from "../components/ui/RoutePanel";
import { SceneControls } from "../components/ui/SceneControls";
import { StationPanel } from "../components/ui/StationPanel";
import { TopBar } from "../components/ui/TopBar";
import { UndergroundControls } from "../components/ui/UndergroundControls";
import { LandmarkPanel } from "../components/ui/LandmarkPanel";
import { showLandmark } from "../store/showLandmark";
import { TRAIN } from "../constants/scene";
import { loadNetwork, type Network } from "../data/loadNetwork";
import { useMapStore } from "../store/useMapStore";
import { buildService } from "../utils/trainSim";
import { buildMissions } from "../game/explorer";
import { useExplorerStore } from "../store/useExplorerStore";
import { ExplorerHUD, ExplorerMenu } from "../components/game/ExplorerUI";

// Three.js loads only when the 3D view is opened, so the 2D map stays light.
const MetroScene = lazy(() =>
  import("../components/scene3d/MetroScene").then((m) => ({
    default: m.MetroScene,
  })),
);

export function MapPage() {
  const [network, setNetwork] = useState<Network | null>(null);
  const [error, setError] = useState<string | null>(null);
  const view = useMapStore((s) => s.view);
  const mode = useExplorerStore(s => s.mode);
  const run = useExplorerStore(s => s.run);
  const missions = useMemo(() => network ? buildMissions(network) : [], [network]);
  // One simulated service shared by the 3D trains, the KPI cards, the train list and station ETAs.
  const service = useMemo(
    () => (network ? buildService(network.routes, TRAIN, { nightCurfew: true, signalling: true }) : null),
    [network],
  );

  useEffect(() => {
    loadNetwork().then(
      (n) => {
        setNetwork(n);
        const place = new URLSearchParams(location.search).get("place");
        const f = n.landmarks.features.find((f) => f.properties.id === place);
        if (f) showLandmark(f);
      },
      (e: Error) => setError(e.message),
    );
  }, []);

  if (error) return <Message>Could not load the metro data: {error}</Message>;
  if (!network || !service)
    return <Message>Loading the NCR rail network…</Message>;
  if (mode === "menu") return <ExplorerMenu network={network} missions={missions} />;
  const mission = missions.find(m => m.id === run?.missionId);
  if (mode === "playing" && mission) return <div className="explorer-scene">
    <Suspense fallback={<Message>Preparing your adventure…</Message>}>
      <MetroScene network={network} service={service} />
    </Suspense>
    <ExplorerHUD network={network} service={service} mission={mission} />
  </div>;
  return (
    <div className="flex h-dvh flex-col">
      <button type="button" onClick={() => useExplorerStore.getState().leave("menu")} className="bg-slate-900 px-4 py-2 text-left text-xs text-orange-200 hover:bg-slate-800">← Metro Explorer · Play an adventure</button>
      <TopBar network={network} />
      <main className="relative min-h-0 flex-1">
        {view === "2d" ? (
          <MetroMap network={network} />
        ) : (
          <Suspense fallback={<Message>Loading the 3D view…</Message>}>
            <MetroScene network={network} service={service} />
          </Suspense>
        )}
        {/* Floating cards over the map, as in ref_image.png. pointer-events pass through the gaps. */}
        <div className="pointer-events-none absolute top-3 left-3 z-[1000] flex max-h-[calc(100%-1.5rem)] flex-col gap-3">
          <KpiCards network={network} service={service} />
          <RoutePanel network={network} />
          <ControlPanel network={network} />
          {view === "3d" && (
            <div className="md:hidden">
              <UndergroundControls />
            </div>
          )}
        </div>
        {/* In 2D, leave room for Leaflet's own controls in the top-right corner. */}
        <div
          className={`pointer-events-none absolute top-3 z-[1000] flex max-h-[calc(100%-12rem)] items-start gap-3 ${view === "2d" ? "right-16" : "right-3"}`}
        >
          <StationPanel network={network} service={service} />
          <LandmarkPanel network={network} />
          {view === "3d" && <SceneControls />}
        </div>
        {view === "3d" && (
          // Desktop: bottom right (the dock sits bottom left). Phones: stacked above the dock, below.
          <div className="pointer-events-none absolute right-3 bottom-9 z-[1000] hidden xl:block">
            <FollowCard network={network} service={service} />
          </div>
        )}
        <div className="pointer-events-none absolute right-3 bottom-14 left-3 z-[1000] flex flex-col items-center gap-2 md:right-auto md:bottom-8">
          {view === "3d" && (
            <div className="xl:hidden">
              <FollowCard network={network} service={service} />
            </div>
          )}
          <BottomDock network={network} service={service} />
        </div>
      </main>
    </div>
  );
}

const Message = ({ children }: { children: React.ReactNode }) => (
  <div
    className="grid h-full min-h-dvh place-items-center bg-slate-50 p-4 text-sm text-slate-600"
    role="status"
  >
    {children}
  </div>
);
