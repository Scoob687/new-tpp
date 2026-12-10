import {
  DEFAULT_STABLEFORD_POINTS,
  EventBundle,
  EventEntry,
  Flight,
  GolfEvent,
  PairingGroup,
  PairingMember,
  PayoutConfig,
  Round,
  ScoreRecord,
  StablefordPoints,
  Tee,
} from './types';

/**
 * Parses golf handicap notation:
 * - "+1.2" -> -1.2 (plus handicap, better than scratch)
 * - "-1.2" -> -1.2 (plus handicap)
 * - "12.4" -> 12.4 (regular handicap)
 * - "" -> null
 */
export function parseHandicapInput(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('+')) {
    const n = Number(trimmed.slice(1));
    return Number.isNaN(n) ? null : n === 0 ? 0 : -Math.abs(n);
  }
  const n = Number(trimmed);
  return Number.isNaN(n) ? null : n;
}

/**
 * Formats a stored Handicap Index in golf notation (e.g., -1.2 -> "+1.2", 12.4 -> "12.4").
 */
export function formatHandicapIndex(val: number | null | undefined, fallback = '—'): string {
  if (val === null || val === undefined || Number.isNaN(val)) return fallback;
  if (val < 0) return `+${Math.abs(val).toFixed(1)}`;
  return val.toFixed(1);
}

/**
 * Formats a Course / Playing Handicap integer in golf notation (e.g., -2 -> "+2", 14 -> "14").
 */
export function formatCourseHandicap(val: number | null | undefined, fallback = '—'): string {
  if (val === null || val === undefined || Number.isNaN(val)) return fallback;
  if (val < 0) return `+${Math.abs(val)}`;
  return String(val);
}

export function calculateCourseHandicap(
  handicapIndex: number | null | undefined,
  tee: Pick<Tee, 'courseRating' | 'slopeRating' | 'parTotal'>,
  holesCount: 9 | 18 = 18
): number {
  if (handicapIndex === null || handicapIndex === undefined || Number.isNaN(handicapIndex)) {
    return 0;
  }
  const effectiveIndex = holesCount === 9 ? handicapIndex / 2 : handicapIndex;
  const raw = effectiveIndex * (tee.slopeRating / 113) + (tee.courseRating - tee.parTotal);
  const rounded = Math.round(raw);
  return rounded === 0 ? 0 : rounded;
}

export function calculatePlayingHandicap(courseHandicap: number, allowancePct: number): number {
  return Math.round(courseHandicap * (allowancePct / 100));
}

export function resolveEntryCourseHandicap(
  entry: EventEntry,
  event: GolfEvent,
  tee: Tee | undefined,
  holesCount: 9 | 18 = 18
): number {
  if (entry.manualCourseHandicap !== null && entry.manualCourseHandicap !== undefined) {
    return entry.manualCourseHandicap;
  }
  const player = entry.player;
  if (event.handicapMode === 'manual' || player?.useCustomHandicap) {
    if (player?.customHandicap !== null && player?.customHandicap !== undefined) {
      return Math.round(player.customHandicap);
    }
  }
  const idx = entry.handicapIndexSnapshot ?? player?.handicapIndex ?? 0;
  if (!tee) {
    return Math.round(idx);
  }
  return calculateCourseHandicap(idx, tee, holesCount);
}

/**
 * Distributes playing handicap strokes across 18 (or 9) holes using the tee's stroke index (1..holesCount).
 * Supports handicaps > 18 (2+ dots) and plus-handicaps (< 0, negative strokes on highest index holes).
 */
export function allocateStrokeDots(
  playingHandicap: number,
  strokeIndex: number[],
  holesCount: 9 | 18 = 18
): number[] {
  const dots = new Array<number>(holesCount).fill(0);
  if (playingHandicap === 0) return dots;

  if (playingHandicap > 0) {
    const fullCycles = Math.floor(playingHandicap / holesCount);
    const remainder = playingHandicap % holesCount;
    for (let i = 0; i < holesCount; i++) {
      const si = strokeIndex[i] ?? i + 1;
      dots[i] = fullCycles + (si <= remainder ? 1 : 0);
    }
    return dots;
  }

  // Plus handicap: negative strokes on easiest holes (highest stroke index first)
  const absHcp = Math.abs(playingHandicap);
  const fullCycles = Math.floor(absHcp / holesCount);
  const remainder = absHcp % holesCount;
  for (let i = 0; i < holesCount; i++) {
    const si = strokeIndex[i] ?? i + 1;
    const extra = si > holesCount - remainder ? 1 : 0;
    const val = fullCycles + extra;
    dots[i] = val === 0 ? 0 : -val;
  }
  return dots;
}

export function sumHoles(holes: (number | null)[], start = 0, end = holes.length): number | null {
  let sum = 0;
  let hasAny = false;
  for (let i = start; i < end; i++) {
    const val = holes[i];
    if (val !== null && val !== undefined && !Number.isNaN(val)) {
      sum += val;
      hasAny = true;
    }
  }
  return hasAny ? sum : null;
}

export function countCompletedHoles(holes: (number | null)[]): number {
  let count = 0;
  for (const h of holes) {
    if (h !== null && h !== undefined && !Number.isNaN(h)) count++;
  }
  return count;
}

/**
 * USGA Match of Cards (Committee Procedures 5A(6)):
 * Last 9, Last 6, Last 3, Hole 18.
 * For net events, deducts 1/2, 1/3, 1/6, 1/18 of Playing Handicap from the gross section score.
 */
export function computeMatchOfCardsVector(
  grossHoles: (number | null)[],
  playingHandicap: number,
  isNet: boolean,
  holesCount: 9 | 18 = 18
): number[] {
  const hcp = isNet ? playingHandicap : 0;
  if (holesCount === 9) {
    const total = (sumHoles(grossHoles, 0, 9) ?? 999) - hcp;
    const last6 = (sumHoles(grossHoles, 3, 9) ?? 999) - (hcp * 2) / 3;
    const last3 = (sumHoles(grossHoles, 6, 9) ?? 999) - hcp / 3;
    const last1 = (grossHoles[8] ?? 999) - hcp / 9;
    return [total, last6, last3, last1];
  }
  const total = (sumHoles(grossHoles, 0, 18) ?? 999) - hcp;
  const last9 = (sumHoles(grossHoles, 9, 18) ?? 999) - hcp / 2;
  const last6 = (sumHoles(grossHoles, 12, 18) ?? 999) - hcp / 3;
  const last3 = (sumHoles(grossHoles, 15, 18) ?? 999) - hcp / 6;
  const last1 = (grossHoles[17] ?? 999) - hcp / 18;
  return [total, last9, last6, last3, last1];
}

