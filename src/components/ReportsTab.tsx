import React, { useMemo, useRef, useState } from 'react';
import { toPng, toJpeg } from 'html-to-image';
import { EventBundle, FORMAT_DEFINITIONS, PairingGroup, PairingMember } from '@shared/types';
import {
  allocateStrokeDots,
  buildCartSigns,
  buildIndividualLeaderboard,
  calculateEventPayouts,
  calculatePlayingHandicap,
  calculateSkins,
  resolveEntryCourseHandicap,
} from '@shared/golfEngine';
import { Printer, FileDown, Image as ImageIcon } from 'lucide-react';

interface ReportsTabProps {
  bundle: EventBundle;
}

type ReportType =
  | 'scorecards'
  | 'cart_signs'
  | 'tee_sheet'
  | 'player_list'
  | 'signup_sheet'
  | 'alpha_sheet'
  | 'results';

type PlayerListSort = 'name' | 'index' | 'course_hcp' | 'flight';

interface ScorecardOptions {
  mode: 'group' | 'individual';
  showYardages: boolean;
  showPar: boolean;
  showStrokeIndex: boolean;
  showTeeName: boolean;
  showHandicapIndex: boolean;
  showCoursePlayingHcp: boolean;
  showFlight: boolean;
  showSignatures: boolean;
}

function chunkArray<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) {
    out.push(arr.slice(i, i + size));
  }
  return out;
}

