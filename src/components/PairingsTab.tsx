import React, { useEffect, useState } from 'react';
import { EventBundle, PairingGroup } from '@shared/types';
import { api } from '../api';
import { Wand2, Plus, Trash2, Save, ArrowLeftRight } from 'lucide-react';

interface PairingsTabProps {
  bundle: EventBundle;
  onRefresh: () => Promise<void>;
}

function addMinutesToTime(hhmm: string, mins: number): string {
  const [hStr, mStr] = hhmm.split(':');
  const total = (Number(hStr) || 8) * 60 + (Number(mStr) || 0) + mins;
  const h = Math.floor(total / 60) % 24;
  const m = total % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export const PairingsTab: React.FC<PairingsTabProps> = ({ bundle, onRefresh }) => {
  const [selectedRoundId, setSelectedRoundId] = useState<number>(bundle.rounds[0]?.id ?? 0);
  const [groupSize, setGroupSize] = useState<2 | 3 | 4>(4);
  const [pairMode, setPairMode] = useState<'handicap' | 'flight' | 'balanced' | 'random'>('handicap');
  const [localGroups, setLocalGroups] = useState<PairingGroup[]>([]);
  const [swapPick, setSwapPick] = useState<{ groupIdx: number; memberIdx: number } | null>(null);
  const [saving, setSaving] = useState(false);

  const selectedRound = bundle.rounds.find((r) => r.id === selectedRoundId) ?? bundle.rounds[0];

  useEffect(() => {
    if (!selectedRound) return;
    setLocalGroups(
      bundle.groups
        .filter((g) => g.roundId === selectedRound.id)
        .map((g) => ({ ...g, members: [...g.members] }))
    );
    setSwapPick(null);
  }, [bundle.groups, selectedRound?.id]);

  const entryMap = new Map(bundle.entries.map((e) => [e.id, e]));
  const assignedEntryIds = new Set(localGroups.flatMap((g) => g.members.map((m) => m.eventEntryId)));
  const unassignedEntries = bundle.entries.filter((e) => !assignedEntryIds.has(e.id));

  const autoGeneratePairings = () => {
    if (!selectedRound) return;
    let pool = [...bundle.entries];

    if (pairMode === 'handicap') {
      pool.sort((a, b) => (a.handicapIndexSnapshot ?? 99) - (b.handicapIndexSnapshot ?? 99));
    } else if (pairMode === 'flight') {
      pool.sort((a, b) => {
        if ((a.flightId ?? 999) !== (b.flightId ?? 999)) return (a.flightId ?? 999) - (b.flightId ?? 999);
        return (a.handicapIndexSnapshot ?? 99) - (b.handicapIndexSnapshot ?? 99);
      });
    } else if (pairMode === 'balanced') {
      const sorted = [...pool].sort(
        (a, b) => (a.handicapIndexSnapshot ?? 99) - (b.handicapIndexSnapshot ?? 99)
      );
      const numGroups = Math.max(1, Math.ceil(sorted.length / groupSize));
      const buckets: typeof pool[] = Array.from({ length: numGroups }, () => []);
      sorted.forEach((p, idx) => {
        const wave = Math.floor(idx / numGroups);
        const pos = wave % 2 === 0 ? idx % numGroups : numGroups - 1 - (idx % numGroups);
        buckets[pos].push(p);
      });
      pool = buckets.flat();
    } else {
      pool.sort(() => Math.random() - 0.5);
    }

    const defaultVenueId = selectedRound.defaultVenueId ?? bundle.venues[0]?.id ?? null;
    const defaultVenue = bundle.venues.find((v) => v.id === defaultVenueId);
    const defaultTeeId = defaultVenue?.course?.tees[0]?.id ?? null;

    const generated: PairingGroup[] = [];
    let groupNum = 1;
    for (let i = 0; i < pool.length; i += groupSize) {
      const slice = pool.slice(i, i + groupSize);
      const isShotgun = selectedRound.startType === 'shotgun';
      const isSplit = selectedRound.startType === 'split_tees';
      const hole = isShotgun
        ? ((groupNum - 1) % 18) + 1
        : isSplit
        ? groupNum % 2 === 1
          ? 1
          : 10
        : 1;
      const wave = isShotgun && groupNum > 18 ? 'B' : isShotgun ? 'A' : '';
      const timeOffset = isShotgun
        ? 0
        : isSplit
        ? Math.floor((groupNum - 1) / 2) * selectedRound.intervalMinutes
        : (groupNum - 1) * selectedRound.intervalMinutes;

      generated.push({
        id: -groupNum,
        roundId: selectedRound.id,
        eventVenueId: defaultVenueId,
        teeTime: addMinutesToTime(selectedRound.firstTeeTime || '08:00', timeOffset),
        startingHole: hole,
        startingWave: wave,
        groupNumber: groupNum,
        notes: '',
        members: slice.map((entry, idx) => ({
          id: -(groupNum * 10 + idx),
          groupId: -groupNum,
          eventEntryId: entry.id,
          teeId: entry.defaultTeeId ?? defaultTeeId,
          cartNumber: `${groupNum}${idx < 2 ? 'A' : 'B'}`,
          seatPosition: idx + 1,
        })),
      });
      groupNum++;
    }
    setLocalGroups(generated);
  };

  const handleSave = async () => {
    if (!selectedRound) return;
    setSaving(true);
    try {
      await api.savePairings(selectedRound.id, localGroups);
      await onRefresh();
    } finally {
      setSaving(false);
    }
  };

  const handleSwapClick = (gIdx: number, mIdx: number) => {
    if (!swapPick) {
      setSwapPick({ groupIdx: gIdx, memberIdx: mIdx });
      return;
    }
    if (swapPick.groupIdx === gIdx && swapPick.memberIdx === mIdx) {
      setSwapPick(null);
      return;
    }
    const next = localGroups.map((g) => ({ ...g, members: [...g.members] }));
    const a = next[swapPick.groupIdx].members[swapPick.memberIdx];
    const b = next[gIdx].members[mIdx];
    next[swapPick.groupIdx].members[swapPick.memberIdx] = { ...b, seatPosition: swapPick.memberIdx + 1 };
    next[gIdx].members[mIdx] = { ...a, seatPosition: mIdx + 1 };
    setLocalGroups(next);
    setSwapPick(null);
  };

  const addEmptyGroup = () => {
    if (!selectedRound) return;
    const num = localGroups.length + 1;
    const defaultVenueId = selectedRound.defaultVenueId ?? bundle.venues[0]?.id ?? null;
    setLocalGroups([
      ...localGroups,
      {
        id: -Date.now(),
        roundId: selectedRound.id,
        eventVenueId: defaultVenueId,
        teeTime: addMinutesToTime(
          selectedRound.firstTeeTime || '08:00',
          (num - 1) * (selectedRound.intervalMinutes || 10)
        ),
        startingHole: 1,
        startingWave: '',
        groupNumber: num,
        notes: '',
        members: [],
      },
    ]);
  };

  return (
    <div className="space-y-5">
      {/* Controls Bar */}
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
                  {r.name} ({r.startType.replace('_', ' ')})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold uppercase text-slate-500">
              Group Size
            </label>
            <select
              value={groupSize}
              onChange={(e) => setGroupSize(Number(e.target.value) as 2 | 3 | 4)}
              className="mt-0.5 rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
            >
              <option value={4}>Foursomes (4)</option>
              <option value={3}>Threesomes (3)</option>
              <option value={2}>Twosomes (2)</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold uppercase text-slate-500">
              Auto-Pair Method
            </label>
            <select
              value={pairMode}
              onChange={(e) => setPairMode(e.target.value as typeof pairMode)}
              className="mt-0.5 rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
            >
              <option value="handicap">By Handicap Index</option>
              <option value="flight">By Flight &amp; Index</option>
              <option value="balanced">Balanced (A-B-C-D)</option>
              <option value="random">Random Draw</option>
            </select>
          </div>
          <div className="pt-4">
            <button
              onClick={autoGeneratePairings}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-700 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
            >
              <Wand2 className="h-3.5 w-3.5" /> Auto-Generate Pairings
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2 pt-4">
          <button
            onClick={addEmptyGroup}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Plus className="h-3.5 w-3.5" /> Add Group
          </button>
          <button
            onClick={handleSave}
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-1.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
          >
            <Save className="h-4 w-4" /> {saving ? 'Saving...' : 'Save Tee Sheet'}
          </button>
        </div>
      </div>

      {swapPick && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-2 text-xs font-medium text-amber-900">
          Swap mode active: Click another player to swap positions, or click the highlighted player again to cancel.
        </div>
      )}

      {/* Unassigned Players Pool */}
      {unassignedEntries.length > 0 && (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-4">
          <div className="mb-2 text-xs font-bold uppercase text-slate-600">
            Unassigned Players ({unassignedEntries.length}) — Click a group's "+ Add Player" to place
          </div>
          <div className="flex flex-wrap gap-1.5">
            {unassignedEntries.map((en) => (
              <span
                key={en.id}
                className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700"
              >
                {en.player?.lastName}, {en.player?.firstName} ({en.handicapIndexSnapshot ?? 'NH'})
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Groups Grid */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {localGroups.map((g, gIdx) => {
          const venue = bundle.venues.find((v) => v.id === g.eventVenueId) ?? bundle.venues[0];
          const venueTees = venue?.course?.tees ?? [];

          return (
            <div key={g.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded bg-slate-900 px-2 py-0.5 text-xs font-bold text-white">
                    Group {g.groupNumber}
                  </span>
                  <input
                    type="time"
                    value={g.teeTime}
                    onChange={(e) => {
                      const next = [...localGroups];
                      next[gIdx] = { ...g, teeTime: e.target.value };
                      setLocalGroups(next);
                    }}
                    className="rounded border border-slate-300 px-2 py-0.5 text-xs font-semibold"
                  />
                  <div className="flex items-center gap-1 text-xs">
                    <span className="text-slate-500">Hole</span>
                    <input
                      type="number"
                      min={1}
                      max={18}
                      value={g.startingHole}
                      onChange={(e) => {
                        const next = [...localGroups];
                        next[gIdx] = { ...g, startingHole: Number(e.target.value) };
                        setLocalGroups(next);
                      }}
                      className="w-12 rounded border border-slate-300 px-1.5 py-0.5 text-center text-xs font-semibold"
                    />
                    <input
                      type="text"
                      placeholder="A/B"
                      value={g.startingWave}
                      onChange={(e) => {
                        const next = [...localGroups];
                        next[gIdx] = { ...g, startingWave: e.target.value };
                        setLocalGroups(next);
                      }}
                      className="w-10 rounded border border-slate-300 px-1 py-0.5 text-center text-xs"
                    />
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <select
                    value={g.eventVenueId ?? ''}
                    onChange={(e) => {
                      const next = [...localGroups];
                      const nextVenueId = e.target.value ? Number(e.target.value) : null;
                      const nextVenue = bundle.venues.find((v) => v.id === nextVenueId);
                      const fallbackTee = nextVenue?.course?.tees[0]?.id ?? null;
                      next[gIdx] = {
                        ...g,
                        eventVenueId: nextVenueId,
                        members: g.members.map((m) => ({ ...m, teeId: fallbackTee })),
                      };
                      setLocalGroups(next);
                    }}
                    className="rounded border border-slate-300 px-2 py-1 text-xs font-medium text-emerald-900"
                  >
                    {bundle.venues.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.label}
                      </option>
                    ))}
                  </select>
                  <button
                    onClick={() => setLocalGroups(localGroups.filter((_, i) => i !== gIdx))}
                    className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                {g.members.map((m, mIdx) => {
                  const entry = entryMap.get(m.eventEntryId);
                  const isPicked =
                    swapPick?.groupIdx === gIdx && swapPick?.memberIdx === mIdx;

                  return (
                    <div
                      key={`${m.eventEntryId}-${mIdx}`}
                      className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs ${
                        isPicked
                          ? 'border-amber-500 bg-amber-50'
                          : 'border-slate-200 bg-slate-50/70'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => handleSwapClick(gIdx, mIdx)}
                          title="Swap player with another group"
                          className={`rounded p-1 ${
                            isPicked
                              ? 'bg-amber-500 text-white'
                              : 'text-slate-400 hover:bg-slate-200 hover:text-slate-800'
                          }`}
                        >
                          <ArrowLeftRight className="h-3.5 w-3.5" />
                        </button>
                        <span className="font-semibold text-slate-900">
                          {entry?.player
                            ? `${entry.player.lastName}, ${entry.player.firstName}`
                            : `#${m.eventEntryId}`}
                        </span>
                        <span className="text-slate-500">
                          ({entry?.handicapIndexSnapshot ?? 'NH'})
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <select
                          value={m.teeId ?? ''}
                          onChange={(e) => {
                            const next = [...localGroups];
                            const mems = [...next[gIdx].members];
                            mems[mIdx] = {
                              ...m,
                              teeId: e.target.value ? Number(e.target.value) : null,
                            };
                            next[gIdx] = { ...g, members: mems };
                            setLocalGroups(next);
                          }}
                          className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[11px]"
                        >
                          {venueTees.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.name}
                            </option>
                          ))}
                        </select>
                        <input
                          type="text"
                          placeholder="Cart"
                          value={m.cartNumber}
                          onChange={(e) => {
                            const next = [...localGroups];
                            const mems = [...next[gIdx].members];
                            mems[mIdx] = { ...m, cartNumber: e.target.value };
                            next[gIdx] = { ...g, members: mems };
                            setLocalGroups(next);
                          }}
                          className="w-12 rounded border border-slate-300 bg-white px-1.5 py-0.5 text-center text-[11px]"
                        />
                        <button
                          onClick={() => {
                            const next = [...localGroups];
                            next[gIdx] = {
                              ...g,
                              members: g.members.filter((_, idx) => idx !== mIdx),
                            };
                            setLocalGroups(next);
                          }}
                          className="text-slate-400 hover:text-rose-600"
                        >
                          ×
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {unassignedEntries.length > 0 && (
                <div className="mt-2">
                  <select
                    value=""
                    onChange={(e) => {
                      const eid = Number(e.target.value);
                      if (!eid) return;
                      const next = [...localGroups];
                      next[gIdx] = {
                        ...g,
                        members: [
                          ...g.members,
                          {
                            id: -Date.now(),
                            groupId: g.id,
                            eventEntryId: eid,
                            teeId: venueTees[0]?.id ?? null,
                            cartNumber: '',
                            seatPosition: g.members.length + 1,
                          },
                        ],
                      };
                      setLocalGroups(next);
                    }}
                    className="w-full rounded border border-dashed border-slate-300 bg-white px-2 py-1 text-xs text-slate-600"
                  >
                    <option value="">+ Add unassigned player to Group {g.groupNumber}...</option>
                    {unassignedEntries.map((en) => (
                      <option key={en.id} value={en.id}>
                        {en.player?.lastName}, {en.player?.firstName} ({en.handicapIndexSnapshot ?? 'NH'})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