export function compareVectorsAsc(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const diff = a[i] - b[i];
    if (Math.abs(diff) > 1e-6) return diff;
  }
  return 0;
}

export function calculateStablefordHolePoints(
  netScore: number,
  par: number,
  points: StablefordPoints = DEFAULT_STABLEFORD_POINTS
): number {
  const diff = netScore - par;
  if (diff <= -3) return points.albatross;
  if (diff === -2) return points.eagle;
  if (diff === -1) return points.birdie;
  if (diff === 0) return points.par;
  if (diff === 1) return points.bogey;
  return points.doublePlus;
}

export interface IndividualLeaderboardRow {
  entryId: number;
  playerId: number;
  playerName: string;
  ghinNumber: string;
  flightId: number | null;
  flightName: string;
  handicapIndex: number | null;
  roundDetails: {
    roundId: number;
    roundNumber: number;
    venueLabel: string;
    teeName: string;
    parTotal: number;
    courseHandicap: number;
    playingHandicap: number;
    gross: number | null;
    net: number | null;
    points: number | null;
    quotaDelta: number | null;
    holesCompleted: number;
    holes: (number | null)[];
    dots: number[];
    status: string;
  }[];
  totalGross: number | null;
  totalNet: number | null;
  grossToPar: number | null;
  netToPar: number | null;
  totalPoints: number | null;
  totalQuotaDelta: number | null;
  holesCompleted: number;
  isDisqualifiedOrWithdrawn: boolean;
  countbackGross: number[];
  countbackNet: number[];
  grossRank: string;
  netRank: string;
  grossPosition: number | null;
  netPosition: number | null;
}

