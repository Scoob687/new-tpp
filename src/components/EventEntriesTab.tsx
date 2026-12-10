import React, { useEffect, useMemo, useState } from 'react';
import { EventBundle, EventEntry, FORMAT_DEFINITIONS, Player, Tee } from '@shared/types';
import {
  calculateCourseHandicap,
  calculatePlayingHandicap,
  formatCourseHandicap,
  formatHandicapIndex,
  resolveEntryCourseHandicap,
} from '@shared/golfEngine';
import { api } from '../api';
import { HandicapInput } from './NumberInput';
import { UserPlus, Trash2, Users, Save, CheckCircle2 } from 'lucide-react';

interface EventEntriesTabProps {
  bundle: EventBundle;
  allPlayers: Player[];
  onRefresh: () => Promise<void>;
}

type EntriesSortMode = 'name' | 'index' | 'ch' | 'flight';

export const EventEntriesTab: React.FC<EventEntriesTabProps> = ({
  bundle,
  allPlayers,
  onRefresh,
}) => {
  const [selectedToAdd, setSelectedToAdd] = useState<number[]>([]);
  const [searchRoster, setSearchRoster] = useState('');
  const [sortBy, setSortBy] = useState<EntriesSortMode>('name');
  const [newTeamName, setNewTeamName] = useState('');
  const [teamPickIds, setTeamPickIds] = useState<number[]>([]);

  const [draftEntries, setDraftEntries] = useState<EventEntry[]>(bundle.entries);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedBanner, setSavedBanner] = useState(false);

  useEffect(() => {
    setDraftEntries(bundle.entries);
    setDirty(false);
  }, [bundle.entries]);

  // All available tees across this event's venues (for default tee selection & live CH calculation)
  const allVenueTees = useMemo(() => {
    const list: { tee: Tee; venueLabel: string; holesCount: 9 | 18 }[] = [];
    for (const v of bundle.venues) {
      if (!v.course) continue;
      for (const t of v.course.tees) {
        list.push({ tee: t, venueLabel: v.label || v.course.name, holesCount: v.course.holesCount });
      }
    }
    return list;
  }, [bundle.venues]);

  const primaryVenue = bundle.venues[0];
  const primaryCourse = primaryVenue?.course;
  const defaultEventTee = primaryCourse?.tees[0];
  const flightMap = useMemo(() => new Map(bundle.flights.map((f) => [f.id, f])), [bundle.flights]);

  // Map each entry to its currently assigned pairing tee (if paired) so Entries & Scorecards always agree
  const pairedTeeByEntry = useMemo(() => {
    const map = new Map<number, number>();
    for (const g of bundle.groups) {
      for (const m of g.members) {
        if (m.teeId && !map.has(m.eventEntryId)) {
          map.set(m.eventEntryId, m.teeId);
        }
      }
    }
    return map;
  }, [bundle.groups]);

  const getEntryTeeInfo = (en: EventEntry) => {
    const activeTeeId = en.defaultTeeId ?? pairedTeeByEntry.get(en.id) ?? null;
    const found = allVenueTees.find((item) => item.tee.id === activeTeeId);
    if (found) return found;
    const genderTee = allVenueTees.find(
      (item) => item.tee.gender === (en.player?.gender ?? 'M')
    );
    return genderTee ?? allVenueTees[0];
  };

  const getEntryEffectiveCH = (en: EventEntry): number => {
    const info = getEntryTeeInfo(en);
    const ch = resolveEntryCourseHandicap(en, bundle.event, info?.tee, info?.holesCount ?? 18);
    return calculatePlayingHandicap(ch, bundle.event.handicapAllowancePct);
  };

  const enteredPlayerIds = new Set(bundle.entries.map((e) => e.playerId));
  const availablePlayers = useMemo(() => {
    return allPlayers
      .filter(
        (p) =>
          !enteredPlayerIds.has(p.id) &&
          `${p.firstName} ${p.lastName} ${p.ghinNumber}`
            .toLowerCase()
            .includes(searchRoster.toLowerCase())
      )
      .sort((a, b) => a.lastName.localeCompare(b.lastName) || a.firstName.localeCompare(b.firstName));
  }, [allPlayers, enteredPlayerIds, searchRoster]);

  const sortedDraftEntries = useMemo(() => {
    const arr = [...draftEntries];
    arr.sort((a, b) => {
      const aName = `${a.player?.lastName ?? ''} ${a.player?.firstName ?? ''}`;
      const bName = `${b.player?.lastName ?? ''} ${b.player?.firstName ?? ''}`;
      if (sortBy === 'index') {
        return (a.handicapIndexSnapshot ?? 999) - (b.handicapIndexSnapshot ?? 999) || aName.localeCompare(bName);
      }
      if (sortBy === 'ch') {
        return getEntryEffectiveCH(a) - getEntryEffectiveCH(b) || aName.localeCompare(bName);
      }
      if (sortBy === 'flight') {
        const af = a.flightId ? flightMap.get(a.flightId)?.sortOrder ?? 999 : 999;
        const bf = b.flightId ? flightMap.get(b.flightId)?.sortOrder ?? 999 : 999;
        return af - bf || (a.handicapIndexSnapshot ?? 999) - (b.handicapIndexSnapshot ?? 999) || aName.localeCompare(bName);
      }
      return aName.localeCompare(bName);
    });
    return arr;
  }, [draftEntries, sortBy, flightMap, allVenueTees, bundle.event]);

  const fmtDef = FORMAT_DEFINITIONS.find((f) => f.id === bundle.event.primaryFormat);

  const patchDraft = (entryId: number, patch: Partial<EventEntry>) => {
    setDraftEntries((prev) => prev.map((en) => (en.id === entryId ? { ...en, ...patch } : en)));
    setDirty(true);
    setSavedBanner(false);
  };

  const handleSaveChanges = async () => {
    setSaving(true);
    try {
      await api.bulkUpdateEntries(
        bundle.event.id,
        draftEntries.map((en) => ({
          id: en.id,
          flightId: en.flightId,
          teamId: en.teamId,
          handicapIndexSnapshot: en.handicapIndexSnapshot,
          manualCourseHandicap: en.manualCourseHandicap,
          defaultTeeId: en.defaultTeeId,
          paidEntry: en.paidEntry,
          inGrossSkins: en.inGrossSkins,
          inNetSkins: en.inNetSkins,
        }))
      );
      await onRefresh();
      setDirty(false);
      setSavedBanner(true);
      setTimeout(() => setSavedBanner(false), 2500);
    } finally {
      setSaving(false);
    }
  };

  const handleAddSelected = async () => {
    if (selectedToAdd.length === 0) return;
    if (dirty) {
      await handleSaveChanges();
    }
    await api.addEntries(bundle.event.id, selectedToAdd);
    setSelectedToAdd([]);
    await onRefresh();
  };

  const handleCreateTeam = async () => {
    if (teamPickIds.length === 0) return;
    if (dirty) {
      await handleSaveChanges();
    }
    const autoName =
      newTeamName.trim() ||
      teamPickIds
        .map((id) => {
          const en = draftEntries.find((e) => e.id === id);
          return en?.player?.lastName ?? `#${id}`;
        })
        .join(' / ');
    const firstEntry = draftEntries.find((e) => e.id === teamPickIds[0]);
    await api.createTeam(bundle.event.id, autoName, firstEntry?.flightId ?? null, teamPickIds);
    setNewTeamName('');
    setTeamPickIds([]);
    await onRefresh();
  };

  const setAllSkins = (kind: 'gross' | 'net', val: boolean) => {
    setDraftEntries((prev) =>
      prev.map((en) =>
        kind === 'gross' ? { ...en, inGrossSkins: val } : { ...en, inNetSkins: val }
      )
    );
    setDirty(true);
    setSavedBanner(false);
  };

  return (
    <div className="space-y-6">
      {/* Top Save Changes Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-5 py-3.5 shadow-sm">
        <div>
          <h2 className="text-base font-bold text-slate-900">
            Tournament Field, Handicaps &amp; Skins Eligibility
          </h2>
          <p className="text-xs text-slate-500">
            Assign flights, tees, handicaps (type +1.2 for plus handicaps), and skins eligibility, then click Save Changes.
          </p>
        </div>
        <div className="flex items-center gap-3">
          {dirty && (
            <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
              Unsaved changes
            </span>
          )}
          {savedBanner && (
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
              <CheckCircle2 className="h-4 w-4" /> Changes Saved!
            </span>
          )}
          <button
            onClick={handleSaveChanges}
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
          >
            <Save className="h-4 w-4" /> {saving ? 'Saving...' : 'Save Changes'}
          </button>
        </div>
      </div>

      {/* Add Players from Master Roster (with live CH preview!) */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold uppercase tracking-wide text-slate-800">
              Add Players to Tournament ({draftEntries.length} Entered)
            </h3>
            <p className="text-xs text-slate-500">
              Select golfers from your master roster. Showing Index &amp; calculated CH
              {defaultEventTee ? ` (${primaryVenue?.label} — ${defaultEventTee.name})` : ''}.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={searchRoster}
              onChange={(e) => setSearchRoster(e.target.value)}
              placeholder="Filter roster..."
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
            />
            <button
              onClick={() => setSelectedToAdd(availablePlayers.map((p) => p.id))}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Select All ({availablePlayers.length})
            </button>
            <button
              onClick={handleAddSelected}
              disabled={selectedToAdd.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-40"
            >
              <UserPlus className="h-3.5 w-3.5" /> Add ({selectedToAdd.length})
            </button>
          </div>
        </div>

        {availablePlayers.length > 0 && (
          <div className="max-h-56 overflow-y-auto rounded-lg border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-slate-100 uppercase text-slate-600">
                <tr>
                  <th className="w-10 px-3 py-2 text-center">Pick</th>
                  <th className="px-3 py-2">Player</th>
                  <th className="px-3 py-2 text-right">Index</th>
                  <th className="px-3 py-2 text-right">CH</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {availablePlayers.map((p) => {
                  const checked = selectedToAdd.includes(p.id);
                  const tee =
                    allVenueTees.find((t) => t.tee.id === p.homeTeeId)?.tee ??
                    allVenueTees.find((t) => t.tee.gender === p.gender)?.tee ??
                    defaultEventTee;
                  const ch =
                    p.useCustomHandicap && p.customHandicap !== null
                      ? Math.round(p.customHandicap)
                      : tee && p.handicapIndex !== null
                      ? calculateCourseHandicap(
                          p.handicapIndex,
                          tee,
                          primaryCourse?.holesCount ?? 18
                        )
                      : null;

                  return (
                    <tr
                      key={p.id}
                      onClick={() =>
                        setSelectedToAdd((prev) =>
                          prev.includes(p.id) ? prev.filter((id) => id !== p.id) : [...prev, p.id]
                        )
                      }
                      className={`cursor-pointer transition ${
                        checked ? 'bg-emerald-50' : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="px-3 py-1.5 text-center">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => {}}
                          className="h-3.5 w-3.5 rounded text-emerald-700"
                        />
                      </td>
                      <td className="px-3 py-1.5 font-semibold text-slate-900">
                        {p.lastName}, {p.firstName}
                      </td>
                      <td className="px-3 py-1.5 text-right font-mono text-slate-600">
                        {formatHandicapIndex(p.handicapIndex)}
                      </td>
                      <td className="px-3 py-1.5 text-right font-mono font-bold text-emerald-800">
                        {formatCourseHandicap(ch)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Entered Field Table (Sortable by Name, Index, CH, or Flight) */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
          <div className="text-xs font-bold uppercase text-slate-700">
            Entered Players ({sortedDraftEntries.length})
          </div>
          <div className="flex items-center gap-2 text-xs">
            <span className="font-semibold text-slate-600">Sort By:</span>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as EntriesSortMode)}
              className="rounded-lg border border-slate-300 px-2.5 py-1 font-semibold"
            >
              <option value="name">Name (A–Z)</option>
              <option value="index">Handicap Index (Low → High)</option>
              <option value="ch">Course Handicap (Low → High)</option>
              <option value="flight">Flight → Handicap</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Player</th>
                <th className="px-3 py-3">Flight</th>
                <th className="px-3 py-3">Tee</th>
                <th className="px-3 py-3">Index (+ for plus)</th>
                <th className="px-3 py-3 text-right">CH</th>
                <th className="px-3 py-3">Manual CH Override</th>
                <th className="px-3 py-3 text-center">
                  <div>Gross Skins</div>
                  <div className="mt-0.5 flex justify-center gap-1 text-[10px] font-normal normal-case">
                    <button
                      type="button"
                      onClick={() => setAllSkins('gross', true)}
                      className="text-emerald-700 hover:underline"
                    >
                      All
                    </button>
                    <span>/</span>
                    <button
                      type="button"
                      onClick={() => setAllSkins('gross', false)}
                      className="text-slate-500 hover:underline"
                    >
                      None
                    </button>
                  </div>
                </th>
                <th className="px-3 py-3 text-center">
                  <div>Net Skins</div>
                  <div className="mt-0.5 flex justify-center gap-1 text-[10px] font-normal normal-case">
                    <button
                      type="button"
                      onClick={() => setAllSkins('net', true)}
                      className="text-emerald-700 hover:underline"
                    >
                      All
                    </button>
                    <span>/</span>
                    <button
                      type="button"
                      onClick={() => setAllSkins('net', false)}
                      className="text-slate-500 hover:underline"
                    >
                      None
                    </button>
                  </div>
                </th>
                <th className="px-3 py-3 text-right">Remove</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {sortedDraftEntries.map((en) => {
                const teeInfo = getEntryTeeInfo(en);
                const rawCh = resolveEntryCourseHandicap(
                  en,
                  bundle.event,
                  teeInfo?.tee,
                  teeInfo?.holesCount ?? 18
                );
                const effCh = calculatePlayingHandicap(rawCh, bundle.event.handicapAllowancePct);

                return (
                  <tr key={en.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 font-semibold text-slate-900">
                      {en.player ? `${en.player.lastName}, ${en.player.firstName}` : `#${en.playerId}`}
                    </td>
                    <td className="px-3 py-2.5">
                      <select
                        value={en.flightId ?? ''}
                        onChange={(e) =>
                          patchDraft(en.id, {
                            flightId: e.target.value ? Number(e.target.value) : null,
                          })
                        }
                        className="rounded border border-slate-300 px-2 py-1 text-xs"
                      >
                        <option value="">Unassigned</option>
                        {bundle.flights.map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-3 py-2.5">
                      <select
                        value={en.defaultTeeId ?? teeInfo?.tee.id ?? ''}
                        onChange={(e) =>
                          patchDraft(en.id, {
                            defaultTeeId: e.target.value ? Number(e.target.value) : null,
                          })
                        }
                        className="rounded border border-slate-300 px-2 py-1 text-xs"
                      >
                        {allVenueTees.map((item) => (
                          <option key={item.tee.id} value={item.tee.id}>
                            {bundle.venues.length > 1
                              ? `${item.venueLabel} — ${item.tee.name} (${item.tee.courseRating}/${item.tee.slopeRating})`
                              : `${item.tee.name} (${item.tee.courseRating}/${item.tee.slopeRating})`}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-3 py-2.5">
                      <HandicapInput
                        value={en.handicapIndexSnapshot}
                        onChange={(val) => patchDraft(en.id, { handicapIndexSnapshot: val })}
                        placeholder="e.g. 8.4 or +1.2"
                        className="w-24 rounded border border-slate-300 px-2 py-1 font-mono text-xs"
                      />
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-sm font-bold text-emerald-800">
                      {formatCourseHandicap(effCh)}
                    </td>
                    <td className="px-3 py-2.5">
                      <HandicapInput
                        integerOnly
                        value={en.manualCourseHandicap}
                        onChange={(val) => patchDraft(en.id, { manualCourseHandicap: val })}
                        placeholder="Auto WHS"
                        className="w-24 rounded border border-slate-300 px-2 py-1 font-mono text-xs"
                      />
                    </td>
                    <td className="px-3 py-2.5 text-center">
                      <input
                        type="checkbox"
                        checked={en.inGrossSkins}
                        onChange={(e) => patchDraft(en.id, { inGrossSkins: e.target.checked })}
                        className="h-4 w-4 rounded text-emerald-700"
                      />
                    </td>
                    <td className="px-3 py-2.5 text-center">
                      <input
                        type="checkbox"
                        checked={en.inNetSkins}
                        onChange={(e) => patchDraft(en.id, { inNetSkins: e.target.checked })}
                        className="h-4 w-4 rounded text-emerald-700"
                      />
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <button
                        onClick={async () => {
                          await api.deleteEntry(en.id);
                          await onRefresh();
                        }}
                        className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Team Builder */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <h3 className="mb-2 flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-slate-800">
          <Users className="h-4 w-4 text-emerald-700" />
          Teams ({fmtDef?.isTeamFormat ? `Active for ${fmtDef.label}` : 'Optional for Team Side Games'})
        </h3>
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={newTeamName}
            onChange={(e) => setNewTeamName(e.target.value)}
            placeholder="Team Name (optional, auto-named from players)"
            className="w-72 rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
          />
          <button
            onClick={handleCreateTeam}
            disabled={teamPickIds.length === 0}
            className="rounded-lg bg-slate-800 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-900 disabled:opacity-40"
          >
            Create Team ({teamPickIds.length} selected)
          </button>
        </div>

        <div className="mb-4 flex flex-wrap gap-1.5">
          {sortedDraftEntries
            .filter((e) => !e.teamId)
            .map((e) => {
              const sel = teamPickIds.includes(e.id);
              return (
                <button
                  key={e.id}
                  onClick={() =>
                    setTeamPickIds((prev) =>
                      prev.includes(e.id) ? prev.filter((x) => x !== e.id) : [...prev, e.id]
                    )
                  }
                  className={`rounded border px-2 py-1 text-xs ${
                    sel
                      ? 'border-emerald-700 bg-emerald-700 text-white'
                      : 'border-slate-300 bg-slate-50 text-slate-700'
                  }`}
                >
                  {e.player?.lastName}, {e.player?.firstName}
                </button>
              );
            })}
        </div>

        {bundle.teams.length > 0 && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {bundle.teams.map((t) => {
              const members = draftEntries.filter((e) => e.teamId === t.id);
              return (
                <div key={t.id} className="rounded-lg border border-slate-200 p-3 text-xs">
                  <div className="flex items-center justify-between font-bold text-slate-900">
                    <span>{t.name}</span>
                    <button
                      onClick={async () => {
                        await api.deleteTeam(t.id);
                        await onRefresh();
                      }}
                      className="text-slate-400 hover:text-rose-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="mt-1 text-slate-600">
                    {members.map((m) => `${m.player?.firstName} ${m.player?.lastName}`).join(' • ')}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
