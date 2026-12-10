import React, { useEffect, useMemo, useState } from 'react';
import { EventBundle, PairingGroup, Player } from '@shared/types';
import { formatHandicapIndex } from '@shared/golfEngine';
import { api } from '../api';
import { NumberInput } from './NumberInput';
import {
  Wand2,
  Plus,
  Trash2,
  Save,
  ArrowLeftRight,
  GripVertical,
  CheckCircle2,
  Search,
} from 'lucide-react';

interface PairingsTabProps {
  bundle: EventBundle;
  allPlayers: Player[];
  onRefresh: () => Promise<void>;
}

type DragPayload =
  | { source: 'group'; fromGroupIdx: number; fromMemberIdx: number; entryId: number }
  | { source: 'unassigned'; entryId: number }
  | { source: 'master'; playerId: number };

function addMinutesToTime(hhmm: string, mins: number): string {
  const [hStr, mStr] = hhmm.split(':');
  const total = (Number(hStr) || 8) * 60 + (Number(mStr) || 0) + mins;
  const h = Math.floor(total / 60) % 24;
  const m = total % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export const PairingsTab: React.FC<PairingsTabProps> = ({ bundle, allPlayers, onRefresh }) => {
  const [selectedRoundId, setSelectedRoundId] = useState<number>(bundle.rounds[0]?.id ?? 0);
  const [groupSize, setGroupSize] = useState<2 | 3 | 4>(4);
  const [pairMode, setPairMode] = useState<'handicap' | 'flight' | 'balanced' | 'random'>('handicap');
  const [localGroups, setLocalGroups] = useState<PairingGroup[]>([]);
  const [swapPick, setSwapPick] = useState<{ groupIdx: number; memberIdx: number } | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedBanner, setSavedBanner] = useState(false);

  // Drag-and-drop visual states
  const [dragOverGroupIdx, setDragOverGroupIdx] = useState<number | null>(null);
  const [dragOverUnassigned, setDragOverUnassigned] = useState(false);
  const [rosterSearch, setRosterSearch] = useState('');

  const selectedRound = bundle.rounds.find((r) => r.id === selectedRoundId) ?? bundle.rounds[0];

  useEffect(() => {
    if (!selectedRound) return;
    setLocalGroups(
      bundle.groups
        .filter((g) => g.roundId === selectedRound.id)
        .map((g) => ({ ...g, members: g.members.map((m) => ({ ...m })) }))
    );
    setSwapPick(null);
    setDirty(false);
  }, [bundle.groups, selectedRound?.id]);

  const entryMap = useMemo(() => new Map(bundle.entries.map((e) => [e.id, e])), [bundle.entries]);
  const assignedEntryIds = useMemo(
    () => new Set(localGroups.flatMap((g) => g.members.map((m) => m.eventEntryId))),
    [localGroups]
  );
  const unassignedEntries = useMemo(
    () => bundle.entries.filter((e) => !assignedEntryIds.has(e.id)),
    [bundle.entries, assignedEntryIds]
  );

  // Master roster players not yet assigned to any group in this round
  const assignedPlayerIds = useMemo(() => {
    const s = new Set<number>();
    for (const eid of assignedEntryIds) {
      const en = entryMap.get(eid);
      if (en) s.add(en.playerId);
    }
    return s;
  }, [assignedEntryIds, entryMap]);

  const masterRosterCandidates = useMemo(() => {
    const q = rosterSearch.trim().toLowerCase();
    return allPlayers.filter((p) => {
      if (assignedPlayerIds.has(p.id)) return false;
      if (!q) return true;
      return `${p.firstName} ${p.lastName} ${p.ghinNumber}`.toLowerCase().includes(q);
    });
  }, [allPlayers, assignedPlayerIds, rosterSearch]);

  const updateGroups = (next: PairingGroup[]) => {
    setLocalGroups(next);
    setDirty(true);
    setSavedBanner(false);
  };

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
          cartNumber: '',
          isWalking: false,
          seatPosition: idx + 1,
        })),
      });
      groupNum++;
    }
    updateGroups(generated);
  };

  const handleSave = async () => {
    if (!selectedRound) return;
    setSaving(true);
    try {
      await api.savePairings(selectedRound.id, localGroups);
      await onRefresh();
      setDirty(false);
      setSavedBanner(true);
      setTimeout(() => setSavedBanner(false), 2500);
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
    updateGroups(next);
    setSwapPick(null);
  };

  const addEmptyGroup = () => {
    if (!selectedRound) return;
    const num = localGroups.length + 1;
    const defaultVenueId = selectedRound.defaultVenueId ?? bundle.venues[0]?.id ?? null;
    updateGroups([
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

  // Drag handlers
  const setDragData = (e: React.DragEvent, payload: DragPayload) => {
    e.dataTransfer.setData('application/json', JSON.stringify(payload));
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDropOnGroup = async (e: React.DragEvent, targetGroupIdx: number) => {
    e.preventDefault();
    setDragOverGroupIdx(null);
    const raw = e.dataTransfer.getData('application/json');
    if (!raw) return;

    let payload: DragPayload;
    try {
      payload = JSON.parse(raw) as DragPayload;
    } catch {
      return;
    }

    const targetGroup = localGroups[targetGroupIdx];
    if (!targetGroup) return;
    const targetVenue =
      bundle.venues.find((v) => v.id === targetGroup.eventVenueId) ?? bundle.venues[0];
    const defaultTeeId = targetVenue?.course?.tees[0]?.id ?? null;

    if (payload.source === 'group') {
      if (payload.fromGroupIdx === targetGroupIdx) return;
      const next = localGroups.map((g) => ({ ...g, members: [...g.members] }));
      const [moved] = next[payload.fromGroupIdx].members.splice(payload.fromMemberIdx, 1);
      if (!moved) return;
      // Ensure tee belongs to target venue if venue changed
      const validTee = targetVenue?.course?.tees.some((t) => t.id === moved.teeId)
        ? moved.teeId
        : defaultTeeId;
      next[targetGroupIdx].members.push({
        ...moved,
        groupId: targetGroup.id,
        teeId: validTee,
        seatPosition: next[targetGroupIdx].members.length + 1,
      });
      next[payload.fromGroupIdx].members.forEach((m, i) => (m.seatPosition = i + 1));
      updateGroups(next);
      return;
    }

    if (payload.source === 'unassigned') {
      if (targetGroup.members.some((m) => m.eventEntryId === payload.entryId)) return;
      const entry = entryMap.get(payload.entryId);
      const validTee = targetVenue?.course?.tees.some((t) => t.id === entry?.defaultTeeId)
        ? entry!.defaultTeeId
        : defaultTeeId;
      const next = localGroups.map((g) => ({ ...g, members: [...g.members] }));
      next[targetGroupIdx].members.push({
        id: -Date.now(),
        groupId: targetGroup.id,
        eventEntryId: payload.entryId,
        teeId: validTee,
        cartNumber: '',
        isWalking: false,
        seatPosition: next[targetGroupIdx].members.length + 1,
      });
      updateGroups(next);
      return;
    }

    if (payload.source === 'master') {
      // Check if player is already entered in this event; if not, register them automatically!
      let entry = bundle.entries.find((en) => en.playerId === payload.playerId);
      if (!entry) {
        const updatedBundle = await api.addEntries(bundle.event.id, [payload.playerId]);
        entry = updatedBundle.entries.find((en) => en.playerId === payload.playerId);
        if (!entry) return;
        const validTee = targetVenue?.course?.tees.some((t) => t.id === entry!.defaultTeeId)
          ? entry.defaultTeeId
          : defaultTeeId;
        const next = localGroups.map((g) => ({ ...g, members: [...g.members] }));
        next[targetGroupIdx].members.push({
          id: -Date.now(),
          groupId: targetGroup.id,
          eventEntryId: entry.id,
          teeId: validTee,
          cartNumber: '',
          isWalking: false,
          seatPosition: next[targetGroupIdx].members.length + 1,
        });
        // Persist pairings immediately before refreshing bundle so the newly added player stays placed
        if (selectedRound) {
          await api.savePairings(selectedRound.id, next);
        }
        await onRefresh();
        return;
      }

      if (assignedEntryIds.has(entry.id)) return;
      const validTee = targetVenue?.course?.tees.some((t) => t.id === entry.defaultTeeId)
        ? entry.defaultTeeId
        : defaultTeeId;
      const next = localGroups.map((g) => ({ ...g, members: [...g.members] }));
      next[targetGroupIdx].members.push({
        id: -Date.now(),
        groupId: targetGroup.id,
        eventEntryId: entry.id,
        teeId: validTee,
        cartNumber: '',
        isWalking: false,
        seatPosition: next[targetGroupIdx].members.length + 1,
      });
      updateGroups(next);
    }
  };

  const handleDropOnUnassigned = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOverUnassigned(false);
    const raw = e.dataTransfer.getData('application/json');
    if (!raw) return;
    try {
      const payload = JSON.parse(raw) as DragPayload;
      if (payload.source === 'group') {
        const next = localGroups.map((g) => ({ ...g, members: [...g.members] }));
        next[payload.fromGroupIdx].members.splice(payload.fromMemberIdx, 1);
        next[payload.fromGroupIdx].members.forEach((m, i) => (m.seatPosition = i + 1));
        updateGroups(next);
      }
    } catch {
      // ignore invalid drag payload
    }
  };

  return (
    <div className="space-y-5">
      {/* Controls & Save Bar */}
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

        <div className="flex items-center gap-2.5 pt-4">
          {dirty && (
            <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
              Unsaved changes
            </span>
          )}
          {savedBanner && (
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
              <CheckCircle2 className="h-4 w-4" /> Saved!
            </span>
          )}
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
            <Save className="h-4 w-4" /> {saving ? 'Saving...' : 'Save Changes'}
          </button>
        </div>
      </div>

      {swapPick && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-2 text-xs font-medium text-amber-900">
          Swap mode active: Click another player to swap positions, or click the highlighted player again to cancel.
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        {/* Left: Unassigned & Master Roster Drag Source */}
        <div className="space-y-4 xl:col-span-4">
          {/* Unassigned Event Players Drop Zone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragOverUnassigned(true);
            }}
            onDragLeave={() => setDragOverUnassigned(false)}
            onDrop={handleDropOnUnassigned}
            className={`rounded-xl border-2 border-dashed p-4 transition ${
              dragOverUnassigned
                ? 'border-emerald-600 bg-emerald-50'
                : 'border-slate-300 bg-white'
            }`}
          >
            <div className="mb-2 text-xs font-bold uppercase text-slate-700">
              Unassigned Event Players ({unassignedEntries.length})
            </div>
            <p className="mb-2.5 text-[11px] text-slate-500">
              Drag players into any group, or drag a player out of a group and drop them here.
            </p>
            {unassignedEntries.length === 0 ? (
              <div className="rounded-lg bg-slate-50 py-3 text-center text-xs text-slate-400">
                All entered players are paired. Drop a player here to unassign.
              </div>
            ) : (
              <div className="flex max-h-48 flex-wrap gap-1.5 overflow-y-auto">
                {unassignedEntries.map((en) => (
                  <div
                    key={en.id}
                    draggable
                    onDragStart={(e) =>
                      setDragData(e, { source: 'unassigned', entryId: en.id })
                    }
                    className="inline-flex cursor-grab items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-800 shadow-xs hover:border-emerald-400 hover:bg-emerald-50 active:cursor-grabbing"
                  >
                    <GripVertical className="h-3 w-3 text-slate-400" />
                    <span>
                      {en.player?.lastName}, {en.player?.firstName}
                    </span>
                    <span className="text-[10px] text-slate-500">
                      ({formatHandicapIndex(en.handicapIndexSnapshot, 'NH')})
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Master Roster Drag Panel */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="mb-2 text-xs font-bold uppercase text-slate-700">
              Master Roster ({masterRosterCandidates.length} Available)
            </div>
            <p className="mb-2 text-[11px] text-slate-500">
              Drag any golfer directly from your master roster into a group (auto-adds them to the event).
            </p>
            <div className="relative mb-2.5">
              <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={rosterSearch}
                onChange={(e) => setRosterSearch(e.target.value)}
                placeholder="Search master roster..."
                className="w-full rounded-lg border border-slate-300 py-1.5 pl-8 pr-2.5 text-xs"
              />
            </div>
            <div className="max-h-72 space-y-1 overflow-y-auto pr-1">
              {masterRosterCandidates.length === 0 ? (
                <div className="py-4 text-center text-xs text-slate-400">
                  No additional roster players available.
                </div>
              ) : (
                masterRosterCandidates.map((p) => {
                  const alreadyInEvent = bundle.entries.some((en) => en.playerId === p.id);
                  return (
                    <div
                      key={p.id}
                      draggable
                      onDragStart={(e) =>
                        setDragData(e, { source: 'master', playerId: p.id })
                      }
                      className="flex cursor-grab items-center justify-between rounded-lg border border-slate-200 bg-slate-50/70 px-2.5 py-1.5 text-xs hover:border-emerald-400 hover:bg-emerald-50 active:cursor-grabbing"
                    >
                      <div className="flex items-center gap-1.5">
                        <GripVertical className="h-3.5 w-3.5 text-slate-400" />
                        <span className="font-semibold text-slate-900">
                          {p.lastName}, {p.firstName}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-[11px] text-slate-500">
                          {formatHandicapIndex(p.handicapIndex, 'NH')}
                        </span>
                        {!alreadyInEvent && (
                          <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                            Roster
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>

        {/* Right: Pairing Groups Grid */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:col-span-8">
          {localGroups.map((g, gIdx) => {
            const venue = bundle.venues.find((v) => v.id === g.eventVenueId) ?? bundle.venues[0];
            const venueTees = venue?.course?.tees ?? [];
            const isDropTarget = dragOverGroupIdx === gIdx;

            return (
              <div
                key={g.id}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOverGroupIdx(gIdx);
                }}
                onDragLeave={() => setDragOverGroupIdx((prev) => (prev === gIdx ? null : prev))}
                onDrop={(e) => handleDropOnGroup(e, gIdx)}
                className={`rounded-xl border-2 bg-white p-4 shadow-sm transition ${
                  isDropTarget
                    ? 'border-emerald-600 bg-emerald-50/30 ring-2 ring-emerald-200'
                    : 'border-slate-200'
                }`}
              >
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
                        updateGroups(next);
                      }}
                      className="rounded border border-slate-300 px-2 py-0.5 text-xs font-semibold"
                    />
                    <div className="flex items-center gap-1 text-xs">
                      <span className="text-slate-500">Hole</span>
                      <NumberInput
                        min={1}
                        max={18}
                        value={g.startingHole}
                        onChange={(val) => {
                          const next = [...localGroups];
                          next[gIdx] = { ...g, startingHole: val ?? 1 };
                          updateGroups(next);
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
                          updateGroups(next);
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
                        updateGroups(next);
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
                      onClick={() => updateGroups(localGroups.filter((_, i) => i !== gIdx))}
                      className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <div className="min-h-20 space-y-1.5">
                  {g.members.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-slate-200 py-5 text-center text-xs text-slate-400">
                      Drag players here or use the dropdown below
                    </div>
                  ) : (
                    g.members.map((m, mIdx) => {
                      const entry = entryMap.get(m.eventEntryId);
                      const isPicked =
                        swapPick?.groupIdx === gIdx && swapPick?.memberIdx === mIdx;

                      return (
                        <div
                          key={`${m.eventEntryId}-${mIdx}`}
                          draggable
                          onDragStart={(e) =>
                            setDragData(e, {
                              source: 'group',
                              fromGroupIdx: gIdx,
                              fromMemberIdx: mIdx,
                              entryId: m.eventEntryId,
                            })
                          }
                          className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs ${
                            isPicked
                              ? 'border-amber-500 bg-amber-50'
                              : 'cursor-grab border-slate-200 bg-slate-50/70 hover:border-slate-300 active:cursor-grabbing'
                          }`}
                        >
                          <div className="flex items-center gap-1.5">
                            <GripVertical className="h-3.5 w-3.5 text-slate-400" />
                            <button
                              type="button"
                              onClick={() => handleSwapClick(gIdx, mIdx)}
                              title="Swap player with another group"
                              className={`rounded p-0.5 ${
                                isPicked
                                  ? 'bg-amber-500 text-white'
                                  : 'text-slate-400 hover:bg-slate-200 hover:text-slate-800'
                              }`}
                            >
                              <ArrowLeftRight className="h-3 w-3" />
                            </button>
                            <span className="font-semibold text-slate-900">
                              {entry?.player
                                ? `${entry.player.lastName}, ${entry.player.firstName}`
                                : `#${m.eventEntryId}`}
                            </span>
                            <span className="text-slate-500">
                              ({formatHandicapIndex(entry?.handicapIndexSnapshot, 'NH')})
                            </span>
                          </div>

                          <div className="flex items-center gap-2">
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
                                updateGroups(next);
                              }}
                              className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[11px]"
                            >
                              {venueTees.map((t) => (
                                <option key={t.id} value={t.id}>
                                  {t.name}
                                </option>
                              ))}
                            </select>

                            {/* Explicit Ride / Walk Selector */}
                            <div
                              className="inline-flex overflow-hidden rounded border border-slate-300 bg-white text-[11px] font-semibold"
                              role="group"
                              aria-label="Ride or Walk"
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  const next = [...localGroups];
                                  const mems = [...next[gIdx].members];
                                  mems[mIdx] = { ...m, isWalking: false };
                                  next[gIdx] = { ...g, members: mems };
                                  updateGroups(next);
                                }}
                                className={`px-2 py-0.5 transition ${
                                  !m.isWalking
                                    ? 'bg-emerald-700 text-white'
                                    : 'text-slate-600 hover:bg-slate-100'
                                }`}
                              >
                                Ride
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const next = [...localGroups];
                                  const mems = [...next[gIdx].members];
                                  mems[mIdx] = { ...m, isWalking: true };
                                  next[gIdx] = { ...g, members: mems };
                                  updateGroups(next);
                                }}
                                className={`border-l border-slate-300 px-2 py-0.5 transition ${
                                  m.isWalking
                                    ? 'bg-sky-700 text-white'
                                    : 'text-slate-600 hover:bg-slate-100'
                                }`}
                              >
                                Walk
                              </button>
                            </div>

                            <button
                              type="button"
                              onClick={() => {
                                const next = [...localGroups];
                                next[gIdx] = {
                                  ...g,
                                  members: g.members.filter((_, idx) => idx !== mIdx),
                                };
                                updateGroups(next);
                              }}
                              title="Remove from group"
                              className="text-slate-400 hover:text-rose-600"
                            >
                              ×
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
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
                              isWalking: false,
                              seatPosition: g.members.length + 1,
                            },
                          ],
                        };
                        updateGroups(next);
                      }}
                      className="w-full rounded border border-dashed border-slate-300 bg-white px-2 py-1 text-xs text-slate-600"
                    >
                      <option value="">+ Add unassigned player to Group {g.groupNumber}...</option>
                      {unassignedEntries.map((en) => (
                        <option key={en.id} value={en.id}>
                          {en.player?.lastName}, {en.player?.firstName} ({formatHandicapIndex(en.handicapIndexSnapshot, 'NH')})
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
    </div>
  );
};