export function buildIndividualLeaderboard(bundle: EventBundle): IndividualLeaderboardRow[] {
  const { event, entries, rounds, flights, venues, scores, groups } = bundle;
  const flightMap = new Map<number, Flight>(flights.map((f) => [f.id, f]));
  const venueMap = new Map(venues.map((v) => [v.id, v]));

  const rows: IndividualLeaderboardRow[] = entries.map((entry) => {
    const player = entry.player;
    const playerName = player ? `${player.lastName}, ${player.firstName}` : `Player #${entry.playerId}`;
    const flight = entry.flightId ? flightMap.get(entry.flightId) : undefined;

    let totalGross = 0;
    let totalNet = 0;
    let totalPar = 0;
    let totalPoints = 0;
    let totalQuotaDelta = 0;
    let hasScore = false;
    let totalHolesCompleted = 0;
    let isDisqualifiedOrWithdrawn = false;

    let lastRoundGrossVector = [999, 999, 999, 999, 999];
    let lastRoundNetVector = [999, 999, 999, 999, 999];

    const sortedRounds = [...rounds].sort((a, b) => a.roundNumber - b.roundNumber);
    const roundDetails = sortedRounds.map((round) => {
      const score = scores.find((s) => s.roundId === round.id && s.eventEntryId === entry.id);

      // Find venue & tee from score -> pairing member -> round default
      let venueId = score?.eventVenueId ?? null;
      let teeId = score?.teeId ?? entry.defaultTeeId ?? null;
      if (!venueId || !teeId) {
        for (const g of groups) {
          if (g.roundId !== round.id) continue;
          const m = g.members.find((mem) => mem.eventEntryId === entry.id);
          if (m) {
            venueId = venueId ?? g.eventVenueId;
            teeId = teeId ?? m.teeId;
            break;
          }
        }
      }
      venueId = venueId ?? round.defaultVenueId ?? venues[0]?.id ?? null;
      const venue = venueId ? venueMap.get(venueId) : undefined;
      const course = venue?.course;
      const tee =
        course?.tees.find((t) => t.id === teeId) ??
        course?.tees.find((t) => t.gender === (player?.gender ?? 'M')) ??
        course?.tees[0];

      const holesCount: 9 | 18 = course?.holesCount ?? 18;
      const pars = tee?.pars ?? new Array(18).fill(4);
      const strokeIndex = tee?.strokeIndex ?? Array.from({ length: 18 }, (_, i) => i + 1);
      const parTotal = tee?.parTotal ?? pars.slice(0, holesCount).reduce((a, b) => a + b, 0);

      // Always compute Course & Playing Handicap live from current index/override, tee slope/rating, and allowance
      const courseHcp = resolveEntryCourseHandicap(entry, event, tee, holesCount);
      const playingHcp = calculatePlayingHandicap(courseHcp, event.handicapAllowancePct);
      const dots = allocateStrokeDots(playingHcp, strokeIndex, holesCount);

      const holes = score?.holes ?? new Array<number | null>(holesCount).fill(null);
      const completed = countCompletedHoles(holes);
      const grossFromHoles = sumHoles(holes, 0, holesCount);
      const gross = grossFromHoles ?? score?.grossTotal ?? null;

      let net: number | null = null;
      let points: number | null = null;
      let quotaDelta: number | null = null;

      if (score?.status === 'WD' || score?.status === 'DQ' || score?.status === 'NS') {
        isDisqualifiedOrWithdrawn = true;
      }

      if (gross !== null && score?.status !== 'WD' && score?.status !== 'DQ' && score?.status !== 'NS') {
        hasScore = true;
        totalHolesCompleted += completed;
        totalGross += gross;
        // Pro-rate par & handicap if partial round, or full if complete
        if (completed > 0 && completed < holesCount) {
          let partialNet = 0;
          let partialPar = 0;
          let pts = 0;
          for (let h = 0; h < holesCount; h++) {
            const gVal = holes[h];
            if (gVal !== null && gVal !== undefined) {
              const holeNet = gVal - (dots[h] ?? 0);
              partialNet += holeNet;
              partialPar += pars[h] ?? 4;
              pts += calculateStablefordHolePoints(holeNet, pars[h] ?? 4, event.stablefordPoints);
            }
          }
          net = partialNet;
          totalNet += partialNet;
          totalPar += partialPar;
          points = pts;
          totalPoints += pts;
        } else {
          net = gross - playingHcp;
          totalNet += net;
          totalPar += parTotal;
          let pts = 0;
          for (let h = 0; h < holesCount; h++) {
            const gVal = holes[h];
            if (gVal !== null && gVal !== undefined) {
              pts += calculateStablefordHolePoints(gVal - (dots[h] ?? 0), pars[h] ?? 4, event.stablefordPoints);
            }
          }
          points = completed > 0 ? pts : null;
          if (points !== null) {
            totalPoints += points;
            const quotaTarget = event.quotaBase - playingHcp;
            quotaDelta = points - quotaTarget;
            totalQuotaDelta += quotaDelta;
          }
        }
        lastRoundGrossVector = computeMatchOfCardsVector(holes, playingHcp, false, holesCount);
        lastRoundNetVector = computeMatchOfCardsVector(holes, playingHcp, true, holesCount);
      }

      return {
        roundId: round.id,
        roundNumber: round.roundNumber,
        venueLabel: venue?.label || course?.name || 'Course',
        teeName: tee?.name || '-',
        parTotal,
        courseHandicap: courseHcp,
        playingHandicap: playingHcp,
        gross,
        net,
        points,
        quotaDelta,
        holesCompleted: completed,
        holes,
        dots,
        status: score?.status ?? 'ok',
      };
    });

    return {
      entryId: entry.id,
      playerId: entry.playerId,
      playerName,
      ghinNumber: player?.ghinNumber ?? '',
      flightId: entry.flightId,
      flightName: flight?.name ?? 'Unassigned',
      handicapIndex: entry.handicapIndexSnapshot ?? player?.handicapIndex ?? null,
      roundDetails,
      totalGross: hasScore && !isDisqualifiedOrWithdrawn ? totalGross : null,
      totalNet: hasScore && !isDisqualifiedOrWithdrawn ? totalNet : null,
      grossToPar: hasScore && !isDisqualifiedOrWithdrawn ? totalGross - totalPar : null,
      netToPar: hasScore && !isDisqualifiedOrWithdrawn ? totalNet - totalPar : null,
      totalPoints: hasScore && !isDisqualifiedOrWithdrawn ? totalPoints : null,
      totalQuotaDelta:
        hasScore && !isDisqualifiedOrWithdrawn && event.primaryFormat === 'quota' ? totalQuotaDelta : null,
      holesCompleted: totalHolesCompleted,
      isDisqualifiedOrWithdrawn,
      countbackGross: [totalGross, ...lastRoundGrossVector.slice(1)],
      countbackNet: [totalNet, ...lastRoundNetVector.slice(1)],
      grossRank: '-',
      netRank: '-',
      grossPosition: null,
      netPosition: null,
    };
  });

  // Assign ranks within flights (or overall if no flights)
  const assignRanks = (
    subset: IndividualLeaderboardRow[],
    key: 'gross' | 'net',
    useMatchOfCards: boolean
  ) => {
    const valid = subset.filter((r) => (key === 'gross' ? r.totalGross !== null : r.totalNet !== null));
    valid.sort((a, b) => {
      const aVal = key === 'gross' ? a.totalGross! : a.totalNet!;
      const bVal = key === 'gross' ? b.totalGross! : b.totalNet!;
      if (aVal !== bVal) return aVal - bVal;
      if (useMatchOfCards) {
        const vecA = key === 'gross' ? a.countbackGross : a.countbackNet;
        const vecB = key === 'gross' ? b.countbackGross : b.countbackNet;
        return compareVectorsAsc(vecA, vecB);
      }
      return 0;
    });

    let i = 0;
    while (i < valid.length) {
      let j = i + 1;
      while (j < valid.length) {
        const samePrimary =
          (key === 'gross' ? valid[i].totalGross : valid[i].totalNet) ===
          (key === 'gross' ? valid[j].totalGross : valid[j].totalNet);
        if (!samePrimary) break;
        if (useMatchOfCards) {
          const vecI = key === 'gross' ? valid[i].countbackGross : valid[i].countbackNet;
          const vecJ = key === 'gross' ? valid[j].countbackGross : valid[j].countbackNet;
          if (compareVectorsAsc(vecI, vecJ) !== 0) break;
        }
        j++;
      }
      const isTied = j - i > 1;
      const pos = i + 1;
      const label = isTied ? `T${pos}` : `${pos}`;
      for (let k = i; k < j; k++) {
        if (key === 'gross') {
          valid[k].grossRank = label;
          valid[k].grossPosition = pos;
        } else {
          valid[k].netRank = label;
          valid[k].netPosition = pos;
        }
      }
      i = j;
    }
  };

  // Rank within each flight if flights exist, otherwise overall
  const useCountback = event.tieBreakerMode === 'match_of_cards';
  if (flights.length > 0) {
    for (const f of flights) {
      const fRows = rows.filter((r) => r.flightId === f.id);
      assignRanks(fRows, 'gross', useCountback);
      assignRanks(fRows, 'net', useCountback);
    }
    const unassigned = rows.filter((r) => r.flightId === null);
    if (unassigned.length > 0) {
      assignRanks(unassigned, 'gross', useCountback);
      assignRanks(unassigned, 'net', useCountback);
    }
  } else {
    assignRanks(rows, 'gross', useCountback);
    assignRanks(rows, 'net', useCountback);
  }

  return rows;
}

export interface TeamLeaderboardRow {
  teamId: number;
  teamName: string;
  flightId: number | null;
  flightName: string;
  memberNames: string[];
  teamHandicap: number;
  roundDetails: {
    roundId: number;
    roundNumber: number;
    gross: number | null;
    net: number | null;
    parTotal: number;
    holeGross: (number | null)[];
    holeNet: (number | null)[];
  }[];
  totalGross: number | null;
  totalNet: number | null;
  grossToPar: number | null;
  netToPar: number | null;
  grossRank: string;
  netRank: string;
}

export function calculateScrambleTeamHandicap(memberHandicaps: number[]): number {
  const sorted = [...memberHandicaps].sort((a, b) => a - b);
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0];
  if (sorted.length === 2) return Math.round(sorted[0] * 0.35 + sorted[1] * 0.15);
  if (sorted.length === 3) return Math.round(sorted[0] * 0.25 + sorted[1] * 0.15 + sorted[2] * 0.1);
  return Math.round(sorted[0] * 0.2 + sorted[1] * 0.15 + sorted[2] * 0.1 + sorted[3] * 0.05);
}

