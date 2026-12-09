import React from 'react';
import { EventBundle, PairingGroup, PairingMember, Round } from '@shared/types';
import {
  allocateStrokeDots,
  calculatePlayingHandicap,
  resolveEntryCourseHandicap,
} from '@shared/golfEngine';

export interface ScorecardDisplayOptions {
  mode: 'group' | 'individual';
  layout: 'standard' | 'form405';
  showYardages: boolean;
  showPar: boolean;
  showStrokeIndex: boolean;
  showTeeName: boolean;
  showHandicapIndex: boolean;
  showCoursePlayingHcp: boolean;
  showFlight: boolean;
  showSignatures: boolean;
  showPerforationGuides: boolean;
  offsetTopMm: number;
  offsetLeftMm: number;
}

interface Form405ScorecardPageProps {
  bundle: EventBundle;
  selectedRound: Round | undefined;
  cards: { key: string; group: PairingGroup; members: PairingMember[] }[];
  opts: ScorecardDisplayOptions;
}

export const Form405ScorecardPage: React.FC<Form405ScorecardPageProps> = ({
  bundle,
  selectedRound,
  cards,
  opts,
}) => {
  const venueMap = new Map(bundle.venues.map((v) => [v.id, v]));
  const flightMap = new Map(bundle.flights.map((f) => [f.id, f]));
  const entryMap = new Map(bundle.entries.map((e) => [e.id, e]));

  return (
    <div
      className="report-page report-page-405 relative mx-auto overflow-hidden border border-slate-300 bg-white shadow-sm"
      style={{
        width: '11in',
        height: '8.5in',
        transform: `translate(${opts.offsetLeftMm}mm, ${opts.offsetTopMm}mm)`,
      }}
    >
      {/* Center vertical fold guide at 5.5in */}
      {opts.showPerforationGuides && (
        <div
          className="pointer-events-none absolute top-0 bottom-0 z-10 border-l border-dashed border-sky-400/70"
          style={{ left: '5.5in' }}
        />
      )}

      {cards.map((card, cardIdx) => {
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
            className="relative flex flex-col justify-between box-border text-slate-900"
            style={{
              width: '11in',
              height: '4.25in',
              borderBottom:
                cardIdx === 0 && opts.showPerforationGuides ? '1px dashed #94a3b8' : undefined,
            }}
          >
            {/* Main Scorecard Section (3.25in height) */}
            <div
              className="flex flex-col justify-between px-[0.22in] pt-[0.14in] pb-[0.08in]"
              style={{ height: '3.25in' }}
            >
              {/* Header */}
              <div className="flex items-baseline justify-between border-b border-slate-800 pb-1">
                <div className="flex items-baseline gap-2">
                  <span className="text-xs font-extrabold uppercase tracking-wide">
                    {bundle.event.name}
                  </span>
                  <span className="text-[10px] text-slate-600">
                    {selectedRound?.name} • {venue?.label || course?.name}
                  </span>
                </div>
                <div className="text-[10px] font-bold text-slate-800">
                  Group {g.groupNumber} • {g.teeTime} • Hole {g.startingHole}
                  {g.startingWave}
                </div>
              </div>

              {/* 18-hole grid aligned across 11in width (Front 9 on left of 5.5in fold, Back 9 on right) */}
              <table className="mt-1 w-full table-fixed border-collapse text-center text-[9.5px]">
                <thead>
                  <tr className="bg-slate-900 text-white">
                    <th className="w-[1.55in] border border-slate-700 px-1 py-0.5 text-left">
                      HOLE
                    </th>
                    {Array.from({ length: Math.min(9, holesCount) }, (_, i) => (
                      <th key={i} className="border border-slate-700 py-0.5">
                        {i + 1}
                      </th>
                    ))}
                    <th className="w-[0.42in] border border-slate-700 bg-slate-700 py-0.5">OUT</th>
                    {holesCount === 18 && (
                      <>
                        {Array.from({ length: 9 }, (_, i) => (
                          <th key={i + 9} className="border border-slate-700 py-0.5">
                            {i + 10}
                          </th>
                        ))}
                        <th className="w-[0.42in] border border-slate-700 bg-slate-700 py-0.5">
                          IN
                        </th>
                      </>
                    )}
                    <th className="w-[0.44in] border border-slate-700 py-0.5">TOT</th>
                    <th className="w-[0.44in] border border-slate-700 py-0.5">NET</th>
                  </tr>

                  {opts.showYardages && (
                    <tr className="bg-slate-50 text-[8.5px] text-slate-600">
                      <td className="border border-slate-300 px-1 py-0.5 text-left font-medium">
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

                  {opts.showPar && (
                    <tr className="bg-slate-100 font-semibold text-slate-800">
                      <td className="border border-slate-300 px-1 py-0.5 text-left">PAR</td>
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
                  )}

                  {opts.showStrokeIndex && (
                    <tr className="bg-white text-[8.5px] text-slate-500">
                      <td className="border border-slate-300 px-1 py-0.5 text-left">HANDICAP</td>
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
                    const ch = resolveEntryCourseHandicap(entry, bundle.event, pTee, holesCount);
                    const ph = calculatePlayingHandicap(ch, bundle.event.handicapAllowancePct);
                    const dots = allocateStrokeDots(ph, pTee?.strokeIndex ?? si, holesCount);
                    const fl = entry.flightId ? flightMap.get(entry.flightId)?.name : '';
                    const sub: string[] = [];
                    if (opts.showFlight && fl) sub.push(fl);
                    if (opts.showTeeName && pTee?.name) sub.push(pTee.name);
                    if (opts.showHandicapIndex && entry.handicapIndexSnapshot !== null) {
                      sub.push(`Idx ${entry.handicapIndexSnapshot.toFixed(1)}`);
                    }
                    if (opts.showCoursePlayingHcp) sub.push(`CH ${ch} / PH ${ph}`);

                    return (
                      <tr key={m.id} className={opts.mode === 'individual' ? 'h-12' : 'h-8'}>
                        <td className="truncate border border-slate-300 px-1 py-0.5 text-left">
                          <div className="truncate font-bold text-slate-900">
                            {entry.player?.lastName}, {entry.player?.firstName}
                          </div>
                          {sub.length > 0 && (
                            <div className="truncate text-[8px] text-slate-500">
                              {sub.join(' • ')}
                            </div>
                          )}
                        </td>
                        {Array.from({ length: Math.min(9, holesCount) }, (_, i) => (
                          <td key={i} className="border border-slate-300 align-top">
                            <div className="pr-0.5 pt-0.5 text-right text-[8px] font-bold leading-none text-emerald-700">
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
                              <td key={i + 9} className="border border-slate-300 align-top">
                                <div className="pr-0.5 pt-0.5 text-right text-[8px] font-bold leading-none text-emerald-700">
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
                        <td className="border border-slate-300 bg-emerald-50"></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>

              <div className="mt-auto text-[8px] text-slate-400">
                Form 405 Official Scorecard • {venue?.label || course?.name}
              </div>
            </div>

            {/* Bottom 1.0in Tear-Off Official Score / Marker Strip */}
            <div
              className="flex flex-col justify-between bg-slate-50/40 px-[0.22in] py-[0.08in]"
              style={{
                height: '1.0in',
                borderTop: opts.showPerforationGuides ? '1px dashed #64748b' : '1px solid #cbd5e1',
              }}
            >
              <div className="flex items-center justify-between text-[8.5px] font-bold uppercase text-slate-700">
                <span>
                  Official Tear-Off Score Strip —{' '}
                  {card.members
                    .map((m) => {
                      const en = entryMap.get(m.eventEntryId);
                      return en?.player ? `${en.player.lastName}, ${en.player.firstName}` : '';
                    })
                    .filter(Boolean)
                    .join(' / ')}
                </span>
                <span>
                  {selectedRound?.name} • Grp {g.groupNumber} • Hole {g.startingHole}
                  {g.startingWave}
                </span>
              </div>

              <table className="w-full table-fixed border-collapse text-center text-[8px]">
                <tbody>
                  <tr className="bg-slate-200/70 font-semibold text-slate-700">
                    <td className="w-[0.7in] border border-slate-400 px-1 text-left">HOLE</td>
                    {Array.from({ length: Math.min(9, holesCount) }, (_, i) => (
                      <td key={i} className="border border-slate-400">
                        {i + 1}
                      </td>
                    ))}
                    <td className="w-[0.35in] border border-slate-400">OUT</td>
                    {holesCount === 18 && (
                      <>
                        {Array.from({ length: 9 }, (_, i) => (
                          <td key={i + 9} className="border border-slate-400">
                            {i + 10}
                          </td>
                        ))}
                        <td className="w-[0.35in] border border-slate-400">IN</td>
                      </>
                    )}
                    <td className="w-[0.4in] border border-slate-400">TOT</td>
                  </tr>
                  <tr className="h-5 bg-white">
                    <td className="border border-slate-400 px-1 text-left font-bold">SCORE</td>
                    {Array.from({ length: Math.min(9, holesCount) }, (_, i) => (
                      <td key={i} className="border border-slate-400"></td>
                    ))}
                    <td className="border border-slate-400 bg-slate-50"></td>
                    {holesCount === 18 && (
                      <>
                        {Array.from({ length: 9 }, (_, i) => (
                          <td key={i + 9} className="border border-slate-400"></td>
                        ))}
                        <td className="border border-slate-400 bg-slate-50"></td>
                      </>
                    )}
                    <td className="border border-slate-400 bg-slate-100"></td>
                  </tr>
                </tbody>
              </table>

              {opts.showSignatures && (
                <div className="flex justify-between text-[8.5px] text-slate-600">
                  <span>Marker Signature: ____________________________________</span>
                  <span>Player / Attest Signature: ____________________________________</span>
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
};
