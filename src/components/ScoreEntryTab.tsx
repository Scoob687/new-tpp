import React, { useEffect, useState } from 'react';
import { EventBundle, FORMAT_DEFINITIONS, ScoreRecord } from '@shared/types';
import {
  allocateStrokeDots,
  calculatePlayingHandicap,
  resolveEntryCourseHandicap,
  sumHoles,
} from '@shared/golfEngine';
import { api } from '../api';
import { Save, CheckCircle2 } from 'lucide-react';

interface ScoreEntryTabProps {
  bundle: EventBundle;
  onRefresh: () => Promise<void>;
}

export const ScoreEntryTab: React.FC<ScoreEntryTabProps> = ({ bundle, onRefresh }) => {
  const [selectedRoundId, setSelectedRoundId] = useState<number>(bundle.rounds[0]?.id ?? 0);
  const [draftScores, setDraftScores] = useState<Record<number, Omit<ScoreRecord, 'id'>>>({});
  const [saving, setSaving] = useState(false);
  const [savedOk, setSavedOk] = useState(false);
  const [filterVenueId, setFilterVenueId] = useState<number | 'all'>('all');

  const selectedRound = bundle.rounds.find((r) => r.id === selectedRoundId) ?? bundle.rounds[0];
  const venueMap = new Map(bundle.venues.map((v) => [v.id, v]));
  const roundGroups = bundle.groups.filter((g) => g.roundId === selectedRound?.id);

  // Build ordered list of entries for this round (by pairing group if present, else alphabetical)
  const orderedEntryContexts = React.useMemo(() => {
    if (!selectedRound) return [];
    const entryMap = new Map(bundle.entries.map((e) => [e.id, e]));
    const seen = new Set<number>();
    const list: {
      entryId: number;
      groupLabel: string;
      venueId: number | null;
      teeId: number | null;
    }[] = [];

    for (const g of roundGroups) {
      for (const m of g.members) {
        if (seen.has(m.eventEntryId)) continue;
        seen.add(m.eventEntryId);
        list.push({
          entryId: m.eventEntryId,
          groupLabel: `Grp ${g.groupNumber} • ${g.teeTime} (Hole ${g.startingHole}${g.startingWave})`,
          venueId: g.eventVenueId ?? selectedRound.defaultVenueId ?? bundle.venues[0]?.id ?? null,
          teeId: m.teeId ?? entryMap.get(m.eventEntryId)?.defaultTeeId ?? null,
        });
      }
    }

    for (const e of bundle.entries) {
      if (seen.has(e.id)) continue;
      list.push({
        entryId: e.id,
        groupLabel: 'Unpaired',
        venueId: selectedRound.defaultVenueId ?? bundle.venues[0]?.id ?? null,
        teeId: e.defaultTeeId ?? null,
      });
    }

    return list.filter((item) => filterVenueId === 'all' || item.venueId === filterVenueId);
  }, [bundle.entries, bundle.venues, roundGroups, selectedRound, filterVenueId]);

  useEffect(() => {
    if (!selectedRound) return;
    const initial: Record<number, Omit<ScoreRecord, 'id'>> = {};
    for (const ctx of orderedEntryContexts) {
      const entry = bundle.entries.find((e) => e.id === ctx.entryId);
      if (!entry) continue;
      const existing = bundle.scores.find(
        (s) => s.roundId === selectedRound.id && s.eventEntryId === entry.id
      );
      const venueId = existing?.eventVenueId ?? ctx.venueId;
      const venue = venueId ? venueMap.get(venueId) : undefined;
      const course = venue?.course;
      const holesCount: 9 | 18 = course?.holesCount ?? 18;
      const tee =
        course?.tees.find((t) => t.id === (existing?.teeId ?? ctx.teeId)) ??
        course?.tees.find((t) => t.gender === (entry.player?.gender ?? 'M')) ??
        course?.tees[0];
      const ch = existing?.courseHandicap ?? resolveEntryCourseHandicap(entry, bundle.event, tee, holesCount);
      const ph =
        existing?.playingHandicap ??
        calculatePlayingHandicap(ch, bundle.event.handicapAllowancePct);

      initial[entry.id] = {
        roundId: selectedRound.id,
        eventEntryId: entry.id,
        eventVenueId: venueId,
        teeId: tee?.id ?? null,
        holes: existing?.holes ? [...existing.holes] : new Array<number | null>(holesCount).fill(null),
        grossTotal: existing?.grossTotal ?? null,
        courseHandicap: ch,
        playingHandicap: ph,
        netTotal: existing?.netTotal ?? null,
        status: existing?.status ?? 'ok',
      };
    }
    setDraftScores(initial);
  }, [selectedRound?.id, bundle.scores, bundle.entries, filterVenueId]);

  const updateHole = (entryId: number, holeIdx: number, raw: string) => {
    setDraftScores((prev) => {
      const cur = prev[entryId];
      if (!cur) return prev;
      const nextHoles = [...cur.holes];
      nextHoles[holeIdx] = raw === '' ? null : Math.max(1, Math.min(20, Number(raw)));
      const gross = sumHoles(nextHoles, 0, nextHoles.length);
      const net = gross !== null ? gross - cur.playingHandicap : null;
      return {
        ...prev,
        [entryId]: { ...cur, holes: nextHoles, grossTotal: gross, netTotal: net },
      };
    });
  };

  const handleSaveAll = async () => {
    if (!selectedRound) return;
    setSaving(true);
    try {
      await api.saveScores(selectedRound.id, Object.values(draftScores));
      await onRefresh();
      setSavedOk(true);
      setTimeout(() => setSavedOk(false), 2000);
    } finally {
      setSaving(false);
    }
  };

  const fmtDef = FORMAT_DEFINITIONS.find((f) => f.id === bundle.event.primaryFormat);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <label className="block text-[11px] font-semibold uppercase text-slate-500">Round</label>
            <select
              value={selectedRound?.id ?? ''}
              onChange={(e) => setSelectedRoundId(Number(e.target.value))}
              className="mt-0.5 rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-semibold"
            >
              {bundle.rounds.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>
          {bundle.venues.length > 1 && (
            <div>
              <label className="block text-[11px] font-semibold uppercase text-slate-500">
                Filter by Venue
              </label>
              <select
                value={filterVenueId}
                onChange={(e) =>
                  setFilterVenueId(e.target.value === 'all' ? 'all' : Number(e.target.value))
                }
                className="mt-0.5 rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              >
                <option value="all">All Venues</option>
                {bundle.venues.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="pt-4 text-xs text-slate-500">
            Format: <strong>{fmtDef?.label}</strong> • Use <kbd className="rounded bg-slate-100 px-1.5 py-0.5">Tab</kbd> to advance holes quickly
          </div>
        </div>

        <div className="flex items-center gap-3">
          {savedOk && (
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
              <CheckCircle2 className="h-4 w-4" /> Scores Saved
            </span>
          )}
          <button
            onClick={handleSaveAll}
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
          >
            <Save className="h-4 w-4" /> {saving ? 'Saving...' : 'Save All Scores'}
          </button>
        </div>
      </div>

      {/* Scorecards Grid */}
      <div className="space-y-3">
        {orderedEntryContexts.map((ctx) => {
          const entry = bundle.entries.find((e) => e.id === ctx.entryId);
          const draft = draftScores[ctx.entryId];
          if (!entry || !draft) return null;

          const venue = draft.eventVenueId ? venueMap.get(draft.eventVenueId) : bundle.venues[0];
          const course = venue?.course;
          const holesCount: 9 | 18 = course?.holesCount ?? 18;
          const tee = course?.tees.find((t) => t.id === draft.teeId) ?? course?.tees[0];
          const pars = tee?.pars ?? new Array(18).fill(4);
          const si = tee?.strokeIndex ?? Array.from({ length: 18 }, (_, i) => i + 1);
          const dots = allocateStrokeDots(draft.playingHandicap, si, holesCount);

          const frontSum = sumHoles(draft.holes, 0, Math.min(9, holesCount));
          const backSum = holesCount === 18 ? sumHoles(draft.holes, 9, 18) : null;

          return (
            <div
              key={entry.id}
              className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm"
            >
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-bold text-slate-900">
                    {entry.player?.lastName}, {entry.player?.firstName}
                  </span>
                  <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                    {ctx.groupLabel}
                  </span>
                  <span className="rounded bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                    {venue?.label || course?.name || 'Course'} • {tee?.name || 'Default Tee'}
                  </span>
                  <span className="text-xs text-slate-600">
                    CH: <strong>{draft.courseHandicap}</strong> • PH:{' '}
                    <strong>{draft.playingHandicap}</strong>
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const filled = pars.slice(0, holesCount);
                      const gross = sumHoles(filled, 0, holesCount);
                      setDraftScores((prev) => ({
                        ...prev,
                        [entry.id]: {
                          ...prev[entry.id],
                          holes: filled,
                          grossTotal: gross,
                          netTotal: gross !== null ? gross - draft.playingHandicap : null,
                        },
                      }));
                    }}
                    className="rounded border border-slate-300 px-2 py-0.5 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
                  >
                    Fill Par
                  </button>
                  <select
                    value={draft.status}
                    onChange={(e) =>
                      setDraftScores((prev) => ({
                        ...prev,
                        [entry.id]: {
                          ...prev[entry.id],
                          status: e.target.value as ScoreRecord['status'],
                        },
                      }))
                    }
                    className="rounded border border-slate-300 px-2 py-0.5 text-xs"
                  >
                    <option value="ok">OK</option>
                    <option value="WD">WD</option>
                    <option value="DQ">DQ</option>
                    <option value="NS">NS</option>
                  </select>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-center text-xs">
                  <thead>
                    <tr className="bg-slate-100 text-slate-600">
                      <th className="border border-slate-200 px-2 py-1 text-left">Hole</th>
                      {Array.from({ length: Math.min(9, holesCount) }, (_, i) => (
                        <th key={i} className="border border-slate-200 px-1 py-1">
                          {i + 1}
                        </th>
                      ))}
                      <th className="border border-slate-200 bg-slate-200 px-2 py-1 font-bold">
                        OUT
                      </th>
                      {holesCount === 18 && (
                        <>
                          {Array.from({ length: 9 }, (_, i) => (
                            <th key={i + 9} className="border border-slate-200 px-1 py-1">
                              {i + 10}
                            </th>
                          ))}
                          <th className="border border-slate-200 bg-slate-200 px-2 py-1 font-bold">
                            IN
                          </th>
                        </>
                      )}
                      <th className="border border-slate-200 bg-slate-800 px-2 py-1 font-bold text-white">
                        GROSS
                      </th>
                      <th className="border border-slate-200 bg-emerald-800 px-2 py-1 font-bold text-white">
                        NET
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="bg-slate-50/60 text-[11px] text-slate-500">
                      <td className="border border-slate-200 px-2 py-0.5 text-left font-medium">
                        Par / Dots
                      </td>
                      {Array.from({ length: Math.min(9, holesCount) }, (_, i) => (
                        <td key={i} className="border border-slate-200 px-1 py-0.5">
                          <div>{pars[i]}</div>
                          <div className="h-3 text-[10px] leading-none text-emerald-700">
                            {dots[i] > 0 ? '•'.repeat(dots[i]) : dots[i] < 0 ? `+${Math.abs(dots[i])}` : ''}
                          </div>
                        </td>
                      ))}
                      <td className="border border-slate-200 bg-slate-100 px-1 py-0.5 font-semibold">
                        {pars.slice(0, Math.min(9, holesCount)).reduce((a, b) => a + b, 0)}
                      </td>
                      {holesCount === 18 && (
                        <>
                          {Array.from({ length: 9 }, (_, i) => (
                            <td key={i + 9} className="border border-slate-200 px-1 py-0.5">
                              <div>{pars[i + 9]}</div>
                              <div className="h-3 text-[10px] leading-none text-emerald-700">
                                {dots[i + 9] > 0
                                  ? '•'.repeat(dots[i + 9])
                                  : dots[i + 9] < 0
                                  ? `+${Math.abs(dots[i + 9])}`
                                  : ''}
                              </div>
                            </td>
                          ))}
                          <td className="border border-slate-200 bg-slate-100 px-1 py-0.5 font-semibold">
                            {pars.slice(9, 18).reduce((a, b) => a + b, 0)}
                          </td>
                        </>
                      )}
                      <td className="border border-slate-200 bg-slate-100 px-2 py-0.5 font-semibold">
                        {tee?.parTotal ?? 72}
                      </td>
                      <td className="border border-slate-200 bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-800">
                        -{draft.playingHandicap}
                      </td>
                    </tr>

                    <tr>
                      <td className="border border-slate-200 px-2 py-1 text-left font-bold text-slate-800">
                        Score
                      </td>
                      {Array.from({ length: Math.min(9, holesCount) }, (_, i) => {
                        const val = draft.holes[i];
                        const diff = val !== null ? val - (pars[i] ?? 4) : 0;
                        return (
                          <td key={i} className="border border-slate-200 p-0.5">
                            <input
                              type="number"
                              min={1}
                              max={20}
                              value={val ?? ''}
                              onChange={(e) => updateHole(entry.id, i, e.target.value)}
                              className={`w-9 rounded py-1 text-center font-mono text-xs font-bold focus:bg-emerald-50 focus:outline-none ${
                                val !== null && diff <= -1
                                  ? 'bg-amber-50 text-rose-700'
                                  : val !== null && diff >= 2
                                  ? 'text-slate-500'
                                  : 'text-slate-900'
                              }`}
                            />
                          </td>
                        );
                      })}
                      <td className="border border-slate-200 bg-slate-100 px-2 py-1 font-mono font-bold">
                        {frontSum ?? '—'}
                      </td>
                      {holesCount === 18 && (
                        <>
                          {Array.from({ length: 9 }, (_, i) => {
                            const val = draft.holes[i + 9];
                            const diff = val !== null ? val - (pars[i + 9] ?? 4) : 0;
                            return (
                              <td key={i + 9} className="border border-slate-200 p-0.5">
                                <input
                                  type="number"
                                  min={1}
                                  max={20}
                                  value={val ?? ''}
                                  onChange={(e) => updateHole(entry.id, i + 9, e.target.value)}
                                  className={`w-9 rounded py-1 text-center font-mono text-xs font-bold focus:bg-emerald-50 focus:outline-none ${
                                    val !== null && diff <= -1
                                      ? 'bg-amber-50 text-rose-700'
                                      : val !== null && diff >= 2
                                      ? 'text-slate-500'
                                      : 'text-slate-900'
                                  }`}
                                />
                              </td>
                            );
                          })}
                          <td className="border border-slate-200 bg-slate-100 px-2 py-1 font-mono font-bold">
                            {backSum ?? '—'}
                          </td>
                        </>
                      )}
                      <td className="border border-slate-200 bg-slate-900 px-2 py-1 font-mono font-bold text-white">
                        {draft.grossTotal ?? '—'}
                      </td>
                      <td className="border border-slate-200 bg-emerald-700 px-2 py-1 font-mono font-bold text-white">
                        {draft.netTotal ?? '—'}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