export function buildTeamLeaderboard(bundle: EventBundle): TeamLeaderboardRow[] {
  const { event, teams, entries, flights, rounds, venues, scores, groups } = bundle;
  const flightMap = new Map(flights.map((f) => [f.id, f]));
  const venueMap = new Map(venues.map((v) => [v.id, v]));
  const sortedRounds = [...rounds].sort((a, b) => a.roundNumber - b.roundNumber);

  const rows: TeamLeaderboardRow[] = teams.map((team) => {
    const teamEntries = entries.filter((e) => e.teamId === team.id);
    const flight = team.flightId ? flightMap.get(team.flightId) : undefined;
    const memberNames = teamEntries.map((e) =>
      e.player ? `${e.player.firstName} ${e.player.lastName}` : `#${e.playerId}`
    );

    let totalGross = 0;
    let totalNet = 0;
    let totalPar = 0;
    let hasScore = false;
    let displayTeamHcp = 0;

    const roundDetails = sortedRounds.map((round) => {
      // Determine venue & pars from first member's group/score or default
      const firstEntry = teamEntries[0];
      const firstScore = firstEntry
        ? scores.find((s) => s.roundId === round.id && s.eventEntryId === firstEntry.id)
        : undefined;
      let venueId: number | null = firstScore?.eventVenueId ?? round.defaultVenueId ?? venues[0]?.id ?? null;
      if (!venueId && firstEntry) {
        for (const g of groups) {
          if (g.roundId === round.id && g.members.some((m) => m.eventEntryId === firstEntry.id)) {
            venueId = g.eventVenueId;
            break;
          }
        }
      }
      const venue = venueId ? venueMap.get(venueId) : undefined;
      const course = venue?.course;
      const holesCount: 9 | 18 = course?.holesCount ?? 18;
      const baseTee = course?.tees[0];
      const pars = baseTee?.pars ?? new Array(18).fill(4);
      const strokeIndex = baseTee?.strokeIndex ?? Array.from({ length: 18 }, (_, i) => i + 1);
      const parTotal = baseTee?.parTotal ?? pars.slice(0, holesCount).reduce((a, b) => a + b, 0);

      const holeGross: (number | null)[] = new Array(holesCount).fill(null);
      const holeNet: (number | null)[] = new Array(holesCount).fill(null);

      if (event.primaryFormat === 'best_ball' || event.primaryFormat === 'shamble') {
        const pickCount = Math.max(1, event.bestBallCount || 1);
        const memberHoleData = teamEntries.map((entry) => {
          const s = scores.find((sc) => sc.roundId === round.id && sc.eventEntryId === entry.id);
          const tee = course?.tees.find((t) => t.id === (s?.teeId ?? entry.defaultTeeId)) ?? baseTee;
          const ch = resolveEntryCourseHandicap(entry, event, tee, holesCount);
          const ph = calculatePlayingHandicap(ch, event.handicapAllowancePct);
          const dots = allocateStrokeDots(ph, tee?.strokeIndex ?? strokeIndex, holesCount);
          return { holes: s?.holes ?? [], dots };
        });

        let rGross = 0;
        let rNet = 0;
        let anyHole = false;
        for (let h = 0; h < holesCount; h++) {
          const gVals: number[] = [];
          const nVals: number[] = [];
          for (const md of memberHoleData) {
            const gv = md.holes[h];
            if (gv !== null && gv !== undefined) {
              gVals.push(gv);
              nVals.push(gv - (md.dots[h] ?? 0));
            }
          }
          if (gVals.length > 0) {
            anyHole = true;
            gVals.sort((a, b) => a - b);
            nVals.sort((a, b) => a - b);
            const hg = gVals.slice(0, pickCount).reduce((a, b) => a + b, 0);
            const hn = nVals.slice(0, pickCount).reduce((a, b) => a + b, 0);
            holeGross[h] = hg;
            holeNet[h] = hn;
            rGross += hg;
            rNet += hn;
          }
        }
        if (anyHole) {
          hasScore = true;
          totalGross += rGross;
          totalNet += rNet;
          totalPar += parTotal;
        }
        return {
          roundId: round.id,
          roundNumber: round.roundNumber,
          gross: anyHole ? rGross : null,
          net: anyHole ? rNet : null,
          parTotal,
          holeGross,
          holeNet,
        };
      }

      // Scramble / Alternate Shot / Chapman: team score stored on primary member (or lowest-id member with a score)
      const memberHcps = teamEntries.map((entry) => {
        const tee = course?.tees.find((t) => t.id === entry.defaultTeeId) ?? baseTee;
        return resolveEntryCourseHandicap(entry, event, tee, holesCount);
      });
      const teamHcp =
        team.teamHandicapOverride !== null && team.teamHandicapOverride !== undefined
          ? Math.round(team.teamHandicapOverride)
          : event.primaryFormat === 'scramble'
          ? calculateScrambleTeamHandicap(memberHcps)
          : Math.round(
              (memberHcps.reduce((a, b) => a + b, 0) / Math.max(1, memberHcps.length)) *
                (event.handicapAllowancePct / 100)
            );
      displayTeamHcp = teamHcp;

      const primaryScore = teamEntries
        .map((e) => scores.find((s) => s.roundId === round.id && s.eventEntryId === e.id))
        .find((s) => s && (sumHoles(s.holes, 0, holesCount) !== null || s.grossTotal !== null));

      const rGross = primaryScore
        ? sumHoles(primaryScore.holes, 0, holesCount) ?? primaryScore.grossTotal
        : null;
      const rNet = rGross !== null ? rGross - teamHcp : null;
      if (rGross !== null && rNet !== null) {
        hasScore = true;
        totalGross += rGross;
        totalNet += rNet;
        totalPar += parTotal;
        const dots = allocateStrokeDots(teamHcp, strokeIndex, holesCount);
        for (let h = 0; h < holesCount; h++) {
          const gv = primaryScore?.holes[h] ?? null;
          holeGross[h] = gv;
          holeNet[h] = gv !== null ? gv - (dots[h] ?? 0) : null;
        }
      }

      return {
        roundId: round.id,
        roundNumber: round.roundNumber,
        gross: rGross,
        net: rNet,
        parTotal,
        holeGross,
        holeNet,
      };
    });

    return {
      teamId: team.id,
      teamName: team.name,
      flightId: team.flightId,
      flightName: flight?.name ?? 'Unassigned',
      memberNames,
      teamHandicap: displayTeamHcp,
      roundDetails,
      totalGross: hasScore ? totalGross : null,
      totalNet: hasScore ? totalNet : null,
      grossToPar: hasScore ? totalGross - totalPar : null,
      netToPar: hasScore ? totalNet - totalPar : null,
      grossRank: '-',
      netRank: '-',
    };
  });

  // Rank teams
  const assignTeamRanks = (subset: TeamLeaderboardRow[], key: 'gross' | 'net') => {
    const valid = subset.filter((r) => (key === 'gross' ? r.totalGross !== null : r.totalNet !== null));
    valid.sort((a, b) =>
      key === 'gross' ? a.totalGross! - b.totalGross! : a.totalNet! - b.totalNet!
    );
    let i = 0;
    while (i < valid.length) {
      let j = i + 1;
      while (
        j < valid.length &&
        (key === 'gross' ? valid[i].totalGross === valid[j].totalGross : valid[i].totalNet === valid[j].totalNet)
      ) {
        j++;
      }
      const label = j - i > 1 ? `T${i + 1}` : `${i + 1}`;
      for (let k = i; k < j; k++) {
        if (key === 'gross') valid[k].grossRank = label;
        else valid[k].netRank = label;
      }
      i = j;
    }
  };

  if (flights.length > 0) {
    for (const f of flights) {
      assignTeamRanks(
        rows.filter((r) => r.flightId === f.id),
        'gross'
      );
      assignTeamRanks(
        rows.filter((r) => r.flightId === f.id),
        'net'
      );
    }
  } else {
    assignTeamRanks(rows, 'gross');
    assignTeamRanks(rows, 'net');
  }

  return rows;
}

