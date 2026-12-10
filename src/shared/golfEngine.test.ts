import { describe, expect, it } from 'vitest';
import {
  allocateStrokeDots,
  buildCartSigns,
  buildIndividualLeaderboard,
  calculateCourseHandicap,
  calculateEventPayouts,
  calculatePlayingHandicap,
  calculateScrambleTeamHandicap,
  calculateSkins,
  floorToHalfDollar,
  formatCourseHandicap,
  formatHandicapIndex,
  generatePlaceWeights,
  parseHandicapInput,
} from './golfEngine';
import { DEFAULT_PAYOUT_CONFIG, DEFAULT_STABLEFORD_POINTS, EventBundle } from './types';

describe('WHS Course Handicap & Stroke Dots', () => {
  it('computes 18-hole WHS Course Handicap accurately including plus handicaps', () => {
    const ch = calculateCourseHandicap(12.4, {
      courseRating: 71.8,
      slopeRating: 128,
      parTotal: 72,
    });
    // 12.4 * (128 / 113) + (71.8 - 72) = 14.046 - 0.2 = 13.846 -> 14
    expect(ch).toBe(14);

    // Plus handicap: +1.2 parses to -1.2 and formats back to "+1.2"
    const plusIdx = parseHandicapInput('+1.2');
    expect(plusIdx).toBe(-1.2);
    expect(formatHandicapIndex(plusIdx)).toBe('+1.2');

    const plusCh = calculateCourseHandicap(plusIdx, {
      courseRating: 72.0,
      slopeRating: 130,
      parTotal: 72,
    });
    // -1.2 * (130 / 113) + 0 = -1.38 -> -1 (displays as "+1")
    expect(plusCh).toBe(-1);
    expect(formatCourseHandicap(plusCh)).toBe('+1');
  });

  it('distributes stroke dots for single, >18, and plus handicaps', () => {
    const si = [1, 3, 5, 7, 9, 11, 13, 15, 17, 2, 4, 6, 8, 10, 12, 14, 16, 18];
    const dots5 = allocateStrokeDots(5, si, 18);
    expect(dots5.reduce((a, b) => a + b, 0)).toBe(5);
    expect(dots5[0]).toBe(1); // SI 1
    expect(dots5[9]).toBe(1); // SI 2
    expect(dots5[1]).toBe(1); // SI 3
    expect(dots5[10]).toBe(1); // SI 4
    expect(dots5[2]).toBe(1); // SI 5
    expect(dots5[3]).toBe(0); // SI 7

    const dots22 = allocateStrokeDots(22, si, 18);
    expect(dots22.reduce((a, b) => a + b, 0)).toBe(22);
    expect(dots22[0]).toBe(2); // SI 1 gets 2 dots
    expect(dots22[17]).toBe(1); // SI 18 gets 1 dot

    const dotsPlus2 = allocateStrokeDots(-2, si, 18);
    expect(dotsPlus2.reduce((a, b) => a + b, 0)).toBe(-2);
    expect(dotsPlus2[17]).toBe(-1); // SI 18
    expect(dotsPlus2[8]).toBe(-1); // SI 17
    expect(dotsPlus2[16]).toBe(0); // SI 16 gets 0 strokes
  });

  it('computes scramble team handicap weights', () => {
    expect(calculateScrambleTeamHandicap([4, 10, 16, 22])).toBe(
      Math.round(4 * 0.2 + 10 * 0.15 + 16 * 0.1 + 22 * 0.05)
    );
  });
});

