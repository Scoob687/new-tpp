import React, { useEffect, useState } from 'react';
import { EventBundle, EventEntry, FORMAT_DEFINITIONS, Player } from '@shared/types';
import { api } from '../api';
import { UserPlus, Trash2, Users, Save, CheckCircle2 } from 'lucide-react';

interface EventEntriesTabProps {
  bundle: EventBundle;
  allPlayers: Player[];
  onRefresh: () => Promise<void>;
}

export const EventEntriesTab: React.FC<EventEntriesTabProps> = ({
  bundle,
  allPlayers,
  onRefresh,
}) => {
  const [selectedToAdd, setSelectedToAdd] = useState<number[]>([]);
  const [searchRoster, setSearchRoster] = useState('');
  const [newTeamName, setNewTeamName] = useState('');
  const [teamPickIds, setTeamPickIds] = useState<number[]>([]);

  // Local editable drafts so every toggle/field change is explicitly saved via "Save Changes"
  const [draftEntries, setDraftEntries] = useState<EventEntry[]>(bundle.entries);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedBanner, setSavedBanner] = useState(false);

  useEffect(() => {
    setDraftEntries(bundle.entries);
    setDirty(false);
  }, [bundle.entries]);

  const enteredPlayerIds = new Set(bundle.entries.map((e) => e.playerId));
  const availablePlayers = allPlayers.filter(
    (p) =>
      !enteredPlayerIds.has(p.id) &&
      `${p.firstName} ${p.lastName} ${p.ghinNumber}`
        .toLowerCase()
        .includes(searchRoster.toLowerCase())
  );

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
            Assign flights, override handicaps, and toggle Gross/Net Skins, then click Save Changes.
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

      {/* Add Players from Master Roster */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold uppercase tracking-wide text-slate-800">
              Add Players to Tournament ({draftEntries.length} Entered)
            </h3>
            <p className="text-xs text-slate-500">
              Select golfers from your master roster to add them to this event.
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
          <div className="flex max-h-44 flex-wrap gap-2 overflow-y-auto rounded-lg border border-slate-100 bg-slate-50 p-3">
            {availablePlayers.map((p) => {
              const checked = selectedToAdd.includes(p.id);
              return (
                <button
                  type="button"
                  key={p.id}
                  onClick={() =>
                    setSelectedToAdd((prev) =>
                      prev.includes(p.id) ? prev.filter((id) => id !== p.id) : [...prev, p.id]
                    )
                  }
                  className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                    checked
                      ? 'border-emerald-600 bg-emerald-600 text-white'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {p.lastName}, {p.firstName} ({p.handicapIndex ?? 'NH'})
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Entered Field Table */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Player</th>
                <th className="px-4 py-3">Flight</th>
                <th className="px-4 py-3">Index Snapshot</th>
                <th className="px-4 py-3">Manual Course Hcp Override</th>
                <th className="px-4 py-3 text-center">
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
                <th className="px-4 py-3 text-center">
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
                <th className="px-4 py-3 text-right">Remove</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {draftEntries.map((en) => (
                <tr key={en.id} className="hover:bg-slate-50">
                  <td className="px-4 py-2.5 font-semibold text-slate-900">
                    {en.player ? `${en.player.lastName}, ${en.player.firstName}` : `#${en.playerId}`}
                  </td>
                  <td className="px-4 py-2.5">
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
                  <td className="px-4 py-2.5">
                    <input
                      type="number"
                      step="0.1"
                      value={en.handicapIndexSnapshot ?? ''}
                      onChange={(e) =>
                        patchDraft(en.id, {
                          handicapIndexSnapshot:
                            e.target.value === '' ? null : Number(e.target.value),
                        })
                      }
                      className="w-20 rounded border border-slate-300 px-2 py-1 font-mono text-xs"
                    />
                  </td>
                  <td className="px-4 py-2.5">
                    <input
                      type="number"
                      placeholder="Auto WHS"
                      value={en.manualCourseHandicap ?? ''}
                      onChange={(e) =>
                        patchDraft(en.id, {
                          manualCourseHandicap:
                            e.target.value === '' ? null : Number(e.target.value),
                        })
                      }
                      className="w-24 rounded border border-slate-300 px-2 py-1 font-mono text-xs"
                    />
                  </td>
                  <td className="px-4 py-2.5 text-center">
                    <input
                      type="checkbox"
                      checked={en.inGrossSkins}
                      onChange={(e) => patchDraft(en.id, { inGrossSkins: e.target.checked })}
                      className="h-4 w-4 rounded text-emerald-700"
                    />
                  </td>
                  <td className="px-4 py-2.5 text-center">
                    <input
                      type="checkbox"
                      checked={en.inNetSkins}
                      onChange={(e) => patchDraft(en.id, { inNetSkins: e.target.checked })}
                      className="h-4 w-4 rounded text-emerald-700"
                    />
                  </td>
                  <td className="px-4 py-2.5 text-right">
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
              ))}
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
          {draftEntries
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