export const ReportsTab: React.FC<ReportsTabProps> = ({ bundle }) => {
  const [reportType, setReportType] = useState<ReportType>('scorecards');
  const [selectedRoundId, setSelectedRoundId] = useState<number>(bundle.rounds[0]?.id ?? 0);
  const [exporting, setExporting] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  // Scorecard customization state
  const [scOpts, setScOpts] = useState<ScorecardOptions>({
    mode: 'group',
    showYardages: false,
    showPar: true,
    showStrokeIndex: true,
    showTeeName: true,
    showHandicapIndex: false,
    showCoursePlayingHcp: true,
    showFlight: false,
    showSignatures: true,
  });

  // Player list sorting state
  const [playerSort, setPlayerSort] = useState<PlayerListSort>('name');

  // Sign-up sheet mode (Players vs Teams)
  const fmtDef = FORMAT_DEFINITIONS.find((f) => f.id === bundle.event.primaryFormat);
  const [signupMode, setSignupMode] = useState<'players' | 'teams'>(
    fmtDef?.isTeamFormat && bundle.teams.length > 0 ? 'teams' : 'players'
  );

  const selectedRound = bundle.rounds.find((r) => r.id === selectedRoundId) ?? bundle.rounds[0];
  const venueMap = new Map(bundle.venues.map((v) => [v.id, v]));
  const flightMap = new Map(bundle.flights.map((f) => [f.id, f]));
  const entryMap = new Map(bundle.entries.map((e) => [e.id, e]));

  const roundGroups = useMemo(() => {
    const filtered = bundle.groups.filter((g) => g.roundId === selectedRound?.id);
    return [...filtered].sort((a, b) => {
      if (selectedRound?.startType === 'shotgun') {
        if (a.startingHole !== b.startingHole) return a.startingHole - b.startingHole;
        return a.startingWave.localeCompare(b.startingWave) || a.groupNumber - b.groupNumber;
      }
      return a.teeTime.localeCompare(b.teeTime) || a.startingHole - b.startingHole || a.groupNumber - b.groupNumber;
    });
  }, [bundle.groups, selectedRound?.id, selectedRound?.startType]);

  // Enriched player rows for Alpha Sheet, Player List, and Sign-up Sheet
  const enrichedEntries = useMemo(() => {
    const groupByEntry = new Map<
      number,
      {
        venueLabel: string;
        teeTime: string;
        hole: number;
        wave: string;
        teeId: number | null;
        isWalking: boolean;
      }
    >();
    for (const g of roundGroups) {
      const v = g.eventVenueId ? venueMap.get(g.eventVenueId) : bundle.venues[0];
      for (const m of g.members) {
        groupByEntry.set(m.eventEntryId, {
          venueLabel: v?.label ?? v?.course?.name ?? 'TBD',
          teeTime: g.teeTime,
          hole: g.startingHole,
          wave: g.startingWave,
          teeId: m.teeId,
          isWalking: Boolean(m.isWalking),
        });
      }
    }

    return bundle.entries.map((en) => {
      const grp = groupByEntry.get(en.id);
      const defaultVenue = selectedRound?.defaultVenueId
        ? venueMap.get(selectedRound.defaultVenueId)
        : bundle.venues[0];
      const venue = grp
        ? bundle.venues.find((v) => v.label === grp.venueLabel) ?? defaultVenue
        : defaultVenue;
      const course = venue?.course;
      const tee =
        course?.tees.find((t) => t.id === (grp?.teeId ?? en.defaultTeeId)) ?? course?.tees[0];
      const ch = resolveEntryCourseHandicap(en, bundle.event, tee, course?.holesCount ?? 18);
      const ph = calculatePlayingHandicap(ch, bundle.event.handicapAllowancePct);
      const flight = en.flightId ? flightMap.get(en.flightId) : undefined;
      return {
        entry: en,
        name: en.player ? `${en.player.lastName}, ${en.player.firstName}` : `#${en.playerId}`,
        ghinNumber: en.player?.ghinNumber ?? '',
        flightName: flight?.name ?? '',
        flightOrder: flight?.sortOrder ?? 999,
        venueLabel: grp?.venueLabel ?? venue?.label ?? '—',
        teeTime: grp?.teeTime ?? '—',
        hole: grp ? `${grp.hole}${grp.wave}` : '—',
        teeName: tee?.name ?? '—',
        index: en.handicapIndexSnapshot,
        ch,
        ph,
        mode: grp ? (grp.isWalking ? 'Walk' : 'Ride') : '—',
      };
    });
  }, [bundle, roundGroups, selectedRound]);

  const alphaRows = useMemo(
    () => [...enrichedEntries].sort((a, b) => a.name.localeCompare(b.name)),
    [enrichedEntries]
  );

  const sortedPlayerList = useMemo(() => {
    const arr = [...enrichedEntries];
    if (playerSort === 'name') {
      arr.sort((a, b) => a.name.localeCompare(b.name));
    } else if (playerSort === 'index') {
      arr.sort((a, b) => (a.index ?? 999) - (b.index ?? 999) || a.name.localeCompare(b.name));
    } else if (playerSort === 'course_hcp') {
      arr.sort((a, b) => a.ch - b.ch || a.name.localeCompare(b.name));
    } else if (playerSort === 'flight') {
      arr.sort(
        (a, b) =>
          a.flightOrder - b.flightOrder ||
          (a.index ?? 999) - (b.index ?? 999) ||
          a.name.localeCompare(b.name)
      );
    }
    return arr;
  }, [enrichedEntries, playerSort]);

  const leaderboard = useMemo(() => buildIndividualLeaderboard(bundle), [bundle]);
  const grossSkins = useMemo(
    () => (bundle.event.skinsGrossEnabled ? calculateSkins(bundle, 'gross') : []),
    [bundle]
  );
  const netSkins = useMemo(
    () => (bundle.event.skinsNetEnabled ? calculateSkins(bundle, 'net') : []),
    [bundle]
  );
  const payouts = useMemo(
    () => (bundle.event.payoutEnabled ? calculateEventPayouts(bundle, leaderboard) : null),
    [bundle, leaderboard]
  );

  const handlePrint = async () => {
    if (window.newTppDesktop?.isElectron) {
      await window.newTppDesktop.printPage();
    } else {
      window.print();
    }
  };

  const handleExportPdf = async () => {
    const filename = `${bundle.event.name.replace(/\s+/g, '-').toLowerCase()}-${reportType}.pdf`;
    if (window.newTppDesktop?.isElectron) {
      setExporting('Exporting PDF...');
      try {
        await window.newTppDesktop.exportPdf(filename);
      } finally {
        setExporting(null);
      }
    } else {
      window.print();
    }
  };

  const handleExportImages = async (format: 'png' | 'jpeg') => {
    if (!containerRef.current) return;
    const pages = Array.from(containerRef.current.querySelectorAll('.report-page')) as HTMLElement[];
    if (pages.length === 0) return;

    setExporting(`Exporting ${pages.length} ${format.toUpperCase()} file(s)...`);
    try {
      for (let i = 0; i < pages.length; i++) {
        const el = pages[i];
        const dataUrl =
          format === 'png'
            ? await toPng(el, { pixelRatio: 2, backgroundColor: '#ffffff' })
            : await toJpeg(el, { pixelRatio: 2, quality: 0.95, backgroundColor: '#ffffff' });
        const link = document.createElement('a');
        const safeName = bundle.event.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
        link.download = `${safeName}-${reportType}-page-${i + 1}.${format}`;
        link.href = dataUrl;
        link.click();
        await new Promise((r) => setTimeout(r, 150));
      }
    } finally {
      setExporting(null);
    }
  };

  // Build scorecard items: either 1 card per group OR 1 card per individual player (2 cards per Letter page)
  const scorecardItems = useMemo(() => {
    const cards: { key: string; group: PairingGroup; members: PairingMember[] }[] = [];
    if (scOpts.mode === 'group') {
      for (const g of roundGroups) {
        cards.push({ key: `grp-${g.id}`, group: g, members: g.members });
      }
    } else {
      for (const g of roundGroups) {
        for (const m of g.members) {
          cards.push({ key: `ind-${g.id}-${m.id}`, group: g, members: [m] });
        }
      }
    }
    return chunkArray(cards, 2); // 2 cards per US Letter page
  }, [roundGroups, scOpts.mode]);

  const cartSignPages = useMemo(
    () => chunkArray(buildCartSigns(roundGroups), 2),
    [roundGroups]
  );

  return (
    <div className="space-y-4">
      {/* Report Type & Export Toolbar */}
      <div className="no-print space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'scorecards', label: 'Scorecards' },
                { id: 'cart_signs', label: 'Cart Signs' },
                { id: 'tee_sheet', label: 'Pairing / Tee Sheet' },
                { id: 'player_list', label: 'Event Player List' },
                { id: 'signup_sheet', label: 'Side-Game Sign-Up' },
                { id: 'alpha_sheet', label: 'Alpha Sheet' },
                { id: 'results', label: 'Leaderboard & Payouts' },
              ] as { id: ReportType; label: string }[]
            ).map((rt) => (
              <button
                key={rt.id}
                onClick={() => setReportType(rt.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  reportType === rt.id
                    ? 'bg-emerald-700 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {rt.label}
              </button>
            ))}

            {reportType !== 'results' && (
              <select
                value={selectedRound?.id ?? ''}
                onChange={(e) => setSelectedRoundId(Number(e.target.value))}
                className="ml-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-semibold"
              >
                {bundle.rounds.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {exporting && <span className="text-xs font-medium text-emerald-700">{exporting}</span>}
            <button
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Printer className="h-3.5 w-3.5" /> Print
            </button>
            <button
              onClick={handleExportPdf}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
            >
              <FileDown className="h-3.5 w-3.5" /> Export PDF
            </button>
            <button
              onClick={() => handleExportImages('png')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
            >
              <ImageIcon className="h-3.5 w-3.5" /> PNG
            </button>
            <button
              onClick={() => handleExportImages('jpeg')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-700 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
            >
              <ImageIcon className="h-3.5 w-3.5" /> JPEG
            </button>
          </div>
        </div>

        {/* Contextual Customization Options Bar */}
        {reportType === 'scorecards' && (
          <div className="flex flex-wrap items-center gap-4 border-t border-slate-100 pt-3 text-xs">
            <div className="flex items-center gap-2">
              <span className="font-bold text-slate-700">Players per Card:</span>
              <div className="inline-flex overflow-hidden rounded-lg border border-slate-300">
                <button
                  type="button"
                  onClick={() => setScOpts({ ...scOpts, mode: 'group' })}
                  className={`px-2.5 py-1 font-semibold ${
                    scOpts.mode === 'group' ? 'bg-slate-900 text-white' : 'bg-white text-slate-700'
                  }`}
                >
                  Full Group
                </button>
                <button
                  type="button"
                  onClick={() => setScOpts({ ...scOpts, mode: 'individual' })}
                  className={`border-l border-slate-300 px-2.5 py-1 font-semibold ${
                    scOpts.mode === 'individual'
                      ? 'bg-slate-900 text-white'
                      : 'bg-white text-slate-700'
                  }`}
                >
                  Individual (1 / Card)
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <span className="font-bold text-slate-700">Display:</span>
              {(
                [
                  ['showYardages', 'Yardages'],
                  ['showPar', 'Par'],
                  ['showStrokeIndex', 'Stroke Index'],
                  ['showTeeName', 'Tee Name'],
                  ['showHandicapIndex', 'Hcp Index'],
                  ['showCoursePlayingHcp', 'CH / PH'],
                  ['showFlight', 'Flight'],
                  ['showSignatures', 'Signatures'],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="inline-flex cursor-pointer items-center gap-1 text-slate-700">
                  <input
                    type="checkbox"
                    checked={scOpts[key]}
                    onChange={(e) => setScOpts({ ...scOpts, [key]: e.target.checked })}
                    className="h-3.5 w-3.5 rounded text-emerald-700"
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          </div>
        )}

        {reportType === 'player_list' && (
          <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 pt-3 text-xs">
            <span className="font-bold text-slate-700">Sort Event Player List By:</span>
            <select
              value={playerSort}
              onChange={(e) => setPlayerSort(e.target.value as PlayerListSort)}
              className="rounded-lg border border-slate-300 px-2.5 py-1 font-semibold"
            >
              <option value="name">Name (A–Z)</option>
              <option value="index">Handicap Index (Low → High)</option>
              <option value="course_hcp">Course Handicap (Low → High)</option>
              <option value="flight">Flight → Handicap</option>
            </select>
          </div>
        )}

        {reportType === 'signup_sheet' && (
          <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 pt-3 text-xs">
            <span className="font-bold text-slate-700">List Format:</span>
            <div className="inline-flex overflow-hidden rounded-lg border border-slate-300">
              <button
                type="button"
                onClick={() => setSignupMode('players')}
                className={`px-3 py-1 font-semibold ${
                  signupMode === 'players' ? 'bg-slate-900 text-white' : 'bg-white text-slate-700'
                }`}
              >
                Individual Players ({alphaRows.length})
              </button>
              <button
                type="button"
                onClick={() => setSignupMode('teams')}
                className={`border-l border-slate-300 px-3 py-1 font-semibold ${
                  signupMode === 'teams' ? 'bg-slate-900 text-white' : 'bg-white text-slate-700'
                }`}
              >
                Teams ({bundle.teams.length})
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Printable / Exportable Pages Container */}
      <div ref={containerRef} className="print-only-container space-y-6">
        {/* 1. CUSTOMIZABLE SCORECARDS (Group OR Individual, 2 per Letter page) */}
        {reportType === 'scorecards' &&
          (scorecardItems.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
              No pairing groups created for this round yet. Generate pairings in the Pairings tab first.
            </div>
          ) : (
            scorecardItems.map((pair, pageIdx) => (
              <div
                key={pageIdx}
                className="report-page mx-auto w-full max-w-[8.2in] space-y-6 rounded-xl border border-slate-200 bg-white p-6 shadow-sm"
              >
                {pair.map((card) => {
                  const g = card.group;
                  const venue = g.eventVenueId ? venueMap.get(g.eventVenueId) : bundle.venues[0];
                  const course = venue?.course;
                  const holesCount: 9 | 18 = course?.holesCount ?? 18;
                  const refTee =
                    course?.tees.find((t) => t.id === card.members[0]?.teeId) ?? course?.tees[0];
                  const pars = refTee?.pars ?? new Array(18).fill(4);
                  const si = refTee?.strokeIndex ?? Array.from({ length: 18 }, (_, i) => i + 1);
                  const yards = refTee?.yardages ?? new Array(18).fill(380);
                  const parOut = pars.slice(0, Math.min(9, holesCount)).reduce((a, b) => a + b, 0);
                  const parIn = holesCount === 18 ? pars.slice(9, 18).reduce((a, b) => a + b, 0) : 0;
                  const yardsOut = yards.slice(0, Math.min(9, holesCount)).reduce((a, b) => a + b, 0);
                  const yardsIn = holesCount === 18 ? yards.slice(9, 18).reduce((a, b) => a + b, 0) : 0;

                  return (
                    <div
                      key={card.key}
                      className={`flex flex-col justify-between rounded-lg border-2 border-slate-800 p-4 text-slate-900 ${
                        scOpts.mode === 'individual' ? 'min-h-[4.3in]' : ''
                      }`}
                    >
                      <div>
                        <div className="mb-2.5 flex items-center justify-between border-b border-slate-300 pb-1.5">
                          <div>
                            <div className="text-sm font-extrabold uppercase tracking-wide">
                              {bundle.event.name}
                            </div>
                            <div className="text-[11px] text-slate-600">
                              {selectedRound?.name} • {venue?.label || course?.name} • Group{' '}
                              {g.groupNumber}
                            </div>
                          </div>
                          <div className="text-right text-xs font-bold">
                            <div>{g.teeTime}</div>
                            <div className="text-[11px] font-semibold text-slate-600">
                              Hole {g.startingHole}
                              {g.startingWave}
                            </div>
                          </div>
                        </div>

                        <table className="w-full border-collapse text-center text-[10px]">
                          <thead>
                            <tr className="bg-slate-800 text-white">
                              <th className="border border-slate-700 px-1.5 py-1 text-left">HOLE</th>
                              {Array.from({ length: Math.min(9, holesCount) }, (_, i) => (
                                <th key={i} className="w-6 border border-slate-700 py-1">
                                  {i + 1}
                                </th>
                              ))}
                              <th className="w-8 border border-slate-700 bg-slate-700 py-1">OUT</th>
                              {holesCount === 18 && (
                                <>
                                  {Array.from({ length: 9 }, (_, i) => (
                                    <th key={i + 9} className="w-6 border border-slate-700 py-1">
                                      {i + 10}
                                    </th>
                                  ))}
                                  <th className="w-8 border border-slate-700 bg-slate-700 py-1">
                                    IN
                                  </th>
                                </>
                              )}
                              <th className="w-9 border border-slate-700 py-1">TOT</th>
                              <th className="w-9 border border-slate-700 py-1">NET</th>
                            </tr>

                            {scOpts.showYardages && (
                              <tr className="bg-slate-50 text-[9px] text-slate-600">
                                <td className="border border-slate-300 px-1.5 py-0.5 text-left font-medium">
                                  YARDS
                                </td>
                                {Array.from({ length: Math.min(9, holesCount) }, (_, i) => (
                                  <td key={i} className="border border-slate-300 py-0.5">
                                    {yards[i]}
                                  </td>
                                ))}
                                <td className="border border-slate-300 bg-slate-100 py-0.5 font-semibold">
                                  {yardsOut}
                                </td>
                                {holesCount === 18 && (
                                  <>
                                    {Array.from({ length: 9 }, (_, i) => (
                                      <td key={i + 9} className="border border-slate-300 py-0.5">
                                        {yards[i + 9]}
                                      </td>
                                    ))}
                                    <td className="border border-slate-300 bg-slate-100 py-0.5 font-semibold">
                                      {yardsIn}
                                    </td>
                                  </>
                                )}
                                <td className="border border-slate-300 py-0.5 font-semibold">
                                  {yardsOut + yardsIn}
                                </td>
                                <td className="border border-slate-300 py-0.5">—</td>
                              </tr>
                            )}

                            {scOpts.showPar && (
                              <tr className="bg-slate-100 font-semibold text-slate-700">
                                <td className="border border-slate-300 px-1.5 py-0.5 text-left">
                                  PAR
                                </td>
                                {Array.from({ length: Math.min(9, holesCount) }, (_, i) => (
                                  <td key={i} className="border border-slate-300 py-0.5">
                                    {pars[i]}
                                  </td>
                                ))}
                                <td className="border border-slate-300 bg-slate-200 py-0.5">
                                  {parOut}
                                </td>
                                {holesCount === 18 && (
                                  <>
                                    {Array.from({ length: 9 }, (_, i) => (
                                      <td key={i + 9} className="border border-slate-300 py-0.5">
                                        {pars[i + 9]}
                                      </td>
                                    ))}
                                    <td className="border border-slate-300 bg-slate-200 py-0.5">
                                      {parIn}
                                    </td>
                                  </>
                                )}
                                <td className="border border-slate-300 py-0.5">
                                  {parOut + parIn}
                                </td>
                                <td className="border border-slate-300 py-0.5">—</td>
                              </tr>
                            )}

                            {scOpts.showStrokeIndex && (
                              <tr className="bg-white text-[9px] text-slate-500">
                                <td className="border border-slate-300 px-1.5 py-0.5 text-left">
                                  HANDICAP
                                </td>
                                {Array.from({ length: Math.min(9, holesCount) }, (_, i) => (
                                  <td key={i} className="border border-slate-300 py-0.5">
                                    {si[i]}
                                  </td>
                                ))}
                                <td className="border border-slate-300 bg-slate-50 py-0.5"></td>
                                {holesCount === 18 && (
                                  <>
                                    {Array.from({ length: 9 }, (_, i) => (
                                      <td key={i + 9} className="border border-slate-300 py-0.5">
                                        {si[i + 9]}
                                      </td>
                                    ))}
                                    <td className="border border-slate-300 bg-slate-50 py-0.5"></td>
                                  </>
                                )}
                                <td className="border border-slate-300 py-0.5"></td>
                                <td className="border border-slate-300 py-0.5"></td>
                              </tr>
                            )}
                          </thead>
                          <tbody>
                            {card.members.map((m) => {
                              const entry = entryMap.get(m.eventEntryId);
                              if (!entry) return null;
                              const pTee = course?.tees.find((t) => t.id === m.teeId) ?? refTee;
                              const ch = resolveEntryCourseHandicap(
                                entry,
                                bundle.event,
                                pTee,
                                holesCount
                              );
                              const ph = calculatePlayingHandicap(
                                ch,
                                bundle.event.handicapAllowancePct
                              );
                              const dots = allocateStrokeDots(
                                ph,
                                pTee?.strokeIndex ?? si,
                                holesCount
                              );
                              const fl = entry.flightId ? flightMap.get(entry.flightId)?.name : '';
                              const subtitleParts: string[] = [];
                              if (scOpts.showFlight && fl) subtitleParts.push(fl);
                              if (scOpts.showTeeName && pTee?.name) subtitleParts.push(pTee.name);
                              if (scOpts.showHandicapIndex && entry.handicapIndexSnapshot !== null) {
                                subtitleParts.push(`Idx ${entry.handicapIndexSnapshot.toFixed(1)}`);
                              }
                              if (scOpts.showCoursePlayingHcp) {
                                subtitleParts.push(`CH ${ch} / PH ${ph}`);
                              }

                              return (
                                <tr
                                  key={m.id}
                                  className={scOpts.mode === 'individual' ? 'h-14' : 'h-9'}
                                >
                                  <td className="border border-slate-300 px-1.5 py-1 text-left">
                                    <div className="font-bold text-slate-900">
                                      {entry.player?.lastName}, {entry.player?.firstName}
                                    </div>
                                    {subtitleParts.length > 0 && (
                                      <div className="text-[9px] text-slate-500">
                                        {subtitleParts.join(' • ')}
                                      </div>
                                    )}
                                  </td>
                                  {Array.from({ length: Math.min(9, holesCount) }, (_, i) => (
                                    <td
                                      key={i}
                                      className="relative border border-slate-300 align-top"
                                    >
                                      <div className="pr-0.5 pt-0.5 text-right text-[9px] font-bold leading-none text-emerald-700">
                                        {dots[i] > 0
                                          ? '●'.repeat(dots[i])
                                          : dots[i] < 0
                                          ? `+${Math.abs(dots[i])}`
                                          : ''}
                                      </div>
                                    </td>
                                  ))}
                                  <td className="border border-slate-300 bg-slate-50"></td>
                                  {holesCount === 18 && (
                                    <>
                                      {Array.from({ length: 9 }, (_, i) => (
                                        <td
                                          key={i + 9}
                                          className="relative border border-slate-300 align-top"
                                        >
                                          <div className="pr-0.5 pt-0.5 text-right text-[9px] font-bold leading-none text-emerald-700">
                                            {dots[i + 9] > 0
                                              ? '●'.repeat(dots[i + 9])
                                              : dots[i + 9] < 0
                                              ? `+${Math.abs(dots[i + 9])}`
                                              : ''}
                                          </div>
                                        </td>
                                      ))}
                                      <td className="border border-slate-300 bg-slate-50"></td>
                                    </>
                                  )}
                                  <td className="border border-slate-300 bg-slate-100"></td>
                                  <td className="border border-slate-300 bg-emerald-50 font-bold"></td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>

                      {scOpts.showSignatures && (
                        <div className="mt-3 flex justify-between text-[9px] text-slate-500">
                          <span>Marker Signature: ___________________________</span>
                          <span>Scorer Signature: ___________________________</span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ))
          ))}

        {/* 2. CART SIGNS (Only riders, max 2 per cart) */}
        {reportType === 'cart_signs' &&
          (cartSignPages.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
              No riding players found for this round (walkers do not receive cart signs).
            </div>
          ) : (
            cartSignPages.map((pair, pageIdx) => (
              <div
                key={pageIdx}
                className="report-page mx-auto w-full max-w-[8.2in] space-y-8 rounded-xl border border-slate-200 bg-white p-8 shadow-sm"
              >
                {pair.map((cart) => {
                  const g = cart.group;
                  const venue = g.eventVenueId ? venueMap.get(g.eventVenueId) : bundle.venues[0];
                  return (
                    <div
                      key={`${g.id}-cart-${cart.cartIndexInGroup}`}
                      className="flex min-h-[4.3in] flex-col justify-between rounded-2xl border-4 border-slate-900 p-8 text-center"
                    >
                      <div>
                        <div className="text-xs font-bold uppercase tracking-widest text-emerald-700">
                          {bundle.event.name}
                        </div>
                        {bundle.event.subtitle && (
                          <div className="text-xs text-slate-500">{bundle.event.subtitle}</div>
                        )}
                        <div className="mt-2 text-sm font-semibold text-slate-700">
                          {selectedRound?.name} • {venue?.label || venue?.course?.name}
                        </div>
                      </div>

                      <div className="my-6 space-y-4">
                        {cart.riders.map((m) => {
                          const en = entryMap.get(m.eventEntryId);
                          return (
                            <div key={m.id} className="text-4xl font-extrabold text-slate-900">
                              {en?.player ? `${en.player.firstName} ${en.player.lastName}` : ''}
                            </div>
                          );
                        })}
                      </div>

                      <div className="flex items-center justify-between border-t-2 border-slate-200 pt-3 text-base font-bold text-slate-800">
                        <span>
                          Starting Hole: {g.startingHole}
                          {g.startingWave}
                        </span>
                        <span>Tee Time: {g.teeTime}</span>
                        <span>
                          Group #{g.groupNumber}
                          {cart.cartsInGroup > 1
                            ? ` (Cart ${cart.cartIndexInGroup}/${cart.cartsInGroup})`
                            : ''}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            ))
          ))}

        {/* 3. PRINTABLE PAIRING / TEE SHEET (Grouped by Starting Hole or Tee Time) */}
        {reportType === 'tee_sheet' && (
          <div className="report-page mx-auto w-full max-w-[8.2in] rounded-xl border border-slate-200 bg-white p-8 shadow-sm">
            <div className="mb-5 border-b-2 border-slate-900 pb-3">
              <h2 className="text-xl font-extrabold uppercase text-slate-900">
                {bundle.event.name} —{' '}
                {selectedRound?.startType === 'shotgun' ? 'Shotgun Pairings' : 'Tee Sheet'}
              </h2>
              <p className="text-xs text-slate-600">
                {selectedRound?.name} • {selectedRound?.roundDate || bundle.event.startDate} •{' '}
                {selectedRound?.startType === 'shotgun'
                  ? `Shotgun Start (${selectedRound.firstTeeTime})`
                  : selectedRound?.startType === 'split_tees'
                  ? 'Split Tees (Holes 1 & 10)'
                  : 'Tee Times'}
              </p>
            </div>

            {roundGroups.length === 0 ? (
              <div className="py-10 text-center text-sm text-slate-400">
                No pairings created for this round yet.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {roundGroups.map((g) => {
                  const venue = g.eventVenueId ? venueMap.get(g.eventVenueId) : bundle.venues[0];
                  const course = venue?.course;
                  const isShotgun = selectedRound?.startType === 'shotgun';
                  const headerLabel = isShotgun
                    ? `Hole ${g.startingHole}${g.startingWave}`
                    : `${g.teeTime}${selectedRound?.startType === 'split_tees' ? ` (Hole ${g.startingHole})` : ''}`;

                  return (
                    <div
                      key={g.id}
                      className="break-inside-avoid overflow-hidden rounded-lg border border-slate-300"
                    >
                      <div className="flex items-center justify-between bg-slate-900 px-3 py-1.5 text-white">
                        <span className="text-sm font-extrabold uppercase tracking-wide">
                          {headerLabel}
                        </span>
                        <span className="text-[11px] font-medium text-emerald-300">
                          {venue?.label || course?.name || `Group ${g.groupNumber}`}
                        </span>
                      </div>
                      <ul className="divide-y divide-slate-100 bg-white px-3 py-1.5 text-xs">
                        {g.members.map((m) => {
                          const en = entryMap.get(m.eventEntryId);
                          if (!en) return null;
                          const tee = course?.tees.find((t) => t.id === m.teeId) ?? course?.tees[0];
                          const ch = resolveEntryCourseHandicap(
                            en,
                            bundle.event,
                            tee,
                            course?.holesCount ?? 18
                          );
                          const fl = en.flightId ? flightMap.get(en.flightId)?.name : '';
                          return (
                            <li
                              key={m.id}
                              className="flex items-center justify-between gap-2 py-1.5"
                            >
                              <span className="font-bold text-slate-900">
                                {en.player?.lastName}, {en.player?.firstName}
                              </span>
                              <span className="text-[11px] text-slate-600">
                                {[fl, tee?.name, `CH ${ch}`, m.isWalking ? 'Walk' : 'Ride']
                                  .filter(Boolean)
                                  .join(' • ')}
                              </span>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* 4. EVENT PLAYER LIST (Sortable by Name, Index, Course Hcp, or Flight) */}
        {reportType === 'player_list' && (
          <div className="report-page mx-auto w-full max-w-[8.2in] rounded-xl border border-slate-200 bg-white p-8 shadow-sm">
            <div className="mb-5 border-b-2 border-slate-900 pb-3">
              <h2 className="text-xl font-extrabold uppercase text-slate-900">
                {bundle.event.name} — Event Player List
              </h2>
              <p className="text-xs text-slate-600">
                {selectedRound?.name} • {sortedPlayerList.length} Players • Sorted by{' '}
                {playerSort === 'name'
                  ? 'Name (A–Z)'
                  : playerSort === 'index'
                  ? 'Handicap Index'
                  : playerSort === 'course_hcp'
                  ? 'Course Handicap'
                  : 'Flight & Handicap'}
              </p>
            </div>

            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="bg-slate-900 text-white">
                  <th className="w-8 border border-slate-700 px-2 py-2 text-center">#</th>
                  <th className="border border-slate-700 px-2.5 py-2">Player</th>
                  <th className="border border-slate-700 px-2.5 py-2">Flight</th>
                  <th className="border border-slate-700 px-2.5 py-2">GHIN #</th>
                  <th className="border border-slate-700 px-2.5 py-2">Venue / Tee</th>
                  <th className="border border-slate-700 px-2.5 py-2 text-right">Hcp Idx</th>
                  <th className="border border-slate-700 px-2.5 py-2 text-right">CH / PH</th>
                </tr>
              </thead>
              <tbody>
                {sortedPlayerList.map((row, idx) => (
                  <tr key={row.entry.id} className="odd:bg-white even:bg-slate-50">
                    <td className="border border-slate-300 px-2 py-1.5 text-center font-mono text-slate-500">
                      {idx + 1}
                    </td>
                    <td className="border border-slate-300 px-2.5 py-1.5 font-semibold text-slate-900">
                      {row.name}
                    </td>
                    <td className="border border-slate-300 px-2.5 py-1.5">{row.flightName || '—'}</td>
                    <td className="border border-slate-300 px-2.5 py-1.5 font-mono text-[11px] text-slate-600">
                      {row.ghinNumber || '—'}
                    </td>
                    <td className="border border-slate-300 px-2.5 py-1.5 text-[11px]">
                      {row.venueLabel} • {row.teeName}
                    </td>
                    <td className="border border-slate-300 px-2.5 py-1.5 text-right font-mono">
                      {row.index !== null ? row.index.toFixed(1) : '—'}
                    </td>
                    <td className="border border-slate-300 px-2.5 py-1.5 text-right font-mono font-bold">
                      {row.ch} / {row.ph}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* 5. PRINTABLE SIDE-GAME SIGN-UP SHEET (Pen Checkboxes for Gross & Net Skins) */}
        {reportType === 'signup_sheet' && (
          <div className="report-page mx-auto w-full max-w-[8.2in] rounded-xl border border-slate-200 bg-white p-8 shadow-sm">
            <div className="mb-5 border-b-2 border-slate-900 pb-3">
              <h2 className="text-xl font-extrabold uppercase text-slate-900">
                {bundle.event.name} — Side-Game Sign-Up Sheet
              </h2>
              <p className="text-xs text-slate-600">
                {selectedRound?.name} • Check boxes at registration for Gross Skins and Net Skins
                {bundle.event.skinsNetMaxHandicap !== null
                  ? ` (Net Skins Max Handicap: ${bundle.event.skinsNetMaxHandicap})`
                  : ''}
              </p>
            </div>

            {signupMode === 'teams' && bundle.teams.length > 0 ? (
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="bg-slate-900 text-white">
                    <th className="border border-slate-700 px-3 py-2.5">Team</th>
                    <th className="border border-slate-700 px-3 py-2.5">Flight</th>
                    <th className="w-28 border border-slate-700 px-3 py-2.5 text-center">
                      Gross Skins
                    </th>
                    <th className="w-28 border border-slate-700 px-3 py-2.5 text-center">
                      Net Skins
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {bundle.teams.map((t) => {
                    const members = bundle.entries.filter((e) => e.teamId === t.id);
                    const fl = t.flightId ? flightMap.get(t.flightId)?.name ?? '' : '';
                    return (
                      <tr key={t.id} className="h-11 odd:bg-white even:bg-slate-50">
                        <td className="border border-slate-300 px-3 py-2">
                          <div className="font-bold text-slate-900">{t.name}</div>
                          <div className="text-[10px] text-slate-500">
                            {members
                              .map((m) => `${m.player?.firstName} ${m.player?.lastName}`)
                              .join(' • ')}
                          </div>
                        </td>
                        <td className="border border-slate-300 px-3 py-2">{fl || '—'}</td>
                        <td className="border border-slate-300 px-3 py-2 text-center">
                          <span className="inline-block h-5 w-5 rounded border-2 border-slate-700 bg-white" />
                        </td>
                        <td className="border border-slate-300 px-3 py-2 text-center">
                          <span className="inline-block h-5 w-5 rounded border-2 border-slate-700 bg-white" />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : (
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="bg-slate-900 text-white">
                    <th className="border border-slate-700 px-3 py-2.5">Player</th>
                    <th className="border border-slate-700 px-3 py-2.5">Flight</th>
                    <th className="w-24 border border-slate-700 px-3 py-2.5 text-right">
                      CH / PH
                    </th>
                    <th className="w-28 border border-slate-700 px-3 py-2.5 text-center">
                      Gross Skins
                    </th>
                    <th className="w-28 border border-slate-700 px-3 py-2.5 text-center">
                      Net Skins
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {alphaRows.map((row) => (
                    <tr key={row.entry.id} className="h-10 odd:bg-white even:bg-slate-50">
                      <td className="border border-slate-300 px-3 py-1.5 font-semibold text-slate-900">
                        {row.name}
                      </td>
                      <td className="border border-slate-300 px-3 py-1.5">{row.flightName || '—'}</td>
                      <td className="border border-slate-300 px-3 py-1.5 text-right font-mono font-semibold">
                        {row.ch} / {row.ph}
                      </td>
                      <td className="border border-slate-300 px-3 py-1.5 text-center">
                        <span className="inline-block h-5 w-5 rounded border-2 border-slate-700 bg-white" />
                      </td>
                      <td className="border border-slate-300 px-3 py-1.5 text-center">
                        <span className="inline-block h-5 w-5 rounded border-2 border-slate-700 bg-white" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {/* 6. ALPHA CHECK-IN SHEET */}
        {reportType === 'alpha_sheet' && (
          <div className="report-page mx-auto w-full max-w-[8.2in] rounded-xl border border-slate-200 bg-white p-8 shadow-sm">
            <div className="mb-5 border-b-2 border-slate-900 pb-3">
              <h2 className="text-xl font-extrabold uppercase text-slate-900">
                {bundle.event.name} — Alphabetical Player List
              </h2>
              <p className="text-xs text-slate-600">
                {selectedRound?.name} • {alphaRows.length} Players
              </p>
            </div>

            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="bg-slate-900 text-white">
                  <th className="border border-slate-700 px-2.5 py-2">Player</th>
                  <th className="border border-slate-700 px-2.5 py-2">Flight</th>
                  <th className="border border-slate-700 px-2.5 py-2">Venue</th>
                  <th className="border border-slate-700 px-2.5 py-2">Time</th>
                  <th className="border border-slate-700 px-2.5 py-2">Hole</th>
                  <th className="border border-slate-700 px-2.5 py-2">Tee</th>
                  <th className="border border-slate-700 px-2.5 py-2">Mode</th>
                  <th className="border border-slate-700 px-2.5 py-2 text-right">Idx</th>
                  <th className="border border-slate-700 px-2.5 py-2 text-right">CH / PH</th>
                </tr>
              </thead>
              <tbody>
                {alphaRows.map((row) => (
                  <tr key={row.entry.id} className="odd:bg-white even:bg-slate-50">
                    <td className="border border-slate-300 px-2.5 py-1.5 font-semibold text-slate-900">
                      {row.name}
                    </td>
                    <td className="border border-slate-300 px-2.5 py-1.5">{row.flightName || '—'}</td>
                    <td className="border border-slate-300 px-2.5 py-1.5">{row.venueLabel}</td>
                    <td className="border border-slate-300 px-2.5 py-1.5 font-mono">{row.teeTime}</td>
                    <td className="border border-slate-300 px-2.5 py-1.5 font-mono">{row.hole}</td>
                    <td className="border border-slate-300 px-2.5 py-1.5">{row.teeName}</td>
                    <td className="border border-slate-300 px-2.5 py-1.5">{row.mode}</td>
                    <td className="border border-slate-300 px-2.5 py-1.5 text-right font-mono">
                      {row.index !== null ? row.index.toFixed(1) : '—'}
                    </td>
                    <td className="border border-slate-300 px-2.5 py-1.5 text-right font-mono font-bold">
                      {row.ch} / {row.ph}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* 7. LEADERBOARD, SKINS & PAYOUT REPORT */}
        {reportType === 'results' && (
          <div className="report-page mx-auto w-full max-w-[8.2in] space-y-6 rounded-xl border border-slate-200 bg-white p-8 shadow-sm">
            <div className="border-b-2 border-slate-900 pb-3">
              <h2 className="text-xl font-extrabold uppercase text-slate-900">
                {bundle.event.name} — Official Results &amp; Payouts
              </h2>
              <p className="text-xs text-slate-600">{bundle.event.subtitle}</p>
            </div>

            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="bg-slate-900 text-white">
                  <th className="border border-slate-700 px-2.5 py-2">Net Pos</th>
                  <th className="border border-slate-700 px-2.5 py-2">Gross Pos</th>
                  <th className="border border-slate-700 px-2.5 py-2">Player</th>
                  <th className="border border-slate-700 px-2.5 py-2">Flight</th>
                  <th className="border border-slate-700 px-2.5 py-2 text-right">Gross</th>
                  <th className="border border-slate-700 px-2.5 py-2 text-right">Net</th>
                </tr>
              </thead>
              <tbody>
                {[...leaderboard]
                  .sort((a, b) => (a.totalNet ?? 999) - (b.totalNet ?? 999))
                  .map((r) => (
                    <tr key={r.entryId} className="odd:bg-white even:bg-slate-50">
                      <td className="border border-slate-300 px-2.5 py-1.5 font-bold">{r.netRank}</td>
                      <td className="border border-slate-300 px-2.5 py-1.5">{r.grossRank}</td>
                      <td className="border border-slate-300 px-2.5 py-1.5 font-semibold">
                        {r.playerName}
                      </td>
                      <td className="border border-slate-300 px-2.5 py-1.5">{r.flightName}</td>
                      <td className="border border-slate-300 px-2.5 py-1.5 text-right font-mono">
                        {r.totalGross ?? '—'}
                      </td>
                      <td className="border border-slate-300 px-2.5 py-1.5 text-right font-mono font-bold">
                        {r.totalNet ?? '—'}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>

            {(grossSkins.length > 0 || netSkins.length > 0) && (
              <div className="grid grid-cols-2 gap-4">
                {[...grossSkins, ...netSkins].map((sk, idx) => (
                  <div key={idx} className="rounded border border-slate-300 p-3 text-xs">
                    <div className="mb-1.5 font-bold uppercase text-slate-800">
                      {sk.kind} Skins — {sk.scopeLabel} (${sk.valuePerSkin.toFixed(2)}/skin)
                    </div>
                    {sk.playerTotals.length === 0 ? (
                      <div className="text-slate-400">No skins won.</div>
                    ) : (
                      sk.playerTotals.map((pt) => (
                        <div key={pt.entryId} className="flex justify-between py-0.5">
                          <span>
                            {pt.playerName} (Holes {pt.holesWon.join(', ')})
                          </span>
                          <span className="font-mono font-bold">${pt.payout.toFixed(2)}</span>
                        </div>
                      ))
                    )}
                  </div>
                ))}
              </div>
            )}

            {payouts && payouts.playerCombinedPayouts.length > 0 && (
              <div>
                <h3 className="mb-2 text-sm font-bold uppercase text-slate-900">
                  Total Player Payouts (Purse + Skins, rounded down to $0.50)
                </h3>
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="bg-emerald-800 text-white">
                      <th className="border border-emerald-700 px-2.5 py-1.5">Player</th>
                      <th className="border border-emerald-700 px-2.5 py-1.5">Flight</th>
                      <th className="border border-emerald-700 px-2.5 py-1.5 text-right">Purse</th>
                      <th className="border border-emerald-700 px-2.5 py-1.5 text-right">Skins</th>
                      <th className="border border-emerald-700 px-2.5 py-1.5 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {payouts.playerCombinedPayouts.map((p) => (
                      <tr key={p.entryId} className="odd:bg-white even:bg-slate-50">
                        <td className="border border-slate-300 px-2.5 py-1.5 font-semibold">
                          {p.playerName}
                        </td>
                        <td className="border border-slate-300 px-2.5 py-1.5">{p.flightName}</td>
                        <td className="border border-slate-300 px-2.5 py-1.5 text-right font-mono">
                          ${(p.grossAmount + p.netAmount).toFixed(2)}
                        </td>
                        <td className="border border-slate-300 px-2.5 py-1.5 text-right font-mono">
                          ${(p.grossSkinsAmount + p.netSkinsAmount).toFixed(2)}
                        </td>
                        <td className="border border-slate-300 px-2.5 py-1.5 text-right font-mono font-bold text-emerald-800">
                          ${p.totalAmount.toFixed(2)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
