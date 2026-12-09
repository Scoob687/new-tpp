export type TournamentFormat =
  | 'stroke_individual'
  | 'best_ball'
  | 'scramble'
  | 'shamble'
  | 'alternate_shot'
  | 'chapman'
  | 'stableford'
  | 'quota'
  | 'match_play_individual'
  | 'match_play_fourball';

export interface FormatDefinition {
  id: TournamentFormat;
  label: string;
  description: string;
  defaultAllowancePct: number;
  isTeamFormat: boolean;
  defaultTeamSize: number;
  supportsBestBallCount?: boolean;
}

export const FORMAT_DEFINITIONS: FormatDefinition[] = [
  {
    id: 'stroke_individual',
    label: 'Individual Stroke Play',
    description: '18/36/54/72-hole total gross and net strokes.',
    defaultAllowancePct: 95,
    isTeamFormat: false,
    defaultTeamSize: 1,
  },
  {
    id: 'best_ball',
    label: 'Best Ball (Four-Ball)',
    description: 'Each player plays own ball; lowest 1 or 2 scores count per hole.',
    defaultAllowancePct: 85,
    isTeamFormat: true,
    defaultTeamSize: 2,
    supportsBestBallCount: true,
  },
  {
    id: 'scramble',
    label: 'Scramble (Captain’s Choice)',
    description: 'All tee off, select best shot each time until holed.',
    defaultAllowancePct: 100,
    isTeamFormat: true,
    defaultTeamSize: 4,
  },
  {
    id: 'shamble',
    label: 'Shamble',
    description: 'Select best tee shot, then each player plays own ball out.',
    defaultAllowancePct: 85,
    isTeamFormat: true,
    defaultTeamSize: 4,
    supportsBestBallCount: true,
  },
  {
    id: 'alternate_shot',
    label: 'Alternate Shot (Foursomes)',
    description: 'Partners alternate shots with one ball per team.',
    defaultAllowancePct: 50,
    isTeamFormat: true,
    defaultTeamSize: 2,
  },
  {
    id: 'chapman',
    label: 'Chapman / Pinehurst',
    description: 'Both tee off, switch for second shot, pick best, alternate in.',
    defaultAllowancePct: 60,
    isTeamFormat: true,
    defaultTeamSize: 2,
  },
  {
    id: 'stableford',
    label: 'Stableford',
    description: 'Points per hole based on net score relative to par (highest wins).',
    defaultAllowancePct: 95,
    isTeamFormat: false,
    defaultTeamSize: 1,
  },
  {
    id: 'quota',
    label: 'Quota (Point Target)',
    description: 'Earn Stableford points against personal quota (e.g. 36 - Handicap).',
    defaultAllowancePct: 100,
    isTeamFormat: false,
    defaultTeamSize: 1,
  },
  {
    id: 'match_play_individual',
    label: 'Match Play (Individual)',
    description: 'Head-to-head hole-by-hole match play.',
    defaultAllowancePct: 100,
    isTeamFormat: false,
    defaultTeamSize: 1,
  },
  {
    id: 'match_play_fourball',
    label: 'Match Play (Four-Ball)',
    description: '2v2 head-to-head best ball match play (round robin or bracket).',
    defaultAllowancePct: 90,
    isTeamFormat: true,
    defaultTeamSize: 2,
  },
];

export interface Course {
  id: number;
  name: string;
  city: string;
  state: string;
  holesCount: 9 | 18;
  notes: string;
  tees: Tee[];
}

export interface Tee {
  id: number;
  courseId: number;
  name: string;
  color: string;
  gender: 'M' | 'F' | 'Any';
  courseRating: number;
  slopeRating: number;
  parTotal: number;
  pars: number[]; // length 18 (or 9 padded)
  strokeIndex: number[]; // length 18 (values 1..18)
  yardages: number[]; // length 18
}

export interface Player {
  id: number;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  ghinNumber: string;
  gender: 'M' | 'F';
  divisionTag: string;
  handicapIndex: number | null;
  customHandicap: number | null;
  useCustomHandicap: boolean;
  homeCourseId: number | null;
  homeTeeId: number | null;
  notes: string;
}

export interface StablefordPoints {
  albatross: number;
  eagle: number;
  birdie: number;
  par: number;
  bogey: number;
  doublePlus: number;
}

export const DEFAULT_STABLEFORD_POINTS: StablefordPoints = {
  albatross: 5,
  eagle: 4,
  birdie: 3,
  par: 2,
  bogey: 1,
  doublePlus: 0,
};