export interface SkinWinnerHole {
  roundId: number;
  roundNumber: number;
  holeNumber: number;
  par: number;
  winningScore: number;
  skinsCount: number; // >1 if carried over
  entryId: number;
  playerName: string;
  payoutAmount: number;
}

export interface SkinHoleRow {
  roundId: number;
  roundNumber: number;
  holeNumber: number;
  par: number;
  lowestScore: number | null;
  winnerEntryId: number | null;
  winnerName: string; // "Last, First" or "Tie" or "—"
  isTie: boolean;
  skinsCount: number;
}

export interface SkinsScopeResult {
  scopeLabel: string;
  flightId: number | null;
  divisionName?: string;
  kind: 'gross' | 'net';
  pot: number;
  totalSkinsWon: number;
  valuePerSkin: number;
  unwonCarryoverSkins: number;
  holeRows: SkinHoleRow[];
  holeWinners: SkinWinnerHole[];
  playerTotals: {
    entryId: number;
    playerName: string;
    skinsCount: number;
    payout: number;
    holesWon: number[];
  }[];
}

export function calculateSkins(
  bundle: EventBundle,
  kind: 'gross' | 'net',
  roundIdFilter?: number
): SkinsScopeResult[] {
  const { event, entries, flights, rounds, venues, scores, groups } = bundle;
  const potTotal = kind === 'gross' ? event.skinsGrossPot : event.skinsNetPot;
  const eligibleEntries = entries.filter((e) => (kind === 'gross' ? e.inGrossSkins : e.inNetSkins));

  let scopes: { flightId: number | null; divisionName?: string; label: string; scopeEntries: EventEntry[] }[];

  if (event.skinsScope === 'flight' && flights.length > 0) {
    scopes = flights.map((f) => ({
      flightId: f.id,
      divisionName: f.division,
      label: f.name,
      scopeEntries: eligibleEntries.filter((e) => e.flightId === f.id),
    }));
  } else if (event.skinsScope === 'division' && flights.length > 0) {
    const divOrder: string[] = [];
    const divFlightIds = new Map<string, Set<number>>();
    for (const f of flights) {
      const divName = (f.division || 'Regular').trim();
      if (!divFlightIds.has(divName)) {
        divOrder.push(divName);
        divFlightIds.set(divName, new Set());
      }
      divFlightIds.get(divName)!.add(f.id);
    }
    scopes = divOrder.map((divName) => {
      const fIds = divFlightIds.get(divName)!;
      return {
        flightId: null,
        divisionName: divName,
        label: `${divName} Division`,
        scopeEntries: eligibleEntries.filter((e) => e.flightId !== null && fIds.has(e.flightId)),
      };
    });
  } else {
    scopes = [{ flightId: null, label: 'Entire Field', scopeEntries: eligibleEntries }];
  }

  const totalEligibleAll = eligibleEntries.length || 1;
  const venueMap = new Map(venues.map((v) => [v.id, v]));
  const sortedRounds = [...rounds]
    .filter((r) => (roundIdFilter ? r.id === roundIdFilter : true))
    .sort((a, b) => a.roundNumber - b.roundNumber);

  return scopes.map((scope) => {
    const scopePot =
      scopes.length > 1
        ? Math.round(potTotal * (scope.scopeEntries.length / totalEligibleAll) * 100) / 100
        : potTotal;

    const holeWinners: SkinWinnerHole[] = [];
    const holeRows: SkinHoleRow[] = [];
    let carryover = 0;

    for (const round of sortedRounds) {
      const roundEntries = scope.scopeEntries.map((entry) => {
        const s = scores.find((sc) => sc.roundId === round.id && sc.eventEntryId === entry.id);
        let venueId = s?.eventVenueId ?? round.defaultVenueId ?? venues[0]?.id ?? null;
        let teeId = s?.teeId ?? entry.defaultTeeId ?? null;
        if (!venueId || !teeId) {
          for (const g of groups) {
            if (g.roundId !== round.id) continue;
            const m = g.members.find((mem) => mem.eventEntryId === entry.id);
            if (m) {
              venueId = venueId ?? g.eventVenueId;
              teeId = teeId ?? m.teeId;
              break;
            }
          }
        }
        const venue = venueId ? venueMap.get(venueId) : undefined;
        const course = venue?.course;
        const holesCount: 9 | 18 = course?.holesCount ?? 18;
        const tee = course?.tees.find((t) => t.id === teeId) ?? course?.tees[0];
        const ch = resolveEntryCourseHandicap(entry, event, tee, holesCount);
        const ph = calculatePlayingHandicap(ch, event.handicapAllowancePct);
        const skinsHcp =
          kind === 'net' &&
          event.skinsNetMaxHandicap !== null &&
          event.skinsNetMaxHandicap !== undefined
            ? Math.min(ph, event.skinsNetMaxHandicap)
            : ph;
        const dots = allocateStrokeDots(
          skinsHcp,
          tee?.strokeIndex ?? Array.from({ length: 18 }, (_, i) => i + 1),
          holesCount
        );
        return {
          entry,
          score: s,
          dots,
          pars: tee?.pars ?? new Array(18).fill(4),
          holesCount,
        };
      });

      const maxHoles = roundEntries[0]?.holesCount ?? 18;
      if (!event.skinsCarryover) carryover = 0;

      for (let h = 0; h < maxHoles; h++) {
        const candidates: { entry: EventEntry; val: number; par: number }[] = [];
        for (const re of roundEntries) {
          if (!re.score || re.score.status === 'WD' || re.score.status === 'DQ' || re.score.status === 'NS') {
            continue;
          }
          const gv = re.score.holes[h];
          if (gv === null || gv === undefined) continue;
          const val = kind === 'gross' ? gv : gv - (re.dots[h] ?? 0);
          candidates.push({ entry: re.entry, val, par: re.pars[h] ?? 4 });
        }

        if (candidates.length === 0) {
          holeRows.push({
            roundId: round.id,
            roundNumber: round.roundNumber,
            holeNumber: h + 1,
            par: roundEntries[0]?.pars[h] ?? 4,
            lowestScore: null,
            winnerEntryId: null,
            winnerName: '—',
            isTie: false,
            skinsCount: 0,
          });
          continue;
        }
        const minVal = Math.min(...candidates.map((c) => c.val));
        const lowest = candidates.filter((c) => c.val === minVal);

        if (lowest.length === 1) {
          const winner = lowest[0];
          const skinsWon = 1 + (event.skinsCarryover ? carryover : 0);
          carryover = 0;
          const playerName = winner.entry.player
            ? `${winner.entry.player.lastName}, ${winner.entry.player.firstName}`
            : `#${winner.entry.playerId}`;
          holeWinners.push({
            roundId: round.id,
            roundNumber: round.roundNumber,
            holeNumber: h + 1,
            par: winner.par,
            winningScore: winner.val,
            skinsCount: skinsWon,
            entryId: winner.entry.id,
            playerName,
            payoutAmount: 0,
          });
          holeRows.push({
            roundId: round.id,
            roundNumber: round.roundNumber,
            holeNumber: h + 1,
            par: winner.par,
            lowestScore: winner.val,
            winnerEntryId: winner.entry.id,
            winnerName: playerName,
            isTie: false,
            skinsCount: skinsWon,
          });
        } else {
          if (event.skinsCarryover) carryover += 1;
          holeRows.push({
            roundId: round.id,
            roundNumber: round.roundNumber,
            holeNumber: h + 1,
            par: lowest[0].par,
            lowestScore: minVal,
            winnerEntryId: null,
            winnerName: 'Tie',
            isTie: true,
            skinsCount: 0,
          });
        }
      }
    }

    const totalSkinsWon = holeWinners.reduce((sum, hw) => sum + hw.skinsCount, 0);
    const valuePerSkin = totalSkinsWon > 0 ? floorToHalfDollar(scopePot / totalSkinsWon) : 0;

    const playerAgg = new Map<
      number,
      { entryId: number; playerName: string; skinsCount: number; payout: number; holesWon: number[] }
    >();

    for (const hw of holeWinners) {
      hw.payoutAmount = floorToHalfDollar(hw.skinsCount * valuePerSkin);
      const existing = playerAgg.get(hw.entryId) ?? {
        entryId: hw.entryId,
        playerName: hw.playerName,
        skinsCount: 0,
        payout: 0,
        holesWon: [],
      };
      existing.skinsCount += hw.skinsCount;
      existing.payout = Math.round((existing.payout + hw.payoutAmount) * 100) / 100;
      existing.holesWon.push(hw.holeNumber);
      playerAgg.set(hw.entryId, existing);
    }

    return {
      scopeLabel: scope.label,
      flightId: scope.flightId,
      divisionName: scope.divisionName,
      kind,
      pot: scopePot,
      totalSkinsWon,
      valuePerSkin,
      unwonCarryoverSkins: event.skinsCarryover ? carryover : 0,
      holeRows,
      holeWinners,
      playerTotals: Array.from(playerAgg.values()).sort((a, b) => b.skinsCount - a.skinsCount),
    };
  });
}

