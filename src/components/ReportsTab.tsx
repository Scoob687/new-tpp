import React, { useMemo, useRef, useState } from 'react';
import { toPng, toJpeg } from 'html-to-image';
import { EventBundle } from '@shared/types';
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

type ReportType = 'scorecards' | 'cart_signs' | 'tee_sheet' | 'alpha_sheet' | 'results';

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

  const selectedRound = bundle.rounds.find((r) => r.id === selectedRoundId) ?? bundle.rounds[0];
  const venueMap = new Map(bundle.venues.map((v) => [v.id, v]));
  const flightMap = new Map(bundle.flights.map((f) => [f.id, f]));
  const entryMap = new Map(bundle.entries.map((e) => [e.id, e]));

  const roundGroups = useMemo(
    () => bundle.groups.filter((g) => g.roundId === selectedRound?.id),
    [bundle.groups, selectedRound?.id]
  );

  // Alpha sheet rows sorted alphabetically
  const alphaRows = useMemo(() => {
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

    return [...bundle.entries]
      .sort((a, b) => {
        const an = `${a.player?.lastName ?? ''} ${a.player?.firstName ?? ''}`;
        const bn = `${b.player?.lastName ?? ''} ${b.player?.firstName ?? ''}`;
        return an.localeCompare(bn);
      })
      .map((en) => {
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
        return {
          entry: en,
          name: en.player ? `${en.player.lastName}, ${en.player.firstName}` : `#${en.playerId}`,
          flightName: en.flightId ? flightMap.get(en.flightId)?.name ?? '' : '',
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

  const groupPages = chunkArray(roundGroups, 2); // 2 scorecards per Letter page
  const cartSignPages = useMemo(
    () => chunkArray(buildCartSigns(roundGroups), 2), // Max 2 riders per cart, 2 cart signs per Letter page
    [roundGroups]
  );

  return (
    <div className="space-y-5">
      {/* Report Toolbar */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { id: 'scorecards', label: 'Scorecards (w/ Dots)' },
              { id: 'cart_signs', label: 'Cart Signs' },
              { id: 'tee_sheet', label: 'Tee Sheet' },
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
              className="ml-2 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-semibold"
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
            <ImageIcon className="h-3.5 w-3.5" /> PNG Images
          </button>
          <button
            onClick={() => handleExportImages('jpeg')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-700 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
          >
            <ImageIcon className="h-3.5 w-3.5" /> JPEG Images
          </button>
        </div>
      </div>

      {/* Printable / Exportable Pages Container */}
      <div ref={containerRef} className="print-only-container space-y-6">
        {/* 1. SCORECARDS WITH HANDICAP DOTS */}
        {reportType === 'scorecards' &&
          (groupPages.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
              No pairing groups created for this round yet. Generate pairings in the Pairings tab first.
            </div>
          ) : (
            groupPages.map((pair, pageIdx) => (
              <div
                key={pageIdx}
                className="report-page mx-auto w-full max-w-[8.2in] space-y-6 rounded-xl border border-slate-200 bg-white p-6 shadow-sm"
              >
                {pair.map((g) => {
                  const venue = g.eventVenueId ? venueMap.get(g.eventVenueId) : bundle.venues[0];
                  const course = venue?.course;
                  const holesCount: 9 | 18 = course?.holesCount ?? 18;
                  const refTee =
                    course?.tees.find((t) => t.id === g.members[0]?.teeId) ?? course?.tees[0];
                  const pars = refTee?.pars ?? new Array(18).fill(4);
                  const si = refTee?.strokeIndex ?? Array.from({ length: 18 }, (_, i) => i + 1);
                  const parOut = pars.slice(0, Math.min(9, holesCount)).reduce((a, b) => a + b, 0);
                  const parIn = holesCount === 18 ? pars.slice(9, 18).reduce((a, b) => a + b, 0) : 0;

                  return (
                    <div
                      key={g.id}
                      className="rounded-lg border-2 border-slate-800 p-3 text-slate-900"
                    >
                      <div className="mb-2 flex items-center justify-between border-b border-slate-300 pb-1.5">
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
                                <th className="w-8 border border-slate-700 bg-slate-700 py-1">IN</th>
                              </>
                            )}
                            <th className="w-9 border border-slate-700 py-1">TOT</th>
                            <th className="w-9 border border-slate-700 py-1">NET</th>
                          </tr>
                          <tr className="bg-slate-100 font-semibold text-slate-700">
                            <td className="border border-slate-300 px-1.5 py-0.5 text-left">PAR</td>
                            {Array.from({ length: Math.min(9, holesCount) }, (_, i) => (
                              <td key={i} className="border border-slate-300 py-0.5">
                                {pars[i]}
                              </td>
                            ))}
                            <td className="border border-slate-300 bg-slate-200 py-0.5">{parOut}</td>
                            {holesCount === 18 && (
                              <>
                                {Array.from({ length: 9 }, (_, i) => (
                                  <td key={i + 9} className="border border-slate-300 py-0.5">
                                    {pars[i + 9]}
                                  </td>
                                ))}
                                <td className="border border-slate-300 bg-slate-200 py-0.5">{parIn}</td>
                              </>
                            )}
                            <td className="border border-slate-300 py-0.5">{parOut + parIn}</td>
                            <td className="border border-slate-300 py-0.5">—</td>
                          </tr>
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
                        </thead>
                        <tbody>
                          {g.members.map((m) => {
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

                            return (
                              <tr key={m.id} className="h-9">
                                <td className="border border-slate-300 px-1.5 py-1 text-left">
                                  <div className="font-bold text-slate-900">
                                    {entry.player?.lastName}, {entry.player?.firstName}
                                  </div>
                                  <div className="text-[9px] text-slate-500">
                                    {pTee?.name} • CH {ch} / PH {ph}
                                  </div>
                                </td>
                                {Array.from({ length: Math.min(9, holesCount) }, (_, i) => (
                                  <td key={i} className="relative border border-slate-300 align-top">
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

                      <div className="mt-2 flex justify-between text-[9px] text-slate-500">
                        <span>Marker Signature: ___________________________</span>
                        <span>Scorer Signature: ___________________________</span>
                      </div>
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

        {/* 3. TEE SHEET */}
        {reportType === 'tee_sheet' && (
          <div className="report-page mx-auto w-full max-w-[8.2in] rounded-xl border border-slate-200 bg-white p-8 shadow-sm">
            <div className="mb-5 border-b-2 border-slate-900 pb-3">
              <h2 className="text-xl font-extrabold uppercase text-slate-900">
                {bundle.event.name} — Official Tee Sheet
              </h2>
              <p className="text-xs text-slate-600">
                {selectedRound?.name} • {selectedRound?.roundDate || bundle.event.startDate}
              </p>
            </div>

            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="bg-slate-900 text-white">
                  <th className="border border-slate-700 px-2.5 py-2">Time / Hole</th>
                  <th className="border border-slate-700 px-2.5 py-2">Venue</th>
                  <th className="border border-slate-700 px-2.5 py-2">Players (Flight • Tee • CH)</th>
                </tr>
              </thead>
              <tbody>
                {roundGroups.map((g) => {
                  const venue = g.eventVenueId ? venueMap.get(g.eventVenueId) : bundle.venues[0];
                  const course = venue?.course;
                  return (
                    <tr key={g.id} className="odd:bg-white even:bg-slate-50">
                      <td className="border border-slate-300 px-2.5 py-2 align-top font-bold">
                        <div>{g.teeTime}</div>
                        <div className="text-[11px] font-normal text-slate-600">
                          Hole {g.startingHole}
                          {g.startingWave} (Grp {g.groupNumber})
                        </div>
                      </td>
                      <td className="border border-slate-300 px-2.5 py-2 align-top font-medium text-emerald-800">
                        {venue?.label || course?.name || '—'}
                      </td>
                      <td className="border border-slate-300 px-2.5 py-2">
                        <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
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
                              <div key={m.id}>
                                <span className="font-semibold text-slate-900">
                                  {en.player?.lastName}, {en.player?.firstName}
                                </span>{' '}
                                <span className="text-[11px] text-slate-600">
                                  ({[fl, tee?.name, `CH ${ch}`, m.isWalking ? 'Walk' : 'Ride'].filter(Boolean).join(' • ')})
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* 4. ALPHA CHECK-IN SHEET */}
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

        {/* 5. LEADERBOARD, SKINS & PAYOUT REPORT */}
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
                  Total Player Payouts (Purse + Skins)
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
