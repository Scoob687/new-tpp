import React, { useEffect, useRef, useState } from 'react';
import { EventBundle, FORMAT_DEFINITIONS, ScoreRecord } from '@shared/types';
import {
  allocateStrokeDots,
  calculatePlayingHandicap,
  formatCourseHandicap,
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
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedOk, setSavedOk] = useState(false);
  const [filterVenueId, setFilterVenueId] = useState<number | 'all'>('all');

  // Refs for rapid single-digit auto-advance keyboard navigation
  const inputRefs = useRef<Map<string, HTMLInputElement>>(new Map());
  // Tracks if user just typed '1' in a cell (to allow typing '10'..'19' cleanly)
  const pendingTenRef = useRef<string | null>(null);

  const selectedRound = bundle.rounds.find((r) => r.id === selectedRoundId) ?? bundle.rounds[0];
  const venueMap = new Map(bundle.venues.map((v) => [v.id, v]));
  const roundGroups = bundle.groups.filter((g) => g.roundId === selectedRound?.id);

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
      // Always compute CH & PH live from current index/override, tee slope/rating, and allowance
      const ch = resolveEntryCourseHandicap(entry, bundle.event, tee, holesCount);
      const ph = calculatePlayingHandicap(ch, bundle.event.handicapAllowancePct);

      const holesArr = existing?.holes
        ? [...existing.holes]
        : new Array<number | null>(holesCount).fill(null);
      const grossVal = sumHoles(holesArr, 0, holesCount) ?? existing?.grossTotal ?? null;

      initial[entry.id] = {
        roundId: selectedRound.id,
        eventEntryId: entry.id,
        eventVenueId: venueId,
        teeId: tee?.id ?? null,
        holes: holesArr,
        grossTotal: grossVal,
        courseHandicap: ch,
        playingHandicap: ph,
        netTotal: grossVal !== null ? grossVal - ph : null,
        status: existing?.status ?? 'ok',
      };
    }
    setDraftScores(initial);
    setDirty(false);
  }, [selectedRound?.id, bundle.scores, bundle.entries, filterVenueId]);

  const setHoleValue = (entryId: number, holeIdx: number, val: number | null) => {
    setDraftScores((prev) => {
      const cur = prev[entryId];
      if (!cur) return prev;
      const nextHoles = [...cur.holes];
      nextHoles[holeIdx] = val === null ? null : Math.max(1, Math.min(20, val));
      const gross = sumHoles(nextHoles, 0, nextHoles.length);
      const net = gross !== null ? gross - cur.playingHandicap : null;
      return {
        ...prev,
        [entryId]: { ...cur, holes: nextHoles, grossTotal: gross, netTotal: net },
      };
    });
    setDirty(true);
    setSavedOk(false);
  };

  const focusCell = (rowIdx: number, holeIdx: number) => {
    const ctx = orderedEntryContexts[rowIdx];
    if (!ctx) return;
    const key = `${ctx.entryId}-${holeIdx}`;
    const el = inputRefs.current.get(key);
    if (el) {
      el.focus();
      el.select();
    }
  };

  const advanceToNextHole = (rowIdx: number, holeIdx: number, holesCount: number) => {
    pendingTenRef.current = null;
    if (holeIdx + 1 < holesCount) {
      focusCell(rowIdx, holeIdx + 1);
    } else if (rowIdx + 1 < orderedEntryContexts.length) {
      focusCell(rowIdx + 1, 0);
    }
  };

  const handleHoleKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    rowIdx: number,
    entryId: number,
    holeIdx: number,
    holesCount: number,
    currentVal: number | null
  ) => {
    const cellKey = `${entryId}-${holeIdx}`;

    // Rapid digit entry: 2-9 immediately set & jump to next hole; 1 allows 10..19
    if (/^[0-9]$/.test(e.key) && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      const digit = Number(e.key);

      if (pendingTenRef.current === cellKey && currentVal === 1) {
        const twoDigit = 10 + digit;
        setHoleValue(entryId, holeIdx, twoDigit);
        advanceToNextHole(rowIdx, holeIdx, holesCount);
        return;
      }

      if (digit >= 2 && digit <= 9) {
        setHoleValue(entryId, holeIdx, digit);
        advanceToNextHole(rowIdx, holeIdx, holesCount);
        return;
      }

      if (digit === 1) {
        setHoleValue(entryId, holeIdx, 1);
        pendingTenRef.current = cellKey;
        return;
      }

      // digit === 0 when not following 1 -> ignore
      return;
    }

    if (e.key === 'Backspace' || e.key === 'Delete') {
      e.preventDefault();
      pendingTenRef.current = null;
      if (currentVal !== null) {
        setHoleValue(entryId, holeIdx, null);
      } else if (e.key === 'Backspace') {
        if (holeIdx > 0) {
          focusCell(rowIdx, holeIdx - 1);
        } else if (rowIdx > 0) {
          focusCell(rowIdx - 1, holesCount - 1);
        }
      }
      return;
    }

    if (e.key === 'ArrowRight' || e.key === 'Enter') {
      e.preventDefault();
      advanceToNextHole(rowIdx, holeIdx, holesCount);
      return;
    }
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      pendingTenRef.current = null;
      if (holeIdx > 0) focusCell(rowIdx, holeIdx - 1);
      else if (rowIdx > 0) focusCell(rowIdx - 1, holesCount - 1);
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      pendingTenRef.current = null;
      if (rowIdx + 1 < orderedEntryContexts.length) focusCell(rowIdx + 1, holeIdx);
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      pendingTenRef.current = null;
      if (rowIdx > 0) focusCell(rowIdx - 1, holeIdx);
      return;
    }
  };

  const handleSaveAll = async () => {
    if (!selectedRound) return;
    setSaving(true);
    try {
      await api.saveScores(selectedRound.id, Object.values(draftScores));
      await onRefresh();
      setDirty(false);
      setSavedOk(true);
      setTimeout(() => setSavedOk(false), 2500);
    } finally {
      setSaving(false);
    }
  };

  const fmtDef = FORMAT_DEFINITIONS.find((f) => f.id === bundle.event.primaryFormat);

  const renderHoleInput = (
    rowIdx: number,
    entryId: number,
    holeIdx: number,
    holesCount: number,
    val: number | null,
    par: number
  ) => {
    const diff = val !== null ? val - par : 0;
    const key = `${entryId}-${holeIdx}`;
    return (
      <td key={holeIdx} className="border border-slate-200 p-0.5">
        <input
          ref={(el) => {
            if (el) inputRefs.current.set(key, el);
            else inputRefs.current.delete(key);
          }}
          type="text"
          inputMode="numeric"
          value={val ?? ''}
          onChange={() => {
            // Handled in onKeyDown for instant auto-advance
          }}
          onFocus={(e) => {
            pendingTenRef.current = null;
            e.target.select();
          }}
          onKeyDown={(e) =>
            handleHoleKeyDown(e, rowIdx, entryId, holeIdx, holesCount, val)
          }
          className={`w-9 rounded py-1 text-center font-mono text-xs font-bold focus:bg-emerald-100 focus:ring-2 focus:ring-emerald-600 focus:outline-none ${
            val !== null && diff <= -1
              ? 'bg-amber-50 text-rose-700'
              : val !== null && diff >= 2
              ? 'text-slate-500'
              : 'text-slate-900'
          }`}
        />
      </td>
    );
  };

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
            <strong>Rapid Entry:</strong> Type <kbd className="rounded bg-slate-100 px-1">2–9</kbd> to
            auto-jump to the next hole (e.g. <kbd className="rounded bg-slate-100 px-1">445</kbd>). Type{' '}
            <kbd className="rounded bg-slate-100 px-1">1</kbd> then second digit for 10+ (or{' '}
            <kbd className="rounded bg-slate-100 px-1">Tab</kbd> for a 1). Format:{' '}
            <strong>{fmtDef?.label}</strong>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {dirty && (
            <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
              Unsaved changes
            </span>
          )}
          {savedOk && (
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
              <CheckCircle2 className="h-4 w-4" /> Scores Saved!
            </span>
          )}
          <button
            onClick={handleSaveAll}
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
          >
            <Save className="h-4 w-4" /> {saving ? 'Saving...' : 'Save Changes'}
          </button>
        </div>
      </div>

      {/* Scorecards Grid */}
      <div className="space-y-3">
        {orderedEntryContexts.map((ctx, rowIdx) => {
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
                    CH: <strong>{formatCourseHandicap(draft.playingHandicap)}</strong>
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
                      setDirty(true);
                    }}
                    className="rounded border border-slate-300 px-2 py-0.5 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
                  >
                    Fill Par
                  </button>
                  <select
                    value={draft.status}
                    onChange={(e) => {
                      setDraftScores((prev) => ({
                        ...prev,
                        [entry.id]: {
                          ...prev[entry.id],
                          status: e.target.value as ScoreRecord['status'],
                        },
                      }));
                      setDirty(true);
                    }}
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
                            {dots[i] > 0
                              ? '•'.repeat(dots[i])
                              : dots[i] < 0
                              ? `+${Math.abs(dots[i])}`
                              : ''}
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
                        {draft.playingHandicap < 0
                          ? `+${Math.abs(draft.playingHandicap)}`
                          : `-${draft.playingHandicap}`}
                      </td>
                    </tr>

                    <tr>
                      <td className="border border-slate-200 px-2 py-1 text-left font-bold text-slate-800">
                        Score
                      </td>
                      {Array.from({ length: Math.min(9, holesCount) }, (_, i) =>
                        renderHoleInput(rowIdx, entry.id, i, holesCount, draft.holes[i], pars[i] ?? 4)
                      )}
                      <td className="border border-slate-200 bg-slate-100 px-2 py-1 font-mono font-bold">
                        {frontSum ?? '—'}
                      </td>
                      {holesCount === 18 && (
                        <>
                          {Array.from({ length: 9 }, (_, i) =>
                            renderHoleInput(
                              rowIdx,
                              entry.id,
                              i + 9,
                              holesCount,
                              draft.holes[i + 9],
                              pars[i + 9] ?? 4
                            )
                          )}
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