/**
 * Generates standard progressive payout percentage weights summing to 100% for N paid places.
 */
export function generatePlaceWeights(paidSpots: number): number[] {
  if (paidSpots <= 0) return [];
  if (paidSpots === 1) return [100];
  if (paidSpots === 2) return [65, 35];
  if (paidSpots === 3) return [50, 30, 20];
  if (paidSpots === 4) return [40, 28, 19, 13];
  if (paidSpots === 5) return [34, 24, 18, 14, 10];

  // Smooth geometric decay for 6+ spots
  const raw: number[] = [];
  for (let i = 0; i < paidSpots; i++) {
    raw.push(Math.pow(0.76, i));
  }
  const sum = raw.reduce((a, b) => a + b, 0);
  const rounded = raw.map((w) => Math.round((w / sum) * 100));
  const diff = 100 - rounded.reduce((a, b) => a + b, 0);
  rounded[0] += diff;
  return rounded;
}

export interface PayoutAward {
  positionLabel: string;
  position: number;
  entryId: number;
  playerName: string;
  score: number;
  amount: number;
}

export interface FlightPayoutBreakdown {
  flightId: number | null;
  flightName: string;
  playerCount: number;
  payFieldPct: number;
  paidSpots: number;
  flightPurse: number;
  grossPurse: number;
  netPurse: number;
  placeWeights: number[];
  grossAwards: PayoutAward[];
  netAwards: PayoutAward[];
}

