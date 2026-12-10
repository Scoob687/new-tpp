import React, { useEffect, useMemo, useRef, useState } from 'react';
import { toPng, toJpeg } from 'html-to-image';
import { EventBundle, FORMAT_DEFINITIONS, PairingGroup, PairingMember } from '@shared/types';
import {
  allocateStrokeDots,
  buildCartSigns,
  buildIndividualLeaderboard,
  calculateEventPayouts,
  calculatePlayingHandicap,
  calculateSkins,
  formatCourseHandicap,
  formatHandicapIndex,
  IndividualLeaderboardRow,
  resolveEntryCourseHandicap,
} from '@shared/golfEngine';
import { Form405ScorecardPage, ScorecardDisplayOptions } from './Form405ScorecardPage';
import { NumberInput } from './NumberInput';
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
  | 'gross_scores'
  | 'net_scores'
  | 'skins_report'
  | 'gross_payouts'
  | 'net_payouts'
  | 'results';

type PlayerListSort = 'name' | 'index' | 'course_hcp' | 'flight';

function chunkArray<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) {
    out.push(arr.slice(i, i + size));
  }
  return out;
}

function formatOrdinal(posLabel: string): string {
  const isTie = posLabel.startsWith('T');
  const num = Number(isTie ? posLabel.slice(1) : posLabel);
  if (Number.isNaN(num)) return posLabel;
  const mod100 = num % 100;
  let suf = 'th';
  if (mod100 < 11 || mod100 > 13) {
    if (num % 10 === 1) suf = 'st';
    else if (num % 10 === 2) suf = 'nd';
    else if (num % 10 === 3) suf = 'rd';
  }
  return `${isTie ? 'T' : ''}${num}${suf}`;
}

function formatPrintedTimestamp(): string {
  const now = new Date();
  const datePart = now.toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
  const timePart = now
    .toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true })
    .toLowerCase();
  return `Printed On: ${datePart} at ${timePart} by New TPP`;
}

function computeSimpleRanks<T>(items: T[], getScore: (item: T) => number | null): (number | null)[] {
  const ranks: (number | null)[] = new Array(items.length).fill(null);
  let i = 0;
  while (i < items.length) {
    const score = getScore(items[i]);
    if (score === null) {
      i++;
      continue;
    }
    let j = i + 1;
    while (j < items.length && getScore(items[j]) === score) {
      j++;
    }
    const rank = i + 1;
    for (let k = i; k < j; k++) ranks[k] = rank;
    i = j;
  }
  return ranks;
}

const OFFSETS_STORAGE_KEY = 'new-tpp-form405-offsets';

