import React, { useMemo, useState } from 'react';
import { EventBundle, FORMAT_DEFINITIONS } from '@shared/types';
import {
  buildIndividualLeaderboard,
  buildTeamLeaderboard,
  calculateEventPayouts,
  calculateSkins,
  formatCourseHandicap,
  formatHandicapIndex,
} from '@shared/golfEngine';
import { Trophy, Award, DollarSign } from 'lucide-react';

interface LeaderboardTabProps {
  bundle: EventBundle;
}

function formatToPar(val: number | null): string {
  if (val === null) return '—';
  if (val === 0) return 'E';
  return val > 0 ? `+${val}` : `${val}`;
}

export const LeaderboardTab: React.FC<LeaderboardTabProps> = ({ bundle }) => {
  const fmtDef = FORMAT_DEFINITIONS.find((f) => f.id === bundle.event.primaryFormat);
  const [subTab, setSubTab] = useState<'standings' | 'skins' | 'payouts'>('standings');
  const [sortMode, setSortMode] = useState<'net' | 'gross'>('net');
  const [selectedFlightId, setSelectedFlightId] = useState<number | 'all'>('all');

  const individualLb = useMemo(() => buildIndividualLeaderboard(bundle), [bundle]);
  const teamLb = useMemo(
    () => (fmtDef?.isTeamFormat ? buildTeamLeaderboard(bundle) : []),
    [bundle, fmtDef?.isTeamFormat]
  );
  const grossSkins = useMemo(
    () => (bundle.event.skinsGrossEnabled ? calculateSkins(bundle, 'gross') : []),
    [bundle]
  );
  const netSkins = useMemo(
    () => (bundle.event.skinsNetEnabled ? calculateSkins(bundle, 'net') : []),
    [bundle]
  );
  const payouts = useMemo(
    () => (bundle.event.payoutEnabled ? calculateEventPayouts(bundle, individualLb) : null),
    [bundle, individualLb]
  );

  const filteredInd = useMemo(() => {
    const base =
      selectedFlightId === 'all'
        ? individualLb
        : individualLb.filter((r) => r.flightId === selectedFlightId);

    return [...base].sort((a, b) => {
      if (bundle.event.primaryFormat === 'stableford') {
        return (b.totalPoints ?? -999) - (a.totalPoints ?? -999);
      }
      if (bundle.event.primaryFormat === 'quota') {
        return (b.totalQuotaDelta ?? -999) - (a.totalQuotaDelta ?? -999);
      }
      const av = sortMode === 'gross' ? a.totalGross : a.totalNet;
      const bv = sortMode === 'gross' ? b.totalGross : b.totalNet;
      if (av === null && bv === null) return 0;
      if (av === null) return 1;
      if (bv === null) return -1;
      return av - bv;
    });
  }, [individualLb, selectedFlightId, sortMode, bundle.event.primaryFormat]);

  return (
    <div className="space-y-5">
      {/* Top Sub-Tab Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm">
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => setSubTab('standings')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-sm font-semibold ${
              subTab === 'standings'
                ? 'bg-emerald-700 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <Trophy className="h-4 w-4" /> Leaderboard
          </button>
          {(bundle.event.skinsGrossEnabled || bundle.event.skinsNetEnabled) && (
            <button
              onClick={() => setSubTab('skins')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-sm font-semibold ${
                subTab === 'skins'
                  ? 'bg-emerald-700 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <Award className="h-4 w-4" /> Gross &amp; Net Skins
            </button>
          )}
          {bundle.event.payoutEnabled && (
            <button
              onClick={() => setSubTab('payouts')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-sm font-semibold ${
                subTab === 'payouts'
                  ? 'bg-emerald-700 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <DollarSign className="h-4 w-4" /> Purse &amp; Payouts
            </button>
          )}
        </div>

        {subTab === 'standings' && (
          <div className="flex flex-wrap items-center gap-2">
            {bundle.flights.length > 0 && (
              <select
                value={selectedFlightId}
                onChange={(e) =>
                  setSelectedFlightId(e.target.value === 'all' ? 'all' : Number(e.target.value))
                }
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold"
              >
                <option value="all">All Flights</option>
                {bundle.flights.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            )}
            <div className="flex rounded-lg border border-slate-300 p-0.5 text-xs">
              <button
                onClick={() => setSortMode('net')}
                className={`rounded-md px-3 py-1 font-semibold ${
                  sortMode === 'net' ? 'bg-slate-900 text-white' : 'text-slate-600'
                }`}
              >
                Sort by Net
              </button>
              <button
                onClick={() => setSortMode('gross')}
                className={`rounded-md px-3 py-1 font-semibold ${
                  sortMode === 'gross' ? 'bg-slate-900 text-white' : 'text-slate-600'
                }`}
              >
                Sort by Gross
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Standings View */}
      {subTab === 'standings' && (
        <div className="space-y-6">
          {fmtDef?.isTeamFormat && teamLb.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
              <div className="border-b border-slate-200 px-4 py-3">
                <h3 className="text-sm font-bold uppercase text-slate-800">
                  Team Standings ({fmtDef.label})
                </h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5">Net Pos</th>
                      <th className="px-4 py-2.5">Gross Pos</th>
                      <th className="px-4 py-2.5">Team</th>
                      <th className="px-4 py-2.5">Flight</th>
                      <th className="px-4 py-2.5 text-right">Gross</th>
                      <th className="px-4 py-2.5 text-right">Net</th>
                      <th className="px-4 py-2.5 text-right">Net +/-</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {teamLb.map((t) => (
                      <tr key={t.teamId} className="hover:bg-slate-50">
                        <td className="px-4 py-2.5 font-bold text-emerald-700">{t.netRank}</td>
                        <td className="px-4 py-2.5 font-semibold text-slate-700">{t.grossRank}</td>
                        <td className="px-4 py-2.5">
                          <div className="font-semibold text-slate-900">{t.teamName}</div>
                          <div className="text-xs text-slate-500">{t.memberNames.join(' • ')}</div>
                        </td>
                        <td className="px-4 py-2.5 text-xs text-slate-600">{t.flightName}</td>
                        <td className="px-4 py-2.5 text-right font-mono font-semibold">
                          {t.totalGross ?? '—'}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono font-bold text-emerald-800">
                          {t.totalNet ?? '—'}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono font-semibold">
                          {formatToPar(t.netToPar)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">{sortMode === 'net' ? 'Net Pos' : 'Gross Pos'}</th>
                    <th className="px-4 py-3">Player</th>
                    <th className="px-4 py-3">Flight</th>
                    <th className="px-4 py-3 text-right">Idx</th>
                    {bundle.rounds.map((r) => (
                      <th key={r.id} className="px-3 py-3 text-right">
                        Rd {r.roundNumber} (G/N)
                      </th>
                    ))}
                    <th className="px-4 py-3 text-right">Gross</th>
                    <th className="px-4 py-3 text-right">Net</th>
                    <th className="px-4 py-3 text-right">
                      {bundle.event.primaryFormat === 'stableford'
                        ? 'Points'
                        : bundle.event.primaryFormat === 'quota'
                        ? 'Quota +/-'
                        : 'To Par'}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredInd.map((r) => (
                    <tr key={r.entryId} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 font-bold text-emerald-800">
                        {sortMode === 'net' ? r.netRank : r.grossRank}
                      </td>
                      <td className="px-4 py-2.5 font-semibold text-slate-900">
                        {r.playerName}
                        {r.isDisqualifiedOrWithdrawn && (
                          <span className="ml-2 rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700">
                            WD/DQ
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-xs text-slate-600">{r.flightName}</td>
                      <td className="px-4 py-2.5 text-right font-mono text-xs text-slate-600">
                        {formatHandicapIndex(r.handicapIndex)}
                      </td>
                      {r.roundDetails.map((rd) => (
                        <td key={rd.roundId} className="px-3 py-2.5 text-right font-mono text-xs">
                          <span className="font-semibold text-slate-800">{rd.gross ?? '—'}</span>
                          <span className="text-slate-400"> / </span>
                          <span className="font-bold text-emerald-700">{rd.net ?? '—'}</span>
                          <div className="text-[10px] text-slate-400">
                            {rd.venueLabel} (CH {formatCourseHandicap(rd.playingHandicap)})
                          </div>
                        </td>
                      ))}
                      <td className="px-4 py-2.5 text-right font-mono font-semibold">
                        {r.totalGross ?? '—'}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono font-bold text-emerald-800">
                        {r.totalNet ?? '—'}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono font-semibold">
                        {bundle.event.primaryFormat === 'stableford'
                          ? r.totalPoints ?? '—'
                          : bundle.event.primaryFormat === 'quota'
                          ? formatToPar(r.totalQuotaDelta)
                          : formatToPar(sortMode === 'net' ? r.netToPar : r.grossToPar)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Skins View */}
      {subTab === 'skins' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {[...grossSkins, ...netSkins].map((sk, idx) => (
            <div key={idx} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-2.5">
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    {sk.kind === 'gross' ? 'Gross Skins' : 'Net Skins'} — {sk.scopeLabel}
                  </h3>
                  <p className="text-xs text-slate-500">
                    Pot: <strong>${sk.pot.toFixed(2)}</strong> • Total Skins Won:{' '}
                    <strong>{sk.totalSkinsWon}</strong> • Value/Skin:{' '}
                    <strong>${sk.valuePerSkin.toFixed(2)}</strong> (rounded down to $0.50)
                    {sk.kind === 'net' && bundle.event.skinsNetMaxHandicap !== null && (
                      <span>
                        {' '}
                        • Max Hcp Cap: <strong>{bundle.event.skinsNetMaxHandicap}</strong>
                      </span>
                    )}
                  </p>
                </div>
              </div>

              {sk.holeWinners.length === 0 ? (
                <p className="py-6 text-center text-sm text-slate-500">
                  No skins won yet (enter hole-by-hole scores to compute skins).
                </p>
              ) : (
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    {sk.playerTotals.map((pt) => (
                      <div
                        key={pt.entryId}
                        className="flex items-center justify-between rounded-lg bg-emerald-50/70 px-3 py-2 text-sm"
                      >
                        <div>
                          <span className="font-bold text-slate-900">{pt.playerName}</span>
                          <span className="ml-2 text-xs text-slate-600">
                            ({pt.skinsCount} {pt.skinsCount === 1 ? 'skin' : 'skins'} — Holes:{' '}
                            {pt.holesWon.join(', ')})
                          </span>
                        </div>
                        <span className="font-mono font-bold text-emerald-800">
                          ${pt.payout.toFixed(2)}
                        </span>
                      </div>
                    ))}
                  </div>

                  <div className="border-t border-slate-100 pt-2">
                    <h4 className="mb-1.5 text-xs font-bold uppercase text-slate-500">
                      Hole-by-Hole Skin Winners
                    </h4>
                    <div className="grid grid-cols-2 gap-1.5 text-xs">
                      {sk.holeWinners.map((hw, i) => (
                        <div
                          key={i}
                          className="flex items-center justify-between rounded border border-slate-200 px-2.5 py-1.5"
                        >
                          <span>
                            Rd {hw.roundNumber} • <strong>#{hw.holeNumber}</strong> (Par {hw.par}) —{' '}
                            {hw.playerName}
                          </span>
                          <span className="font-mono font-semibold text-emerald-700">
                            {hw.winningScore} ({hw.skinsCount}x)
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Payouts View */}
      {subTab === 'payouts' && payouts && (
        <div className="space-y-6">
          <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-sm text-amber-950">
            Total Event Purse: <strong>${payouts.totalPurse.toLocaleString()}</strong> • Gross/Net
            Split: <strong>{bundle.event.payoutConfig.grossPct}%</strong> /{' '}
            <strong>{bundle.event.payoutConfig.netPct}%</strong> •{' '}
            <span className="text-xs">
              No double-dipping (players earn highest side; Gross wins ties). All payouts rounded down to nearest $0.50.
            </span>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {payouts.flights.map((fb) => (
              <div
                key={fb.flightId ?? 'all'}
                className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
              >
                <div className="mb-3 border-b border-slate-100 pb-2">
                  <div className="flex items-center justify-between">
                    <h3 className="text-base font-bold text-slate-900">{fb.flightName}</h3>
                    <span className="font-mono text-sm font-bold text-emerald-800">
                      ${fb.flightPurse.toFixed(2)}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500">
                    {fb.playerCount} players • Paying {fb.payFieldPct}% ({fb.paidSpots}{' '}
                    {fb.paidSpots === 1 ? 'spot' : 'spots'}) • Gross ${fb.grossPurse.toFixed(0)} / Net $
                    {fb.netPurse.toFixed(0)}
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <h4 className="mb-1.5 text-xs font-bold uppercase text-slate-600">Gross Purse</h4>
                    {fb.grossAwards.length === 0 ? (
                      <p className="text-xs text-slate-400">No scores entered yet.</p>
                    ) : (
                      <div className="space-y-1 text-xs">
                        {fb.grossAwards.map((a, i) => (
                          <div
                            key={i}
                            className="flex items-center justify-between rounded bg-slate-50 px-2.5 py-1.5"
                          >
                            <span>
                              <strong>{a.positionLabel}</strong>. {a.playerName} ({a.score})
                            </span>
                            <span className="font-mono font-bold text-slate-900">
                              ${a.amount.toFixed(2)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                  <div>
                    <h4 className="mb-1.5 text-xs font-bold uppercase text-slate-600">Net Purse</h4>
                    {fb.netAwards.length === 0 ? (
                      <p className="text-xs text-slate-400">No scores entered yet.</p>
                    ) : (
                      <div className="space-y-1 text-xs">
                        {fb.netAwards.map((a, i) => (
                          <div
                            key={i}
                            className="flex items-center justify-between rounded bg-emerald-50/70 px-2.5 py-1.5"
                          >
                            <span>
                              <strong>{a.positionLabel}</strong>. {a.playerName} ({a.score})
                            </span>
                            <span className="font-mono font-bold text-emerald-800">
                              ${a.amount.toFixed(2)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>

          {payouts.playerCombinedPayouts.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
              <div className="border-b border-slate-200 px-4 py-3">
                <h3 className="text-sm font-bold uppercase text-slate-800">
                  Combined Player Payout Sheet (Purse + Skins)
                </h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5">Player</th>
                      <th className="px-4 py-2.5">Flight</th>
                      <th className="px-4 py-2.5 text-right">Gross</th>
                      <th className="px-4 py-2.5 text-right">Net</th>
                      <th className="px-4 py-2.5 text-right">Gross Skins</th>
                      <th className="px-4 py-2.5 text-right">Net Skins</th>
                      <th className="px-4 py-2.5 text-right">Total Payout</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {payouts.playerCombinedPayouts.map((p) => (
                      <tr key={p.entryId}>
                        <td className="px-4 py-2.5 font-semibold text-slate-900">{p.playerName}</td>
                        <td className="px-4 py-2.5 text-xs text-slate-600">{p.flightName}</td>
                        <td className="px-4 py-2.5 text-right font-mono">${p.grossAmount.toFixed(2)}</td>
                        <td className="px-4 py-2.5 text-right font-mono">${p.netAmount.toFixed(2)}</td>
                        <td className="px-4 py-2.5 text-right font-mono">${p.grossSkinsAmount.toFixed(2)}</td>
                        <td className="px-4 py-2.5 text-right font-mono">${p.netSkinsAmount.toFixed(2)}</td>
                        <td className="px-4 py-2.5 text-right font-mono font-bold text-emerald-800">
                          ${p.totalAmount.toFixed(2)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