export interface EventPayoutSummary {
  totalPurse: number;
  allocatedPurse: number;
  flights: FlightPayoutBreakdown[];
  playerCombinedPayouts: {
    entryId: number;
    playerName: string;
    flightName: string;
    grossAmount: number;
    netAmount: number;
    grossSkinsAmount: number;
    netSkinsAmount: number;
    totalAmount: number;
  }[];
}

export function floorToHalfDollar(value: number): number {
  if (value <= 0) return 0;
  return Math.floor(value * 2 + 1e-9) / 2;
}

function roundMoney(value: number, mode: 'half_dollar' | 'dollars' | 'cents'): number {
  if (mode === 'half_dollar') return floorToHalfDollar(value);
  return mode === 'dollars' ? Math.floor(value + 1e-9) : Math.floor(value * 100 + 1e-9) / 100;
}

function distributePurseToStandings(
  rows: IndividualLeaderboardRow[],
  purse: number,
  paidSpots: number,
  weights: number[],
  key: 'gross' | 'net',
  payoutConfig: PayoutConfig
): PayoutAward[] {
  if (purse <= 0 || paidSpots <= 0 || rows.length === 0) return [];

  const valid = rows.filter((r) => (key === 'gross' ? r.totalGross !== null : r.totalNet !== null));
  if (valid.length === 0) return [];

  const actualSpots = Math.min(paidSpots, valid.length);
  const activeWeights =
    weights.length === actualSpots ? weights : generatePlaceWeights(actualSpots);

  // Raw per-slot payouts (flooring to nearest $0.50 happens on each player's final award)
  const slotPayouts = activeWeights.map((w) => (purse * w) / 100);

  // Sort candidates
  const sorted = [...valid].sort((a, b) => {
    const av = key === 'gross' ? a.totalGross! : a.totalNet!;
    const bv = key === 'gross' ? b.totalGross! : b.totalNet!;
    if (av !== bv) return av - bv;
    if (payoutConfig.tieMode === 'match_of_cards') {
      const vecA = key === 'gross' ? a.countbackGross : a.countbackNet;
      const vecB = key === 'gross' ? b.countbackGross : b.countbackNet;
      return compareVectorsAsc(vecA, vecB);
    }
    return 0;
  });

  const awards: PayoutAward[] = [];
  let i = 0;
  while (i < sorted.length && i < actualSpots) {
    let j = i + 1;
    while (j < sorted.length) {
      const sameScore =
        (key === 'gross' ? sorted[i].totalGross : sorted[i].totalNet) ===
        (key === 'gross' ? sorted[j].totalGross : sorted[j].totalNet);
      if (!sameScore) break;
      if (payoutConfig.tieMode === 'match_of_cards') {
        const vecI = key === 'gross' ? sorted[i].countbackGross : sorted[i].countbackNet;
        const vecJ = key === 'gross' ? sorted[j].countbackGross : sorted[j].countbackNet;
        if (compareVectorsAsc(vecI, vecJ) !== 0) break;
      }
      j++;
    }

    const tiedCount = j - i;
    let pooled = 0;
    for (let s = i; s < Math.min(j, actualSpots); s++) {
      pooled += slotPayouts[s] ?? 0;
    }
    // Round every payout down to nearest $0.50 (e.g. $33.33 -> $33.00, $45.87 -> $45.50)
    const perPlayer = floorToHalfDollar(pooled / tiedCount);
    const pos = i + 1;
    const posLabel = tiedCount > 1 ? `T${pos}` : `${pos}`;

    for (let k = i; k < j; k++) {
      const r = sorted[k];
      if (perPlayer > 0) {
        awards.push({
          positionLabel: posLabel,
          position: pos,
          entryId: r.entryId,
          playerName: r.playerName,
          score: key === 'gross' ? r.totalGross! : r.totalNet!,
          amount: perPlayer,
        });
      }
    }
    i = j;
  }

  return awards;
}