export interface FlightPayoutConfig {
  payFieldPct: number; // e.g., 25 means top 25% of players in flight get paid
  customFlightSharePct?: number; // used when flightAllocationMode === 'custom'
  placeWeights?: number[]; // optional manual weights summing to 100 for paid spots
}

export interface PayoutConfig {
  totalPurse: number;
  grossPct: number; // 0..100, netPct = 100 - grossPct
  netPct: number;
  flightAllocationMode: 'proportional' | 'equal' | 'custom';
  tieMode: 'split' | 'match_of_cards';
  roundTo: 'half_dollar' | 'dollars' | 'cents';
  flightSettings: Record<number, FlightPayoutConfig>;
}

export const DEFAULT_PAYOUT_CONFIG: PayoutConfig = {
  totalPurse: 1000,
  grossPct: 30,
  netPct: 70,
  flightAllocationMode: 'proportional',
  tieMode: 'split',
  roundTo: 'half_dollar',
  flightSettings: {},
};

export interface GolfEvent {
  id: number;
  name: string;
  subtitle: string;
  startDate: string;
  endDate: string;
  status: 'setup' | 'active' | 'completed';
  primaryFormat: TournamentFormat;
  handicapMode: 'whs' | 'manual';
  handicapAllowancePct: number;
  teamSize: number;
  bestBallCount: number;
  skinsGrossEnabled: boolean;
  skinsNetEnabled: boolean;
  skinsCarryover: boolean;
  skinsScope: 'flight' | 'division' | 'field';
  skinsGrossPot: number;
  skinsNetPot: number;
  skinsNetMaxHandicap: number | null;
  payoutEnabled: boolean;
  payoutConfig: PayoutConfig;
  stablefordPoints: StablefordPoints;
  quotaBase: number;
  tieBreakerMode: 'match_of_cards' | 'tie';
}

export interface EventVenue {
  id: number;
  eventId: number;
  courseId: number;
  label: string;
  sortOrder: number;
  course?: Course;
}

export interface Round {
  id: number;
  eventId: number;
  roundNumber: number;
  name: string;
  roundDate: string;
  startType: 'tee_times' | 'shotgun' | 'split_tees';
  firstTeeTime: string;
  intervalMinutes: number;
  defaultVenueId: number | null;
}

export interface Flight {
  id: number;
  eventId: number;
  name: string;
  division: string;
  minIndex: number | null;
  maxIndex: number | null;
  sortOrder: number;
  payFieldPct: number;
  customPursePct: number | null;
}

export interface Team {
  id: number;
  eventId: number;
  flightId: number | null;
  name: string;
  teamHandicapOverride: number | null;
}

export interface EventEntry {
  id: number;
  eventId: number;
  playerId: number;
  flightId: number | null;
  teamId: number | null;
  handicapIndexSnapshot: number | null;
  manualCourseHandicap: number | null;
  defaultTeeId: number | null;
  paidEntry: boolean;
  inGrossSkins: boolean;
  inNetSkins: boolean;
  player?: Player;
}

export interface PairingMember {
  id: number;
  groupId: number;
  eventEntryId: number;
  teeId: number | null;
  cartNumber: string;
  isWalking: boolean;
  seatPosition: number;
}

export interface PairingGroup {
  id: number;
  roundId: number;
  eventVenueId: number | null;
  teeTime: string;
  startingHole: number;
  startingWave: string;
  groupNumber: number;
  notes: string;
  members: PairingMember[];
}

export interface ScoreRecord {
  id: number;
  roundId: number;
  eventEntryId: number;
  eventVenueId: number | null;
  teeId: number | null;
  holes: (number | null)[]; // length 18
  grossTotal: number | null;
  courseHandicap: number;
  playingHandicap: number;
  netTotal: number | null;
  status: 'ok' | 'WD' | 'DQ' | 'NS';
}

export interface MatchPlayMatch {
  id: number;
  roundId: number;
  flightId: number | null;
  sideAEntryIds: number[];
  sideBEntryIds: number[];
  winner: 'A' | 'B' | 'halved' | null;
  resultText: string;
}

export interface EventBundle {
  event: GolfEvent;
  venues: EventVenue[];
  rounds: Round[];
  flights: Flight[];
  teams: Team[];
  entries: EventEntry[];
  groups: PairingGroup[];
  scores: ScoreRecord[];
  matches: MatchPlayMatch[];
}