describe('Multi-Venue Stroke Play, Skins & Payouts', () => {
  const siA = [1, 3, 5, 7, 9, 11, 13, 15, 17, 2, 4, 6, 8, 10, 12, 14, 16, 18];
  const pars = new Array(18).fill(4);

  const sampleBundle: EventBundle = {
    event: {
      id: 1,
      name: 'Two-Venue Club Championship',
      subtitle: 'Member Stroke Play + Skins',
      startDate: '2026-06-15',
      endDate: '2026-06-16',
      status: 'active',
      primaryFormat: 'stroke_individual',
      handicapMode: 'whs',
      handicapAllowancePct: 100,
      teamSize: 1,
      bestBallCount: 1,
      skinsGrossEnabled: true,
      skinsNetEnabled: true,
      skinsCarryover: false,
      skinsScope: 'field',
      skinsGrossPot: 200,
      skinsNetPot: 200,
      skinsNetMaxHandicap: null,
      payoutEnabled: true,
      payoutConfig: {
        ...DEFAULT_PAYOUT_CONFIG,
        totalPurse: 1000,
        grossPct: 40,
        netPct: 60,
        flightAllocationMode: 'proportional',
        tieMode: 'split',
        roundTo: 'dollars',
        flightSettings: {
          1: { payFieldPct: 50 }, // 4 players -> top 2 paid
        },
      },
      stablefordPoints: DEFAULT_STABLEFORD_POINTS,
      quotaBase: 36,
      tieBreakerMode: 'match_of_cards',
    },
    venues: [
      {
        id: 10,
        eventId: 1,
        courseId: 100,
        label: 'North Course',
        sortOrder: 1,
        course: {
          id: 100,
          name: 'North Course',
          city: 'Pinehurst',
          state: 'NC',
          holesCount: 18,
          notes: '',
          tees: [
            {
              id: 1000,
              courseId: 100,
              name: 'Blue',
              color: '#1d4ed8',
              gender: 'M',
              courseRating: 72.0,
              slopeRating: 125,
              parTotal: 72,
              pars,
              strokeIndex: siA,
              yardages: new Array(18).fill(380),
            },
          ],
        },
      },
      {
        id: 20,
        eventId: 1,
        courseId: 200,
        label: 'South Course',
        sortOrder: 2,
        course: {
          id: 200,
          name: 'South Course',
          city: 'Pinehurst',
          state: 'NC',
          holesCount: 18,
          notes: '',
          tees: [
            {
              id: 2000,
              courseId: 200,
              name: 'Blue',
              color: '#1d4ed8',
              gender: 'M',
              courseRating: 74.0,
              slopeRating: 138,
              parTotal: 72,
              pars,
              strokeIndex: siA,
              yardages: new Array(18).fill(400),
            },
          ],
        },
      },
    ],
    rounds: [
      {
        id: 1,
        eventId: 1,
        roundNumber: 1,
        name: 'Round 1 (North)',
        roundDate: '2026-06-15',
        startType: 'tee_times',
        firstTeeTime: '08:00',
        intervalMinutes: 10,
        defaultVenueId: 10,
      },
      {
        id: 2,
        eventId: 1,
        roundNumber: 2,
        name: 'Round 2 (South)',
        roundDate: '2026-06-16',
        startType: 'tee_times',
        firstTeeTime: '08:00',
        intervalMinutes: 10,
        defaultVenueId: 20,
      },
    ],
    flights: [
      {
        id: 1,
        eventId: 1,
        name: 'Championship Flight',
        division: 'Open',
        minIndex: 0,
        maxIndex: 18,
        sortOrder: 1,
        payFieldPct: 50,
        customPursePct: null,
      },
    ],
    teams: [],
    entries: [
      {
        id: 1,
        eventId: 1,
        playerId: 1,
        flightId: 1,
        teamId: null,
        handicapIndexSnapshot: 4.0,
        manualCourseHandicap: null,
        defaultTeeId: null,
        paidEntry: true,
        inGrossSkins: true,
        inNetSkins: true,
        player: {
          id: 1,
          firstName: 'Alex',
          lastName: 'Morgan',
          email: '',
          phone: '',
          ghinNumber: '111',
          gender: 'M',
          divisionTag: '',
          handicapIndex: 4.0,
          customHandicap: null,
          useCustomHandicap: false,
          homeCourseId: null,
          homeTeeId: null,
          notes: '',
        },
      },
      {
        id: 2,
        eventId: 1,
        playerId: 2,
        flightId: 1,
        teamId: null,
        handicapIndexSnapshot: 12.0,
        manualCourseHandicap: null,
        defaultTeeId: null,
        paidEntry: true,
        inGrossSkins: true,
        inNetSkins: true,
        player: {
          id: 2,
          firstName: 'Sam',
          lastName: 'Lee',
          email: '',
          phone: '',
          ghinNumber: '222',
          gender: 'M',
          divisionTag: '',
          handicapIndex: 12.0,
          customHandicap: null,
          useCustomHandicap: false,
          homeCourseId: null,
          homeTeeId: null,
          notes: '',
        },
      },
      {
        id: 3,
        eventId: 1,
        playerId: 3,
        flightId: 1,
        teamId: null,
        handicapIndexSnapshot: 10.0,
        manualCourseHandicap: 10, // manual override
        defaultTeeId: null,
        paidEntry: true,
        inGrossSkins: true,
        inNetSkins: true,
        player: {
          id: 3,
          firstName: 'Chris',
          lastName: 'Patel',
          email: '',
          phone: '',
          ghinNumber: '333',
          gender: 'M',
          divisionTag: '',
          handicapIndex: 10.0,
          customHandicap: 10,
          useCustomHandicap: true,
          homeCourseId: null,
          homeTeeId: null,
          notes: '',
        },
      },
      {
        id: 4,
        eventId: 1,
        playerId: 4,
        flightId: 1,
        teamId: null,
        handicapIndexSnapshot: 16.0,
        manualCourseHandicap: null,
        defaultTeeId: null,
        paidEntry: true,
        inGrossSkins: true,
        inNetSkins: true,
        player: {
          id: 4,
          firstName: 'Jordan',
          lastName: 'Kim',
          email: '',
          phone: '',
          ghinNumber: '444',
          gender: 'M',
          divisionTag: '',
          handicapIndex: 16.0,
          customHandicap: null,
          useCustomHandicap: false,
          homeCourseId: null,
          homeTeeId: null,
          notes: '',
        },
      },
    ],
    groups: [],
    scores: [
      // Round 1 North
      {
        id: 1,
        roundId: 1,
        eventEntryId: 1,
        eventVenueId: 10,
        teeId: 1000,
        holes: [3, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4], // 71 gross
        grossTotal: 71,
        courseHandicap: 4,
        playingHandicap: 4,
        netTotal: 67,
        status: 'ok',
      },
      {
        id: 2,
        roundId: 1,
        eventEntryId: 2,
        eventVenueId: 10,
        teeId: 1000,
        holes: [4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 5], // 73 gross
        grossTotal: 73,
        courseHandicap: 13,
        playingHandicap: 13,
        netTotal: 60,
        status: 'ok',
      },
      {
        id: 3,
        roundId: 1,
        eventEntryId: 3,
        eventVenueId: 10,
        teeId: 1000,
        holes: new Array(18).fill(5), // 90
        grossTotal: 90,
        courseHandicap: 10,
        playingHandicap: 10,
        netTotal: 80,
        status: 'ok',
      },
      {
        id: 4,
        roundId: 1,
        eventEntryId: 4,
        eventVenueId: 10,
        teeId: 1000,
        holes: new Array(18).fill(5), // 90
        grossTotal: 90,
        courseHandicap: 18,
        playingHandicap: 18,
        netTotal: 72,
        status: 'ok',
      },
    ],
    matches: [],
  };

  it('builds multi-venue leaderboard and ranks gross and net', () => {
    const lb = buildIndividualLeaderboard(sampleBundle);
    const alex = lb.find((r) => r.entryId === 1)!;
    const sam = lb.find((r) => r.entryId === 2)!;
    expect(alex.totalGross).toBe(71);
    expect(alex.grossRank).toBe('1');
    expect(sam.totalNet).toBe(60);
    expect(sam.netRank).toBe('1');
  });

  it('calculates gross and net skins accurately', () => {
    const grossSkins = calculateSkins(sampleBundle, 'gross');
    expect(grossSkins[0].totalSkinsWon).toBe(2); // Hole 1 (3) and Hole 18 (4)
    expect(grossSkins[0].holeWinners[0].holeNumber).toBe(1);
    expect(grossSkins[0].holeWinners[0].payoutAmount).toBe(100);
  });

  it('calculates flighted percentage-based payouts summing exactly to total purse', () => {
    const lb = buildIndividualLeaderboard(sampleBundle);
    const payouts = calculateEventPayouts(sampleBundle, lb);
    expect(payouts.allocatedPurse).toBe(1000);
    expect(payouts.flights[0].paidSpots).toBe(2); // 50% of 4 players = 2
    expect(payouts.flights[0].grossPurse).toBe(400);
    expect(payouts.flights[0].netPurse).toBe(600);
    expect(generatePlaceWeights(3)).toEqual([50, 30, 20]);
  });

  it('splits riding players into carts with a maximum of 2 riders per cart and excludes walkers', () => {
    const makeMember = (id: number, isWalking: boolean) => ({
      id,
      groupId: 1,
      eventEntryId: id,
      teeId: null,
      cartNumber: '',
      isWalking,
      seatPosition: id,
    });
    const baseGroup = {
      id: 1,
      roundId: 1,
      eventVenueId: 10,
      teeTime: '08:00',
      startingHole: 1,
      startingWave: '',
      groupNumber: 1,
      notes: '',
    };

    // 3 riders + 1 walker -> 2 carts (2 riders, 1 rider)
    const signs3 = buildCartSigns([
      {
        ...baseGroup,
        members: [
          makeMember(1, false),
          makeMember(2, true), // walker excluded
          makeMember(3, false),
          makeMember(4, false),
        ],
      },
    ]);
    expect(signs3).toHaveLength(2);
    expect(signs3[0].riders.map((r) => r.eventEntryId)).toEqual([1, 3]);
    expect(signs3[1].riders.map((r) => r.eventEntryId)).toEqual([4]);

    // 4 riders -> 2 carts (2 + 2)
    const signs4 = buildCartSigns([
      {
        ...baseGroup,
        members: [
          makeMember(1, false),
          makeMember(2, false),
          makeMember(3, false),
          makeMember(4, false),
        ],
      },
    ]);
    expect(signs4).toHaveLength(2);
    expect(signs4[0].riders).toHaveLength(2);
    expect(signs4[1].riders).toHaveLength(2);

    // All walkers -> 0 cart signs
    const signs0 = buildCartSigns([
      { ...baseGroup, members: [makeMember(1, true), makeMember(2, true)] },
    ]);
    expect(signs0).toHaveLength(0);
  });

  it('rounds payouts down to the nearest $0.50 for skins and placements', () => {
    expect(floorToHalfDollar(33.33)).toBe(33);
    expect(floorToHalfDollar(45.87)).toBe(45.5);
    expect(floorToHalfDollar(33.5)).toBe(33.5);
    expect(floorToHalfDollar(100 / 3)).toBe(33);
  });

  it('prevents double-dipping between Gross and Net (highest payout wins; Gross wins ties) while keeping Skins independent', () => {
    // Give Alex (entry 1) BOTH lowest Gross (71) AND lowest Net (67) vs Sam (73 gross, 68 net)
    const noDoubleDipBundle: EventBundle = {
      ...sampleBundle,
      event: {
        ...sampleBundle.event,
        skinsGrossPot: 100, // 3 skins -> $33.33 -> $33.00 each
        payoutConfig: {
          ...sampleBundle.event.payoutConfig,
          totalPurse: 1000,
          grossPct: 50, // $500 gross -> 1st $325, 2nd $175
          netPct: 50, // $500 net -> 1st $325, 2nd $175 (equal payout -> Gross takes precedence!)
          flightSettings: { 1: { payFieldPct: 50 } }, // top 2 paid
        },
      },
      scores: [
        // Alex: 71 gross, hcp 4 -> 67 net (1st Gross, 1st Net)
        { ...sampleBundle.scores[0], courseHandicap: 4, playingHandicap: 4, netTotal: 67 },
        // Sam: 73 gross, hcp 5 -> 68 net (2nd Gross, 2nd Net)
        { ...sampleBundle.scores[1], courseHandicap: 5, playingHandicap: 5, netTotal: 68 },
        // Chris: 90 gross, hcp 20 -> 70 net (3rd Net -> slides up!)
        { ...sampleBundle.scores[2], courseHandicap: 20, playingHandicap: 20, netTotal: 70 },
        // Jordan: 90 gross, hcp 18 -> 72 net (4th Net -> slides up!)
        { ...sampleBundle.scores[3], courseHandicap: 18, playingHandicap: 18, netTotal: 72 },
      ],
    };

    const lb = buildIndividualLeaderboard(noDoubleDipBundle);
    const payouts = calculateEventPayouts(noDoubleDipBundle, lb);
    const fl = payouts.flights[0];

    const grossIds = new Set(fl.grossAwards.map((a) => a.entryId));
    const netIds = new Set(fl.netAwards.map((a) => a.entryId));

    // Zero overlap between Gross and Net placement winners
    for (const id of grossIds) {
      expect(netIds.has(id)).toBe(false);
    }
    // Equal 1st place payout ($325) -> Alex takes Gross (precedence over Net)
    expect(fl.grossAwards[0].entryId).toBe(1);
    expect(fl.grossAwards[0].amount).toBe(325);
    // Sam also takes Gross ($175) or Net ($325) -> Net pays MORE ($325 > $175), so Sam takes Net 1st!
    expect(fl.netAwards[0].entryId).toBe(2);
    expect(fl.netAwards[0].amount).toBe(325);
  });

  it('caps Net Skins handicap strokes without affecting the main Net tournament', () => {
    const cappedBundle: EventBundle = {
      ...sampleBundle,
      event: {
        ...sampleBundle.event,
        skinsNetMaxHandicap: 18,
      },
      scores: [
        // Entry 1: shoots 4 on every hole, hcp 0 -> net 4 on every hole
        {
          ...sampleBundle.scores[0],
          holes: new Array(18).fill(4),
          grossTotal: 72,
          courseHandicap: 0,
          playingHandicap: 0,
          netTotal: 72,
        },
        // Entry 2: shoots 5 on every hole, hcp 24 -> in main Net gets 24 strokes (net 66),
        // but in Net Skins capped at 18 -> 1 stroke per hole -> net 4 on every hole (ties Entry 1 -> 0 skins!)
        {
          ...sampleBundle.scores[1],
          holes: new Array(18).fill(5),
          grossTotal: 90,
          courseHandicap: 24,
          playingHandicap: 24,
          netTotal: 66,
        },
      ],
      entries: [
        { ...sampleBundle.entries[0], manualCourseHandicap: 0 },
        { ...sampleBundle.entries[1], manualCourseHandicap: 24 },
      ],
    };

    const lb = buildIndividualLeaderboard(cappedBundle);
    expect(lb.find((r) => r.entryId === 2)!.totalNet).toBe(66); // Full 24 handicap kept in main Net!

    const netSkins = calculateSkins(cappedBundle, 'net');
    expect(netSkins[0].totalSkinsWon).toBe(0); // Capped at 18 -> 5 - 1 = 4 ties 4 - 0 = 4 on every hole!
  });

  it('groups skins by Division and emits full 18-hole rows with Tie and Winner names', () => {
    const divBundle: EventBundle = {
      ...sampleBundle,
      event: {
        ...sampleBundle.event,
        skinsScope: 'division',
        skinsGrossPot: 200,
      },
      flights: [
        { ...sampleBundle.flights[0], id: 1, name: 'Championship', division: 'Regular' },
        { ...sampleBundle.flights[0], id: 2, name: 'First Flight', division: 'Regular' },
        { ...sampleBundle.flights[0], id: 3, name: 'Senior Championship', division: 'Senior' },
      ],
      entries: [
        { ...sampleBundle.entries[0], flightId: 1 }, // Regular
        { ...sampleBundle.entries[1], flightId: 2 }, // Regular
        { ...sampleBundle.entries[2], flightId: 3 }, // Senior
        { ...sampleBundle.entries[3], flightId: 3 }, // Senior
      ],
    };

    const skins = calculateSkins(divBundle, 'gross', 1);
    expect(skins).toHaveLength(2);
    expect(skins[0].scopeLabel).toBe('Regular Division');
    expect(skins[1].scopeLabel).toBe('Senior Division');
    expect(skins[0].holeRows).toHaveLength(18);
    expect(skins[0].holeRows[0].winnerName).toBe('Morgan, Alex');
    expect(skins[0].holeRows[1].winnerName).toBe('Tie');
    expect(skins[0].holeRows[1].isTie).toBe(true);
  });
});