export function calculateEventPayouts(
  bundle: EventBundle,
  leaderboard: IndividualLeaderboardRow[]
): EventPayoutSummary {
  const { event, flights, entries } = bundle;
  const cfg = event.payoutConfig;
  const totalPurse = cfg.totalPurse;

  const flightGroups: { flightId: number | null; flightName: string; payFieldPct: number; customSharePct?: number | null; rows: IndividualLeaderboardRow[]; entryCount: number }[] =
    flights.length > 0
      ? flights.map((f) => {
          const fSettings = cfg.flightSettings?.[f.id];
          return {
            flightId: f.id,
            flightName: f.name,
            payFieldPct: fSettings?.payFieldPct ?? f.payFieldPct ?? 25,
            customSharePct: fSettings?.customFlightSharePct ?? f.customPursePct,
            rows: leaderboard.filter((r) => r.flightId === f.id),
            entryCount: entries.filter((e) => e.flightId === f.id).length,
          };
        })
      : [
          {
            flightId: null,
            flightName: 'Overall Field',
            payFieldPct: cfg.flightSettings?.[0]?.payFieldPct ?? 25,
            customSharePct: 100,
            rows: leaderboard,
            entryCount: entries.length,
          },
        ];

  const totalFieldEntries = Math.max(
    1,
    flightGroups.reduce((s, g) => s + g.entryCount, 0)
  );
  const customShareSum = flightGroups.reduce((s, g) => s + (g.customSharePct ?? 0), 0);

  const flightBreakdowns: FlightPayoutBreakdown[] = flightGroups.map((fg) => {
    let flightShare = 1 / flightGroups.length;
    if (cfg.flightAllocationMode === 'proportional') {
      flightShare = fg.entryCount / totalFieldEntries;
    } else if (cfg.flightAllocationMode === 'custom' && customShareSum > 0) {
      flightShare = (fg.customSharePct ?? 0) / customShareSum;
    }

    const flightPurse = Math.round(totalPurse * flightShare * 100) / 100;
    const grossPurse = Math.round(((flightPurse * cfg.grossPct) / 100) * 100) / 100;
    const netPurse = Math.round((flightPurse - grossPurse) * 100) / 100;

    const paidSpots =
      fg.entryCount > 0 ? Math.max(1, Math.round((fg.entryCount * fg.payFieldPct) / 100)) : 0;
    const customWeights = fg.flightId !== null ? cfg.flightSettings?.[fg.flightId]?.placeWeights : cfg.flightSettings?.[0]?.placeWeights;
    const placeWeights =
      customWeights && customWeights.length === paidSpots
        ? customWeights
        : generatePlaceWeights(paidSpots);

    // Iterative no-double-dipping resolution:
    // A player cannot cash in both Gross and Net; they keep whichever side pays more
    // (Gross wins on equal payout) and are removed from the other side, sliding remaining players up.
    const excludedFromGross = new Set<number>();
    const excludedFromNet = new Set<number>();
    let grossAwards: PayoutAward[] = [];
    let netAwards: PayoutAward[] = [];

    for (let iter = 0; iter <= fg.rows.length + 2; iter++) {
      grossAwards = distributePurseToStandings(
        fg.rows.filter((r) => !excludedFromGross.has(r.entryId)),
        grossPurse,
        paidSpots,
        placeWeights,
        'gross',
        cfg
      );
      netAwards = distributePurseToStandings(
        fg.rows.filter((r) => !excludedFromNet.has(r.entryId)),
        netPurse,
        paidSpots,
        placeWeights,
        'net',
        cfg
      );

      const grossByEntry = new Map(grossAwards.map((a) => [a.entryId, a]));
      const conflicts = netAwards
        .filter((na) => grossByEntry.has(na.entryId))
        .map((na) => ({
          entryId: na.entryId,
          grossAmt: grossByEntry.get(na.entryId)!.amount,
          netAmt: na.amount,
          maxAmt: Math.max(grossByEntry.get(na.entryId)!.amount, na.amount),
        }));

      if (conflicts.length === 0) break;

      // Resolve highest-payout conflict first so cascading shifts are deterministic
      conflicts.sort((a, b) => b.maxAmt - a.maxAmt || b.grossAmt - a.grossAmt || a.entryId - b.entryId);
      const top = conflicts[0];
      if (top.grossAmt >= top.netAmt) {
        excludedFromNet.add(top.entryId);
      } else {
        excludedFromGross.add(top.entryId);
      }
    }

    return {
      flightId: fg.flightId,
      flightName: fg.flightName,
      playerCount: fg.entryCount,
      payFieldPct: fg.payFieldPct,
      paidSpots,
      flightPurse,
      grossPurse,
      netPurse,
      placeWeights,
      grossAwards,
      netAwards,
    };
  });

  // Combine with Skins payouts
  const grossSkins = event.skinsGrossEnabled ? calculateSkins(bundle, 'gross') : [];
  const netSkins = event.skinsNetEnabled ? calculateSkins(bundle, 'net') : [];

  const combined = new Map<
    number,
    {
      entryId: number;
      playerName: string;
      flightName: string;
      grossAmount: number;
      netAmount: number;
      grossSkinsAmount: number;
      netSkinsAmount: number;
      totalAmount: number;
    }
  >();

  const ensurePlayer = (entryId: number, playerName: string, flightName: string) => {
    let rec = combined.get(entryId);
    if (!rec) {
      rec = {
        entryId,
        playerName,
        flightName,
        grossAmount: 0,
        netAmount: 0,
        grossSkinsAmount: 0,
        netSkinsAmount: 0,
        totalAmount: 0,
      };
      combined.set(entryId, rec);
    }
    return rec;
  };

  for (const fb of flightBreakdowns) {
    for (const ga of fb.grossAwards) {
      const rec = ensurePlayer(ga.entryId, ga.playerName, fb.flightName);
      rec.grossAmount = Math.round((rec.grossAmount + ga.amount) * 100) / 100;
    }
    for (const na of fb.netAwards) {
      const rec = ensurePlayer(na.entryId, na.playerName, fb.flightName);
      rec.netAmount = Math.round((rec.netAmount + na.amount) * 100) / 100;
    }
  }

  for (const gs of grossSkins) {
    for (const pt of gs.playerTotals) {
      const lbRow = leaderboard.find((r) => r.entryId === pt.entryId);
      const rec = ensurePlayer(pt.entryId, pt.playerName, lbRow?.flightName ?? gs.scopeLabel);
      rec.grossSkinsAmount = Math.round((rec.grossSkinsAmount + pt.payout) * 100) / 100;
    }
  }

  for (const ns of netSkins) {
    for (const pt of ns.playerTotals) {
      const lbRow = leaderboard.find((r) => r.entryId === pt.entryId);
      const rec = ensurePlayer(pt.entryId, pt.playerName, lbRow?.flightName ?? ns.scopeLabel);
      rec.netSkinsAmount = Math.round((rec.netSkinsAmount + pt.payout) * 100) / 100;
    }
  }

  for (const rec of combined.values()) {
    rec.totalAmount =
      Math.round(
        (rec.grossAmount + rec.netAmount + rec.grossSkinsAmount + rec.netSkinsAmount) * 100
      ) / 100;
  }

  const allocatedPurse = flightBreakdowns.reduce((s, f) => s + f.flightPurse, 0);

  return {
    totalPurse,
    allocatedPurse,
    flights: flightBreakdowns,
    playerCombinedPayouts: Array.from(combined.values()).sort((a, b) => b.totalAmount - a.totalAmount),
  };
}

export interface CartSignItem {
  group: PairingGroup;
  cartIndexInGroup: number;
  cartsInGroup: number;
  riders: PairingMember[];
}

/**
 * Builds printable cart signs for a round:
 * - Only players who are riding (!isWalking) are placed on a cart.
 * - Maximum of 2 riders per cart (e.g., 3 riders -> 2 + 1; 4 riders -> 2 + 2).
 */
export function buildCartSigns(groups: PairingGroup[]): CartSignItem[] {
  const signs: CartSignItem[] = [];
  for (const g of groups) {
    const riders = g.members.filter((m) => !m.isWalking);
    if (riders.length === 0) continue;
    const carts: PairingMember[][] = [];
    for (let i = 0; i < riders.length; i += 2) {
      carts.push(riders.slice(i, i + 2));
    }
    carts.forEach((pair, idx) => {
      signs.push({
        group: g,
        cartIndexInGroup: idx + 1,
        cartsInGroup: carts.length,
        riders: pair,
      });
    });
  }
  return signs;
}
