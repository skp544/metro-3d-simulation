// Acyclic moving-block CBTC / ATP headway separation across shared metro & RRTS corridors.
// Prevents same-direction trains (including shared branches, loop termini, express/local corridors,
// and trains behind a manually stopped leader) from occupying the same track block (< SAFE_GAP_M).
// Explicit .ts imports: loaded directly by Node's test runner.

export const SAFE_GAP_M = 260; // > 6-car consist length (~133 m) + visible clear track buffer

export interface CorridorSpan {
  trainId: string;
  corridor: string;
  routeId: string;
  dir: 1 | -1;
  fromStn: string;
  toStn: string;
  nextStn: string; // outgoing station after `toStn`
  atStationId: string | null;
  distIntoSpanM: number;
  remainingM: number;
  isTerminalStop: boolean;
  km: number;
}

export interface SignallableRoute {
  routeId: string;
  lineId: string;
  stationIds: string[];
  stopKm: number[];
}

export function corridorGroup(lineId: string): string {
  // Namo Bharat RRTS and Meerut Metro share tracks between Meerut South and Modipuram.
  if (lineId === "rrts" || lineId === "meerut_metro") return "ncr_rrts";
  return lineId;
}

/** Extract current physical track block & distance along it from a train's position/direction. */
export function trainCorridorSpan(
  route: SignallableRoute,
  trainId: string,
  km: number,
  dir: 1 | -1,
  atStationId: string | null,
  stopIndex: number,
): CorridorSpan {
  const n = route.stationIds.length;
  const last = n - 1;
  const corridor = corridorGroup(route.lineId);

  if (atStationId !== null) {
    const isTerminalStop = stopIndex === 0 || stopIndex === last;
    const prevIdx = Math.max(0, Math.min(last, stopIndex - dir));
    const nextIdx = Math.max(0, Math.min(last, stopIndex + dir));
    return {
      trainId,
      corridor,
      routeId: route.routeId,
      dir,
      fromStn: route.stationIds[prevIdx],
      toStn: atStationId,
      nextStn: route.stationIds[nextIdx],
      atStationId,
      distIntoSpanM: 0,
      remainingM: 0,
      isTerminalStop,
      km,
    };
  }

  const toIdx = stopIndex;
  const fromIdx = Math.max(0, Math.min(last, toIdx - dir));
  const afterIdx = Math.max(0, Math.min(last, toIdx + dir));
  const spanM = Math.abs(route.stopKm[toIdx] - route.stopKm[fromIdx]) * 1000;
  const distIntoSpanM = Math.max(0, Math.min(spanM, Math.abs(km - route.stopKm[fromIdx]) * 1000));
  return {
    trainId,
    corridor,
    routeId: route.routeId,
    dir,
    fromStn: route.stationIds[fromIdx],
    toStn: route.stationIds[toIdx],
    nextStn: route.stationIds[afterIdx],
    atStationId: null,
    distIntoSpanM,
    remainingM: Math.max(0, spanM - distIntoSpanM),
    isTerminalStop: false,
    km,
  };
}

/**
 * Acyclic leader check: returns `leader.trainId` only when `leader` is strictly ahead of `follower`
 * on the same directed physical track block, platform exit, or station approach (`gap < SAFE_GAP_M`).
 */
export function blockingLeader(follower: CorridorSpan, leader: CorridorSpan): string | null {
  if (follower.trainId === leader.trainId) return null;
  if (follower.corridor !== leader.corridor) return null;

  // 1. Both dwelling at the exact same station platform in compatible or terminal occupancy.
  if (follower.atStationId && leader.atStationId && follower.atStationId === leader.atStationId) {
    if (
      (follower.isTerminalStop || leader.isTerminalStop || (follower.dir === leader.dir && follower.nextStn === leader.nextStn)) &&
      follower.trainId > leader.trainId
    ) {
      return leader.trainId;
    }
    return null;
  }

  // 2. Both running on the same directed block OR converging on the same station & direction (express vs local skips).
  if (!follower.atStationId && !leader.atStationId && follower.toStn === leader.toStn && follower.dir === leader.dir) {
    const gap =
      follower.fromStn === leader.fromStn
        ? leader.distIntoSpanM - follower.distIntoSpanM
        : follower.remainingM - leader.remainingM;
    if (gap > 0 && gap < SAFE_GAP_M) return leader.trainId;
    if (Math.abs(gap) <= 1 && follower.trainId > leader.trainId) return leader.trainId;
    return null;
  }

  // 3. Follower approaching station S2 (`remainingM < SAFE_GAP_M`) while leader occupies S2.
  if (!follower.atStationId && leader.atStationId && follower.toStn === leader.atStationId) {
    // At a terminal stop, hold incoming traffic outside the turnaround platform; mid-line, only yield to same-flow traffic.
    if (leader.isTerminalStop || leader.dir === follower.dir || leader.nextStn === follower.nextStn) {
      if (follower.remainingM < SAFE_GAP_M) return leader.trainId;
    }
    return null;
  }

  // 4. Follower approaching S2 while leader has already pulled into the same outgoing block (S2 -> S3).
  if (
    !follower.atStationId &&
    !leader.atStationId &&
    follower.toStn === leader.fromStn &&
    follower.nextStn === leader.toStn &&
    leader.toStn !== follower.fromStn
  ) {
    if (follower.remainingM + leader.distIntoSpanM < SAFE_GAP_M) {
      return leader.trainId;
    }
    return null;
  }

  // 5. Follower sitting at S1 while leader is departing ahead on S1 -> S2 (< SAFE_GAP_M clear).
  if (
    follower.atStationId &&
    !leader.atStationId &&
    follower.atStationId === leader.fromStn &&
    follower.nextStn === leader.toStn &&
    leader.distIntoSpanM < SAFE_GAP_M
  ) {
    return leader.trainId;
  }

  return null;
}