export const ReportsTab: React.FC<ReportsTabProps> = ({ bundle }) => {
  const [reportType, setReportType] = useState<ReportType>('scorecards');
  const [selectedRoundId, setSelectedRoundId] = useState<number>(bundle.rounds[0]?.id ?? 0);
  const [scoreScope, setScoreScope] = useState<'total' | number>(bundle.rounds[0]?.id ?? 'total');
  const [oneFlightPerPage, setOneFlightPerPage] = useState(true);
  const [filterFlightId, setFilterFlightId] = useState<number | 'all'>('all');
  const [resultsGroupBy, setResultsGroupBy] = useState<'field' | 'flight' | 'division'>('field');
  const [exporting, setExporting] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  // Scorecard customization state (with saved Form 405 printer offsets)
  const [scOpts, setScOpts] = useState<ScorecardDisplayOptions>(() => {
    let savedTop = 0;
    let savedLeft = 0;
    try {
      const raw = localStorage.getItem(OFFSETS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        savedTop = Number(parsed.offsetTopMm || 0);
        savedLeft = Number(parsed.offsetLeftMm || 0);
      }
    } catch {
      // ignore
    }
    return {
      mode: 'group',
      layout: 'form405',
      showYardages: false,
      showPar: true,
      showStrokeIndex: true,
      showTeeName: true,
      showHandicapIndex: false,
      showCoursePlayingHcp: true,
      showFlight: false,
      showSignatures: true,
      showPerforationGuides: true,
      offsetTopMm: savedTop,
      offsetLeftMm: savedLeft,
    };
  });

  useEffect(() => {
    try {
      localStorage.setItem(
        OFFSETS_STORAGE_KEY,
        JSON.stringify({ offsetTopMm: scOpts.offsetTopMm, offsetLeftMm: scOpts.offsetLeftMm })
      );
    } catch {
      // ignore
    }
  }, [scOpts.offsetTopMm, scOpts.offsetLeftMm]);

  const [playerSort, setPlayerSort] = useState<PlayerListSort>('name');
  const fmtDef = FORMAT_DEFINITIONS.find((f) => f.id === bundle.event.primaryFormat);
  const [signupMode, setSignupMode] = useState<'players' | 'teams'>(
    fmtDef?.isTeamFormat && bundle.teams.length > 0 ? 'teams' : 'players'
  );

  const selectedRound = bundle.rounds.find((r) => r.id === selectedRoundId) ?? bundle.rounds[0];
  const venueMap = new Map(bundle.venues.map((v) => [v.id, v]));
  const flightMap = new Map(bundle.flights.map((f) => [f.id, f]));
  const entryMap = new Map(bundle.entries.map((e) => [e.id, e]));
  const printedFooter = useMemo(() => formatPrintedTimestamp(), [reportType, scoreScope, selectedRoundId]);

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
  const skinsRoundFilter = typeof scoreScope === 'number' ? scoreScope : undefined;
  const grossSkins = useMemo(
    () => (bundle.event.skinsGrossEnabled ? calculateSkins(bundle, 'gross', skinsRoundFilter) : []),
    [bundle, skinsRoundFilter]
  );
  const netSkins = useMemo(
    () => (bundle.event.skinsNetEnabled ? calculateSkins(bundle, 'net', skinsRoundFilter) : []),
    [bundle, skinsRoundFilter]
  );
  const payouts = useMemo(
    () => (bundle.event.payoutEnabled ? calculateEventPayouts(bundle, leaderboard) : null),
    [bundle, leaderboard]
  );

  // Map entryId -> paid finish label (ONLY the side where they actually get paid!)
  const paidFinishByEntry = useMemo(() => {
    const map = new Map<
      number,
      { side: 'Gross' | 'Net'; positionLabel: string; amount: number; display: string }
    >();
    if (!payouts) return map;
    for (const fl of payouts.flights) {
      for (const ga of fl.grossAwards) {
        map.set(ga.entryId, {
          side: 'Gross',
          positionLabel: ga.positionLabel,
          amount: ga.amount,
          display: `${formatOrdinal(ga.positionLabel)} Gross`,
        });
      }
      for (const na of fl.netAwards) {
        if (!map.has(na.entryId)) {
          map.set(na.entryId, {
            side: 'Net',
            positionLabel: na.positionLabel,
            amount: na.amount,
            display: `${formatOrdinal(na.positionLabel)} Net`,
          });
        }
      }
    }
    return map;
  }, [payouts]);

  // Flight groups for Gross-Only, Net-Only, Gross Payouts, and Net Payouts reports
  const reportFlightBuckets = useMemo(() => {
    const list: { flightId: number | null; flightName: string; rows: IndividualLeaderboardRow[] }[] =
      bundle.flights.length > 0
        ? bundle.flights
            .filter((f) => filterFlightId === 'all' || f.id === filterFlightId)
            .map((f) => ({
              flightId: f.id,
              flightName: f.name,
              rows: leaderboard.filter((r) => r.flightId === f.id),
            }))
        : [{ flightId: null, flightName: 'Overall Field', rows: leaderboard }];
    return list;
  }, [bundle.flights, filterFlightId, leaderboard]);

  const isLandscape405 = reportType === 'scorecards' && scOpts.layout === 'form405';

  const handlePrint = async () => {
    if (window.newTppDesktop?.isElectron) {
      await window.newTppDesktop.printPage({ landscape: isLandscape405 });
    } else {
      window.print();
    }
  };

  const handleExportPdf = async () => {
    const filename = `${bundle.event.name.replace(/\s+/g, '-').toLowerCase()}-${reportType}.pdf`;
    if (window.newTppDesktop?.isElectron) {
      setExporting('Exporting PDF...');
      try {
        await window.newTppDesktop.exportPdf(filename, {
          landscape: isLandscape405,
          zeroMargins: isLandscape405,
        });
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
    return chunkArray(cards, 2);
  }, [roundGroups, scOpts.mode]);

  const cartSignPages = useMemo(
    () => chunkArray(buildCartSigns(roundGroups), 2),
    [roundGroups]
  );

  // Helper to get Gross or Net score for a row based on scoreScope (Specific Round vs Total)
  const getScopedScore = (row: IndividualLeaderboardRow, side: 'gross' | 'net'): number | null => {
    if (scoreScope === 'total') {
      return side === 'gross' ? row.totalGross : row.totalNet;
    }
    const rd = row.roundDetails.find((r) => r.roundId === scoreScope);
    if (!rd || rd.status === 'WD' || rd.status === 'DQ' || rd.status === 'NS') return null;
    return side === 'gross' ? rd.gross : rd.net;
  };

  const scopeTitle =
    scoreScope === 'total'
      ? 'Tournament Total'
      : bundle.rounds.find((r) => r.id === scoreScope)?.name ?? 'Round 1';

  // Combine Gross & Net skins scopes side-by-side by scopeLabel
  const pairedSkinsScopes = useMemo(() => {
    const labels: string[] = [];
    const seen = new Set<string>();
    for (const s of [...grossSkins, ...netSkins]) {
      if (!seen.has(s.scopeLabel)) {
        seen.add(s.scopeLabel);
        labels.push(s.scopeLabel);
      }
    }
    return labels.map((label) => ({
      scopeLabel: label,
      gross: grossSkins.find((s) => s.scopeLabel === label),
      net: netSkins.find((s) => s.scopeLabel === label),
    }));
  }, [grossSkins, netSkins]);

  const usesRoundPicker =
    reportType === 'scorecards' ||
    reportType === 'cart_signs' ||
    reportType === 'tee_sheet' ||
    reportType === 'player_list' ||
    reportType === 'signup_sheet' ||
    reportType === 'alpha_sheet';

  const usesScoreScopePicker =
    reportType === 'gross_scores' || reportType === 'net_scores' || reportType === 'skins_report';

  const usesFlightControls =
    reportType === 'gross_scores' ||
    reportType === 'net_scores' ||
    reportType === 'gross_payouts' ||
    reportType === 'net_payouts';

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
                { id: 'player_list', label: 'Player List' },
                { id: 'signup_sheet', label: 'Skins Sign-Up' },
                { id: 'alpha_sheet', label: 'Alpha Sheet' },
                { id: 'gross_scores', label: 'Gross Scores' },
                { id: 'net_scores', label: 'Net Scores' },
                { id: 'skins_report', label: 'Skins Report' },
                { id: 'gross_payouts', label: 'Gross Payouts' },
                { id: 'net_payouts', label: 'Net Payouts' },
                { id: 'results', label: 'Combined Results' },
              ] as { id: ReportType; label: string }[]
            ).map((rt) => (
              <button
                key={rt.id}
                onClick={() => setReportType(rt.id)}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                  reportType === rt.id
                    ? 'bg-emerald-700 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {rt.label}
              </button>
            ))}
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

        {/* Round / Scope / Flight Filters */}
        {(usesRoundPicker || usesScoreScopePicker || usesFlightControls) && (
          <div className="flex flex-wrap items-center gap-4 border-t border-slate-100 pt-3 text-xs">
            {usesRoundPicker && (
              <div className="flex items-center gap-2">
                <span className="font-bold text-slate-700">Round:</span>
                <select
                  value={selectedRound?.id ?? ''}
                  onChange={(e) => setSelectedRoundId(Number(e.target.value))}
                  className="rounded-lg border border-slate-300 px-2.5 py-1 font-semibold"
                >
                  {bundle.rounds.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {usesScoreScopePicker && (
              <div className="flex items-center gap-2">
                <span className="font-bold text-slate-700">Round / Scope:</span>
                <select
                  value={scoreScope}
                  onChange={(e) =>
                    setScoreScope(e.target.value === 'total' ? 'total' : Number(e.target.value))
                  }
                  className="rounded-lg border border-slate-300 px-2.5 py-1 font-semibold"
                >
                  {bundle.rounds.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                  <option value="total">Tournament Total (All Rounds)</option>
                </select>
              </div>
            )}

            {usesFlightControls && (
              <>
                {bundle.flights.length > 0 && (
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-slate-700">Flight:</span>
                    <select
                      value={filterFlightId}
                      onChange={(e) =>
                        setFilterFlightId(
                          e.target.value === 'all' ? 'all' : Number(e.target.value)
                        )
                      }
                      className="rounded-lg border border-slate-300 px-2.5 py-1 font-semibold"
                    >
                      <option value="all">All Flights</option>
                      {bundle.flights.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <label className="inline-flex cursor-pointer items-center gap-1.5 font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={oneFlightPerPage}
                    onChange={(e) => setOneFlightPerPage(e.target.checked)}
                    className="h-3.5 w-3.5 rounded text-emerald-700"
                  />
                  1 Flight per Page
                </label>
              </>
            )}
          </div>
        )}

        {/* Scorecard Customization Bar (Form 405 vs Standard + Offsets + Fields) */}
        {reportType === 'scorecards' && (
          <div className="space-y-2.5 border-t border-slate-100 pt-3 text-xs">
            <div className="flex flex-wrap items-center gap-4">
              <div className="flex items-center gap-2">
                <span className="font-bold text-slate-700">Stock Layout:</span>
                <div className="inline-flex overflow-hidden rounded-lg border border-slate-300">
                  <button
                    type="button"
                    onClick={() => setScOpts({ ...scOpts, layout: 'form405' })}
                    className={`px-2.5 py-1 font-semibold ${
                      scOpts.layout === 'form405'
                        ? 'bg-emerald-700 text-white'
                        : 'bg-white text-slate-700'
                    }`}
                  >
                    Form 405 (11&quot; × 4.25&quot; Landscape)
                  </button>
                  <button
                    type="button"
                    onClick={() => setScOpts({ ...scOpts, layout: 'standard' })}
                    className={`border-l border-slate-300 px-2.5 py-1 font-semibold ${
                      scOpts.layout === 'standard'
                        ? 'bg-slate-900 text-white'
                        : 'bg-white text-slate-700'
                    }`}
                  >
                    Standard Letter
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <span className="font-bold text-slate-700">Players per Card:</span>
                <div className="inline-flex overflow-hidden rounded-lg border border-slate-300">
                  <button
                    type="button"
                    onClick={() => setScOpts({ ...scOpts, mode: 'group' })}
                    className={`px-2.5 py-1 font-semibold ${
                      scOpts.mode === 'group'
                        ? 'bg-slate-900 text-white'
                        : 'bg-white text-slate-700'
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

              {scOpts.layout === 'form405' && (
                <div className="flex flex-wrap items-center gap-3">
                  <label className="inline-flex items-center gap-1">
                    <span className="font-semibold text-slate-600">Top Offset (mm):</span>
                    <NumberInput
                      allowDecimal
                      allowNegative
                      min={-15}
                      max={15}
                      value={scOpts.offsetTopMm}
                      onChange={(val) => setScOpts({ ...scOpts, offsetTopMm: val ?? 0 })}
                      className="w-16 rounded border border-slate-300 px-1.5 py-0.5 text-center"
                    />
                  </label>
                  <label className="inline-flex items-center gap-1">
                    <span className="font-semibold text-slate-600">Left Offset (mm):</span>
                    <NumberInput
                      allowDecimal
                      allowNegative
                      min={-15}
                      max={15}
                      value={scOpts.offsetLeftMm}
                      onChange={(val) => setScOpts({ ...scOpts, offsetLeftMm: val ?? 0 })}
                      className="w-16 rounded border border-slate-300 px-1.5 py-0.5 text-center"
                    />
                  </label>
                  <label className="inline-flex cursor-pointer items-center gap-1 text-slate-700">
                    <input
                      type="checkbox"
                      checked={scOpts.showPerforationGuides}
                      onChange={(e) =>
                        setScOpts({ ...scOpts, showPerforationGuides: e.target.checked })
                      }
                      className="h-3.5 w-3.5 rounded text-emerald-700"
                    />
                    <span>Show Cut/Fold Guides</span>
                  </label>
                </div>
              )}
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
                  ['showCoursePlayingHcp', 'CH'],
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

        {reportType === 'results' && (
          <div className="flex flex-wrap items-center gap-4 border-t border-slate-100 pt-3 text-xs">
            <div className="flex items-center gap-2">
              <span className="font-bold text-slate-700">Group Combined Results By:</span>
              <div className="inline-flex overflow-hidden rounded-lg border border-slate-300">
                {(
                  [
                    { id: 'field', label: 'Full Field' },
                    { id: 'flight', label: 'By Flight' },
                    { id: 'division', label: 'By Division' },
                  ] as const
                ).map((opt, idx) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setResultsGroupBy(opt.id)}
                    className={`${idx > 0 ? 'border-l border-slate-300' : ''} px-3 py-1 font-semibold ${
                      resultsGroupBy === opt.id
                        ? 'bg-slate-900 text-white'
                        : 'bg-white text-slate-700'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
            {resultsGroupBy !== 'field' && (
              <label className="inline-flex cursor-pointer items-center gap-1.5 font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={oneFlightPerPage}
                  onChange={(e) => setOneFlightPerPage(e.target.checked)}
                  className="h-3.5 w-3.5 rounded text-emerald-700"
                />
                1 {resultsGroupBy === 'division' ? 'Division' : 'Flight'} per Page
              </label>
            )}
          </div>
        )}
      </div>

      {/* Printable / Exportable Pages Container */}
      <div ref={containerRef} className="print-only-container space-y-6 overflow-x-auto">
        {/* 1. SCORECARDS (Form 405 Landscape 2-Up OR Standard Letter) */}
        {reportType === 'scorecards' &&
          (scorecardItems.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
              No pairing groups created for this round yet. Generate pairings in the Pairings tab first.
            </div>
          ) : scOpts.layout === 'form405' ? (
            scorecardItems.map((pair, pageIdx) => (
              <Form405ScorecardPage
                key={pageIdx}
                bundle={bundle}
                selectedRound={selectedRound}
                cards={pair}
                opts={scOpts}
              />
            ))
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
                                <td className="border border-slate-300 py-0.5">{parOut + parIn}</td>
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
                              const sub: string[] = [];
                              if (scOpts.showFlight && fl) sub.push(fl);
                              if (scOpts.showTeeName && pTee?.name) sub.push(pTee.name);
                              if (scOpts.showHandicapIndex && entry.handicapIndexSnapshot !== null) {
                                sub.push(`Idx ${formatHandicapIndex(entry.handicapIndexSnapshot)}`);
                              }
                              if (scOpts.showCoursePlayingHcp) sub.push(`CH ${formatCourseHandicap(ph)}`);

                              return (
                                <tr
                                  key={m.id}
                                  className={scOpts.mode === 'individual' ? 'h-14' : 'h-9'}
                                >
                                  <td className="border border-slate-300 px-1.5 py-1 text-left">
                                    <div className="font-bold text-slate-900">
                                      {entry.player?.lastName}, {entry.player?.firstName}
                                    </div>
                                    {sub.length > 0 && (
                                      <div className="text-[9px] text-slate-500">
                                        {sub.join(' • ')}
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

        {/* 3. PAIRING / TEE SHEET */}
        {reportType === 'tee_sheet' && (
          <div className="report-page mx-auto w-full max-w-[8.2in] rounded-xl border border-slate-200 bg-white p-8 shadow-sm">
            <div className="mb-5 border-b-2 border-slate-900 pb-3">
              <h2 className="text-xl font-extrabold uppercase text-slate-900">
                {bundle.event.name} —{' '}
                {selectedRound?.startType === 'shotgun' ? 'Shotgun Pairings' : 'Tee Sheet'}
              </h2>
              <p className="text-xs text-slate-600">
                {selectedRound?.name} • {selectedRound?.roundDate || bundle.event.startDate}
              </p>
            </div>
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
                        const ph = calculatePlayingHandicap(ch, bundle.event.handicapAllowancePct);
                        const fl = en.flightId ? flightMap.get(en.flightId)?.name : '';
                        return (
                          <li key={m.id} className="flex items-center justify-between gap-2 py-1.5">
                            <span className="font-bold text-slate-900">
                              {en.player?.lastName}, {en.player?.firstName}
                            </span>
                            <span className="text-[11px] text-slate-600">
                              {[fl, tee?.name, `CH ${formatCourseHandicap(ph)}`, m.isWalking ? 'Walk' : 'Ride']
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
          </div>
        )}

        {/* 4. EVENT PLAYER LIST */}
        {reportType === 'player_list' && (
          <div className="report-page mx-auto w-full max-w-[8.2in] rounded-xl border border-slate-200 bg-white p-8 shadow-sm">
            <div className="mb-5 border-b-2 border-slate-900 pb-3">
              <h2 className="text-xl font-extrabold uppercase text-slate-900">
                {bundle.event.name} — Event Player List
              </h2>
              <p className="text-xs text-slate-600">
                {selectedRound?.name} • {sortedPlayerList.length} Players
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
                  <th className="border border-slate-700 px-2.5 py-2 text-right">CH</th>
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
                      {formatHandicapIndex(row.index)}
                    </td>
                    <td className="border border-slate-300 px-2.5 py-1.5 text-right font-mono font-bold">
                      {formatCourseHandicap(row.ph)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* 5. SIDE-GAME SIGN-UP SHEET */}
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
                    <th className="w-24 border border-slate-700 px-3 py-2.5 text-right">CH</th>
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
                        {formatCourseHandicap(row.ph)}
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
                  <th className="border border-slate-700 px-2.5 py-2 text-right">CH</th>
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
                      {formatHandicapIndex(row.index)}
                    </td>
                    <td className="border border-slate-300 px-2.5 py-1.5 text-right font-mono font-bold">
                      {formatCourseHandicap(row.ph)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* 7 & 8. GROSS SCORES ONLY / NET SCORES ONLY (TPP Classic Format, 1 Flight per Page) */}
        {(reportType === 'gross_scores' || reportType === 'net_scores') && (() => {
          const side: 'gross' | 'net' = reportType === 'gross_scores' ? 'gross' : 'net';
          const sideLabel = side === 'gross' ? 'Gross' : 'Net';

          const renderFlightBlock = (
            fb: { flightId: number | null; flightName: string; rows: IndividualLeaderboardRow[] },
            pageNum?: number
          ) => {
            const sorted = [...fb.rows].sort((a, b) => {
              const av = getScopedScore(a, side);
              const bv = getScopedScore(b, side);
              if (av === null && bv === null) return a.playerName.localeCompare(b.playerName);
              if (av === null) return 1;
              if (bv === null) return -1;
              return av - bv || a.playerName.localeCompare(b.playerName);
            });
            const ranks = computeSimpleRanks(sorted, (r) => getScopedScore(r, side));

            return (
              <div
                key={fb.flightId ?? 'all'}
                className={
                  oneFlightPerPage
                    ? 'report-page mx-auto flex min-h-[10in] w-full max-w-[8.2in] flex-col justify-between rounded-xl border border-slate-200 bg-white p-10 shadow-sm'
                    : 'mb-8 break-inside-avoid'
                }
              >
                <div>
                  {oneFlightPerPage && (
                    <>
                      <div className="text-right text-xs text-slate-600">Page: {pageNum}</div>
                      <div className="mt-1 text-center">
                        <h2 className="text-2xl font-extrabold text-slate-900">
                          {bundle.event.name}
                        </h2>
                        <div className="mt-0.5 text-base font-bold text-slate-800">
                          Individual {sideLabel} Scores Report for {scopeTitle}
                        </div>
                      </div>
                    </>
                  )}

                  <div className="mt-6 text-sm font-bold text-slate-900">
                    Flight: {fb.flightName}
                  </div>

                  <table className="mt-2 w-full border-collapse text-sm">
                    <thead>
                      <tr>
                        <th className="w-1/4"></th>
                        <th className="pb-0.5 text-left text-xs font-bold text-slate-900">
                          Player Name
                        </th>
                        <th className="pb-0.5 text-right text-xs font-bold text-slate-900">
                          <div className="text-center">{sideLabel}</div>
                          <div>Score</div>
                        </th>
                        <th className="w-24 pb-0.5 text-right text-xs font-bold text-slate-900">
                          <div>&nbsp;</div>
                          <div>Rank</div>
                        </th>
                        <th className="w-1/5"></th>
                      </tr>
                      <tr className="border-t-2 border-slate-900">
                        <td colSpan={5} className="h-1"></td>
                      </tr>
                    </thead>
                    <tbody>
                      {sorted.map((row, idx) => {
                        const scoreVal = getScopedScore(row, side);
                        return (
                          <tr key={row.entryId}>
                            <td></td>
                            <td className="py-0.5 font-medium text-slate-900">{row.playerName}</td>
                            <td className="py-0.5 text-right font-mono text-slate-900">
                              {scoreVal ?? '—'}
                            </td>
                            <td className="py-0.5 text-right font-mono text-slate-900">
                              {ranks[idx] ?? '—'}
                            </td>
                            <td></td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {oneFlightPerPage && (
                  <div className="mt-8 border-t border-slate-900 pt-2 text-center text-xs font-bold text-slate-700">
                    {printedFooter}
                  </div>
                )}
              </div>
            );
          };

          if (oneFlightPerPage) {
            return reportFlightBuckets.map((fb, idx) => renderFlightBlock(fb, idx + 1));
          }
          return (
            <div className="report-page mx-auto flex min-h-[10in] w-full max-w-[8.2in] flex-col justify-between rounded-xl border border-slate-200 bg-white p-10 shadow-sm">
              <div>
                <div className="text-center">
                  <h2 className="text-2xl font-extrabold text-slate-900">{bundle.event.name}</h2>
                  <div className="mt-0.5 text-base font-bold text-slate-800">
                    Individual {sideLabel} Scores Report for {scopeTitle}
                  </div>
                </div>
                {reportFlightBuckets.map((fb) => renderFlightBlock(fb))}
              </div>
              <div className="mt-8 border-t border-slate-900 pt-2 text-center text-xs font-bold text-slate-700">
                {printedFooter}
              </div>
            </div>
          );
        })()}

        {/* 9. CLASSIC TPP SIDE-BY-SIDE 1–18 SKINS REPORT (1 Page per Division/Flight) */}
        {reportType === 'skins_report' &&
          (pairedSkinsScopes.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
              Enable Gross or Net Skins in Setup &amp; Payouts to view the Skins Report.
            </div>
          ) : (
            pairedSkinsScopes.map((sc, pageIdx) => {
              const gRows = sc.gross?.holeRows ?? [];
              const nRows = sc.net?.holeRows ?? [];
              const rowCount = Math.max(gRows.length, nRows.length);

              return (
                <div
                  key={sc.scopeLabel}
                  className="report-page mx-auto flex min-h-[10in] w-full max-w-[8.2in] flex-col justify-between rounded-xl border border-slate-200 bg-white p-10 shadow-sm"
                >
                  <div>
                    <div className="flex items-start justify-between">
                      <div className="text-lg font-extrabold uppercase tracking-wide text-emerald-800">
                        {sc.scopeLabel}
                      </div>
                      <div className="text-xs text-slate-600">Page: {pageIdx + 1}</div>
                    </div>

                    <div className="mt-2 text-center">
                      <h2 className="text-2xl font-extrabold text-slate-900">
                        {bundle.event.name}
                      </h2>
                      <div className="mt-0.5 text-base font-bold text-slate-800">
                        Individual Skins Scores Report for {scopeTitle}
                      </div>
                      {bundle.event.skinsNetMaxHandicap !== null && (
                        <div className="mt-0.5 text-xs text-slate-500">
                          Net Skins Max Handicap Cap: {bundle.event.skinsNetMaxHandicap} • Payouts
                          rounded down to $0.50
                        </div>
                      )}
                    </div>

                    {/* Side-by-side 18-hole Gross | Net table */}
                    <div className="mt-6 grid grid-cols-2 gap-8 border-t-2 border-slate-900 pt-2 text-xs">
                      {/* Left: Gross Skins */}
                      <div>
                        <div className="mb-1 text-center text-xs font-extrabold uppercase text-slate-900">
                          Gross
                        </div>
                        <table className="w-full border-collapse text-left">
                          <thead>
                            <tr className="border-b border-slate-900 font-bold text-slate-900">
                              <th className="w-12 py-1 text-center">Hole</th>
                              <th className="w-14 py-1 text-center">Score</th>
                              <th className="py-1 pl-2">Winner</th>
                            </tr>
                          </thead>
                          <tbody>
                            {Array.from({ length: rowCount }, (_, i) => {
                              const hr = gRows[i];
                              return (
                                <tr key={i} className="border-b border-slate-100">
                                  <td className="py-1 text-center font-mono">
                                    {hr ? (skinsRoundFilter ? hr.holeNumber : `R${hr.roundNumber}-${hr.holeNumber}`) : i + 1}
                                  </td>
                                  <td className="py-1 text-center font-mono">
                                    {hr?.lowestScore ?? '—'}
                                  </td>
                                  <td
                                    className={`py-1 pl-2 ${
                                      hr && !hr.isTie && hr.winnerEntryId
                                        ? 'font-bold text-slate-900'
                                        : 'text-slate-500'
                                    }`}
                                  >
                                    {hr?.winnerName ?? '—'}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                        {sc.gross && (
                          <div className="mt-4 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-center text-base font-extrabold text-slate-900">
                            {sc.gross.totalSkinsWon} @ ${sc.gross.valuePerSkin.toFixed(2)} each
                            <div className="text-[11px] font-medium text-slate-500">
                              Gross Pot: ${sc.gross.pot.toFixed(2)}
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Right: Net Skins */}
                      <div>
                        <div className="mb-1 text-center text-xs font-extrabold uppercase text-slate-900">
                          Net
                        </div>
                        <table className="w-full border-collapse text-left">
                          <thead>
                            <tr className="border-b border-slate-900 font-bold text-slate-900">
                              <th className="w-12 py-1 text-center">Hole</th>
                              <th className="w-14 py-1 text-center">Score</th>
                              <th className="py-1 pl-2">Winner</th>
                            </tr>
                          </thead>
                          <tbody>
                            {Array.from({ length: rowCount }, (_, i) => {
                              const hr = nRows[i];
                              return (
                                <tr key={i} className="border-b border-slate-100">
                                  <td className="py-1 text-center font-mono">
                                    {hr ? (skinsRoundFilter ? hr.holeNumber : `R${hr.roundNumber}-${hr.holeNumber}`) : i + 1}
                                  </td>
                                  <td className="py-1 text-center font-mono">
                                    {hr?.lowestScore ?? '—'}
                                  </td>
                                  <td
                                    className={`py-1 pl-2 ${
                                      hr && !hr.isTie && hr.winnerEntryId
                                        ? 'font-bold text-slate-900'
                                        : 'text-slate-500'
                                    }`}
                                  >
                                    {hr?.winnerName ?? '—'}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                        {sc.net && (
                          <div className="mt-4 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-center text-base font-extrabold text-emerald-900">
                            {sc.net.totalSkinsWon} @ ${sc.net.valuePerSkin.toFixed(2)} each
                            <div className="text-[11px] font-medium text-emerald-700">
                              Net Pot: ${sc.net.pot.toFixed(2)}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Player Skins Payout Summary */}
                    {((sc.gross && sc.gross.playerTotals.length > 0) ||
                      (sc.net && sc.net.playerTotals.length > 0)) && (
                      <div className="mt-6 grid grid-cols-2 gap-8 text-xs">
                        <div>
                          {sc.gross && sc.gross.playerTotals.length > 0 && (
                            <>
                              <div className="mb-1 font-bold uppercase text-slate-700">
                                Gross Skins Payouts
                              </div>
                              {sc.gross.playerTotals.map((pt) => (
                                <div key={pt.entryId} className="flex justify-between py-0.5">
                                  <span>
                                    {pt.playerName} (Hole {pt.holesWon.join(', ')})
                                  </span>
                                  <span className="font-mono font-bold">
                                    ${pt.payout.toFixed(2)}
                                  </span>
                                </div>
                              ))}
                            </>
                          )}
                        </div>
                        <div>
                          {sc.net && sc.net.playerTotals.length > 0 && (
                            <>
                              <div className="mb-1 font-bold uppercase text-slate-700">
                                Net Skins Payouts
                              </div>
                              {sc.net.playerTotals.map((pt) => (
                                <div key={pt.entryId} className="flex justify-between py-0.5">
                                  <span>
                                    {pt.playerName} (Hole {pt.holesWon.join(', ')})
                                  </span>
                                  <span className="font-mono font-bold text-emerald-800">
                                    ${pt.payout.toFixed(2)}
                                  </span>
                                </div>
                              ))}
                            </>
                          )}
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="mt-8 border-t border-slate-900 pt-2 text-center text-xs font-bold text-slate-700">
                    {printedFooter}
                  </div>
                </div>
              );
            })
          ))}

        {/* 10 & 11. GROSS PAYOUTS ONLY / NET PAYOUTS ONLY (Full Flight with Payouts next to Winners) */}
        {(reportType === 'gross_payouts' || reportType === 'net_payouts') && (() => {
          const side: 'gross' | 'net' = reportType === 'gross_payouts' ? 'gross' : 'net';
          const sideLabel = side === 'gross' ? 'Gross' : 'Net';

          const renderPayoutFlight = (
            fb: { flightId: number | null; flightName: string; rows: IndividualLeaderboardRow[] },
            pageNum?: number
          ) => {
            const flightPayout = payouts?.flights.find((f) => f.flightId === fb.flightId);
            const awards =
              side === 'gross' ? flightPayout?.grossAwards ?? [] : flightPayout?.netAwards ?? [];
            const awardByEntry = new Map(awards.map((a) => [a.entryId, a]));

            const sorted = [...fb.rows].sort((a, b) => {
              const av = side === 'gross' ? a.totalGross : a.totalNet;
              const bv = side === 'gross' ? b.totalGross : b.totalNet;
              if (av === null && bv === null) return a.playerName.localeCompare(b.playerName);
              if (av === null) return 1;
              if (bv === null) return -1;
              return av - bv || a.playerName.localeCompare(b.playerName);
            });

            // Skip players paid on the OTHER side when numbering ranks on this report
            // so the first player actually getting paid here is Rank 1 (and unpaid golfers continue after)
            const eligibleRows = sorted.filter((row) => {
              const award = awardByEntry.get(row.entryId);
              const paidElsewhere = paidFinishByEntry.get(row.entryId);
              return Boolean(award) || !paidElsewhere || paidElsewhere.side === sideLabel;
            });
            const eligibleRanks = computeSimpleRanks(eligibleRows, (r) =>
              side === 'gross' ? r.totalGross : r.totalNet
            );
            const rankByEntryId = new Map<number, number | null>();
            eligibleRows.forEach((r, i) => rankByEntryId.set(r.entryId, eligibleRanks[i]));

            return (
              <div
                key={fb.flightId ?? 'all'}
                className={
                  oneFlightPerPage
                    ? 'report-page mx-auto flex min-h-[10in] w-full max-w-[8.2in] flex-col justify-between rounded-xl border border-slate-200 bg-white p-10 shadow-sm'
                    : 'mb-8 break-inside-avoid'
                }
              >
                <div>
                  {oneFlightPerPage && (
                    <>
                      <div className="text-right text-xs text-slate-600">Page: {pageNum}</div>
                      <div className="mt-1 text-center">
                        <h2 className="text-2xl font-extrabold text-slate-900">
                          {bundle.event.name}
                        </h2>
                        <div className="mt-0.5 text-base font-bold text-slate-800">
                          {sideLabel} Payouts Report
                        </div>
                      </div>
                    </>
                  )}

                  <div className="mt-6 flex items-baseline justify-between">
                    <span className="text-sm font-bold text-slate-900">
                      Flight: {fb.flightName}
                    </span>
                    {flightPayout && (
                      <span className="text-xs font-semibold text-slate-600">
                        {sideLabel} Purse: $
                        {(side === 'gross' ? flightPayout.grossPurse : flightPayout.netPurse).toFixed(
                          2
                        )}
                      </span>
                    )}
                  </div>

                  <table className="mt-2 w-full border-collapse text-sm">
                    <thead>
                      <tr className="border-b-2 border-slate-900 text-xs font-bold text-slate-900">
                        <th className="w-16 py-1.5 text-left">Rank</th>
                        <th className="py-1.5 text-left">Player Name</th>
                        <th className="w-24 py-1.5 text-right">{sideLabel} Score</th>
                        <th className="w-32 py-1.5 text-right">{sideLabel} Payout</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {sorted.map((row) => {
                        const award = awardByEntry.get(row.entryId);
                        const paidElsewhere = paidFinishByEntry.get(row.entryId);
                        const isPaidOtherSide =
                          !award && paidElsewhere && paidElsewhere.side !== sideLabel;
                        const otherSideLabel = isPaidOtherSide
                          ? `Paid ${paidElsewhere.display}`
                          : '';
                        const displayRank = isPaidOtherSide
                          ? ''
                          : rankByEntryId.get(row.entryId) ?? '—';

                        return (
                          <tr
                            key={row.entryId}
                            className={award ? 'bg-emerald-50/50 font-semibold' : ''}
                          >
                            <td className="py-1 font-mono text-slate-700">{displayRank}</td>
                            <td className="py-1 text-slate-900">{row.playerName}</td>
                            <td className="py-1 text-right font-mono text-slate-900">
                              {(side === 'gross' ? row.totalGross : row.totalNet) ?? '—'}
                            </td>
                            <td className="py-1 text-right font-mono">
                              {award ? (
                                <span className="font-bold text-emerald-800">
                                  ${award.amount.toFixed(2)}
                                </span>
                              ) : otherSideLabel ? (
                                <span className="text-[11px] italic text-slate-400">
                                  {otherSideLabel}
                                </span>
                              ) : (
                                <span className="text-slate-300">—</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {oneFlightPerPage && (
                  <div className="mt-8 border-t border-slate-900 pt-2 text-center text-xs font-bold text-slate-700">
                    {printedFooter}
                  </div>
                )}
              </div>
            );
          };

          if (oneFlightPerPage) {
            return reportFlightBuckets.map((fb, idx) => renderPayoutFlight(fb, idx + 1));
          }
          return (
            <div className="report-page mx-auto flex min-h-[10in] w-full max-w-[8.2in] flex-col justify-between rounded-xl border border-slate-200 bg-white p-10 shadow-sm">
              <div>
                <div className="text-center">
                  <h2 className="text-2xl font-extrabold text-slate-900">{bundle.event.name}</h2>
                  <div className="mt-0.5 text-base font-bold text-slate-800">
                    {sideLabel} Payouts Report
                  </div>
                </div>
                {reportFlightBuckets.map((fb) => renderPayoutFlight(fb))}
              </div>
              <div className="mt-8 border-t border-slate-900 pt-2 text-center text-xs font-bold text-slate-700">
                {printedFooter}
              </div>
            </div>
          );
        })()}

        {/* 12. COMBINED RESULTS & PAYOUTS (Full Field, By Flight, or By Division; Paid-Only Finishing Position) */}
        {reportType === 'results' && (() => {
          let groups: { key: string; title: string; rows: IndividualLeaderboardRow[] }[] = [];

          if (resultsGroupBy === 'flight' && bundle.flights.length > 0) {
            groups = bundle.flights.map((f) => ({
              key: `flight-${f.id}`,
              title: `Flight: ${f.name}`,
              rows: leaderboard.filter((r) => r.flightId === f.id),
            }));
          } else if (resultsGroupBy === 'division' && bundle.flights.length > 0) {
            const divOrder: string[] = [];
            const divMap = new Map<string, Set<number>>();
            for (const f of bundle.flights) {
              const dName = (f.division || 'Regular').trim();
              if (!divMap.has(dName)) {
                divOrder.push(dName);
                divMap.set(dName, new Set());
              }
              divMap.get(dName)!.add(f.id);
            }
            groups = divOrder.map((dName) => {
              const fIds = divMap.get(dName)!;
              return {
                key: `div-${dName}`,
                title: `${dName} Division`,
                rows: leaderboard.filter((r) => r.flightId !== null && fIds.has(r.flightId)),
              };
            });
          } else {
            groups = [{ key: 'field', title: 'Full Field', rows: leaderboard }];
          }

          const renderResultsTable = (rows: IndividualLeaderboardRow[]) => (
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="bg-slate-900 text-white">
                  <th className="border border-slate-700 px-2.5 py-2">
                    {bundle.event.payoutEnabled ? 'Paid Finish' : 'Finish'}
                  </th>
                  <th className="border border-slate-700 px-2.5 py-2">Player</th>
                  <th className="border border-slate-700 px-2.5 py-2">Flight</th>
                  <th className="border border-slate-700 px-2.5 py-2 text-right">Gross</th>
                  <th className="border border-slate-700 px-2.5 py-2 text-right">Net</th>
                  {bundle.event.payoutEnabled && (
                    <th className="border border-slate-700 px-2.5 py-2 text-right">Purse</th>
                  )}
                </tr>
              </thead>
              <tbody>
                {[...rows]
                  .sort((a, b) => {
                    const pa = paidFinishByEntry.get(a.entryId);
                    const pb = paidFinishByEntry.get(b.entryId);
                    if (pa && !pb) return -1;
                    if (!pa && pb) return 1;
                    if (pa && pb && pa.amount !== pb.amount) return pb.amount - pa.amount;
                    return (a.totalNet ?? 999) - (b.totalNet ?? 999);
                  })
                  .map((r) => {
                    const paid = paidFinishByEntry.get(r.entryId);
                    return (
                      <tr key={r.entryId} className="odd:bg-white even:bg-slate-50">
                        <td className="border border-slate-300 px-2.5 py-1.5 font-bold text-emerald-800">
                          {bundle.event.payoutEnabled ? (paid ? paid.display : '—') : r.netRank}
                        </td>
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
                        {bundle.event.payoutEnabled && (
                          <td className="border border-slate-300 px-2.5 py-1.5 text-right font-mono font-bold text-emerald-800">
                            {paid ? `$${paid.amount.toFixed(2)}` : '—'}
                          </td>
                        )}
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          );

          if (resultsGroupBy !== 'field' && oneFlightPerPage) {
            return groups.map((grp, idx) => (
              <div
                key={grp.key}
                className="report-page mx-auto flex min-h-[10in] w-full max-w-[8.2in] flex-col justify-between rounded-xl border border-slate-200 bg-white p-8 shadow-sm"
              >
                <div className="space-y-4">
                  <div className="flex items-start justify-between border-b-2 border-slate-900 pb-3">
                    <div>
                      <h2 className="text-xl font-extrabold uppercase text-slate-900">
                        {bundle.event.name} — Official Results &amp; Payouts
                      </h2>
                      <p className="text-xs font-bold text-emerald-800">{grp.title}</p>
                    </div>
                    <div className="text-xs text-slate-600">Page: {idx + 1}</div>
                  </div>
                  {renderResultsTable(grp.rows)}
                </div>
                <div className="mt-6 border-t border-slate-300 pt-2 text-center text-[11px] font-semibold text-slate-500">
                  {printedFooter}
                </div>
              </div>
            ));
          }

          return (
            <div className="report-page mx-auto w-full max-w-[8.2in] space-y-6 rounded-xl border border-slate-200 bg-white p-8 shadow-sm">
              <div className="border-b-2 border-slate-900 pb-3">
                <h2 className="text-xl font-extrabold uppercase text-slate-900">
                  {bundle.event.name} — Official Results &amp; Payouts
                </h2>
                <p className="text-xs text-slate-600">{bundle.event.subtitle}</p>
              </div>

              {groups.map((grp) => (
                <div key={grp.key} className="space-y-2">
                  {resultsGroupBy !== 'field' && (
                    <h3 className="text-sm font-bold uppercase text-emerald-800">{grp.title}</h3>
                  )}
                  {renderResultsTable(grp.rows)}
                </div>
              ))}

              {(grossSkins.length > 0 || netSkins.length > 0) && (
                <div className="grid grid-cols-2 gap-4">
                  {[...grossSkins, ...netSkins].map((sk, idx) => (
                    <div key={idx} className="rounded border border-slate-300 p-3 text-xs">
                      <div className="mb-1.5 font-bold uppercase text-slate-800">
                        {sk.kind} Skins — {sk.scopeLabel} ({sk.totalSkinsWon} @ $
                        {sk.valuePerSkin.toFixed(2)} each)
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
                        <th className="border border-emerald-700 px-2.5 py-1.5 text-right">
                          Purse
                        </th>
                        <th className="border border-emerald-700 px-2.5 py-1.5 text-right">
                          Skins
                        </th>
                        <th className="border border-emerald-700 px-2.5 py-1.5 text-right">
                          Total
                        </th>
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

              <div className="border-t border-slate-300 pt-2 text-center text-[11px] font-semibold text-slate-500">
                {printedFooter}
              </div>
            </div>
          );
        })()}
      </div>
    </div>
  );
};
