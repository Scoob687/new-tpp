import React, { useMemo, useRef, useState } from 'react';
import Papa from 'papaparse';
import { Course, Player } from '@shared/types';
import {
  calculateCourseHandicap,
  formatCourseHandicap,
  formatHandicapIndex,
  parseHandicapInput,
} from '@shared/golfEngine';
import { api } from '../api';
import { HandicapInput } from '../components/NumberInput';
import { Plus, Upload, Trash2, Search, Edit3, Download } from 'lucide-react';

interface PlayersPageProps {
  players: Player[];
  courses: Course[];
  onRefresh: () => Promise<void>;
}

const EMPTY_PLAYER: Omit<Player, 'id'> = {
  firstName: '',
  lastName: '',
  email: '',
  phone: '',
  ghinNumber: '',
  gender: 'M',
  divisionTag: 'Open',
  handicapIndex: 10.0,
  customHandicap: null,
  useCustomHandicap: false,
  homeCourseId: null,
  homeTeeId: null,
  notes: '',
};

export const PlayersPage: React.FC<PlayersPageProps> = ({ players, courses, onRefresh }) => {
  const [search, setSearch] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState<Omit<Player, 'id'>>(EMPTY_PLAYER);
  const [importMsg, setImportMsg] = useState<string | null>(null);
  const [previewCourseId, setPreviewCourseId] = useState<number>(courses[0]?.id ?? 0);
  const [previewTeeId, setPreviewTeeId] = useState<number>(courses[0]?.tees[0]?.id ?? 0);
  const [sortBy, setSortBy] = useState<'name' | 'index'>('name');
  const fileRef = useRef<HTMLInputElement>(null);

  const previewCourse = courses.find((c) => c.id === previewCourseId) ?? courses[0];
  const previewTee =
    previewCourse?.tees.find((t) => t.id === previewTeeId) ?? previewCourse?.tees[0];

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const base = !q
      ? players
      : players.filter(
          (p) =>
            `${p.firstName} ${p.lastName}`.toLowerCase().includes(q) ||
            p.ghinNumber.toLowerCase().includes(q) ||
            p.divisionTag.toLowerCase().includes(q)
        );
    return [...base].sort((a, b) => {
      if (sortBy === 'index') {
        return (a.handicapIndex ?? 999) - (b.handicapIndex ?? 999) || a.lastName.localeCompare(b.lastName);
      }
      return a.lastName.localeCompare(b.lastName) || a.firstName.localeCompare(b.firstName);
    });
  }, [players, search, sortBy]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.firstName.trim() || !form.lastName.trim()) return;
    if (editingId) {
      await api.updatePlayer(editingId, form);
    } else {
      await api.createPlayer(form);
    }
    setShowForm(false);
    setEditingId(null);
    setForm(EMPTY_PLAYER);
    await onRefresh();
  };

  const handleEdit = (p: Player) => {
    setEditingId(p.id);
    setForm({ ...p });
    setShowForm(true);
  };

  const handleCsvUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    Papa.parse<Record<string, string>>(file, {
      header: true,
      skipEmptyLines: true,
      complete: async (results) => {
        const mapped: Omit<Player, 'id'>[] = [];
        for (const row of results.data) {
          // Support common GHIN & custom league CSV column headers
          const norm: Record<string, string> = {};
          for (const [k, v] of Object.entries(row)) {
            norm[k.trim().toLowerCase().replace(/[^a-z0-9]/g, '')] = String(v ?? '').trim();
          }

          let firstName = norm.firstname || norm.first || '';
          let lastName = norm.lastname || norm.last || '';
          if (!firstName && !lastName && (norm.name || norm.playername || norm.golfer)) {
            const full = norm.name || norm.playername || norm.golfer;
            if (full.includes(',')) {
              const [l, f] = full.split(',').map((s) => s.trim());
              lastName = l;
              firstName = f;
            } else {
              const parts = full.split(/\s+/);
              firstName = parts[0] || '';
              lastName = parts.slice(1).join(' ') || 'Player';
            }
          }
          if (!firstName && !lastName) continue;

          const idxRaw =
            norm.handicapindex || norm.hcpindex || norm.index || norm.hi || norm.handicap || '';
          const parsedIdx = parseHandicapInput(idxRaw);

          const customRaw = norm.customhandicap || norm.coursehandicap || norm.leaguehandicap || '';
          const parsedCustom = parseHandicapInput(customRaw);

          const genderVal = (norm.gender || norm.sex || 'M').toUpperCase().startsWith('F') ? 'F' : 'M';

          mapped.push({
            firstName,
            lastName,
            email: norm.email || '',
            phone: norm.phone || '',
            ghinNumber: norm.ghin || norm.ghinnumber || norm.ghinid || norm.memberid || '',
            gender: genderVal,
            divisionTag: norm.division || norm.flight || 'Open',
            handicapIndex: parsedIdx,
            customHandicap: parsedCustom,
            useCustomHandicap: parsedCustom !== null && parsedIdx === null,
            homeCourseId: null,
            homeTeeId: null,
            notes: norm.notes || '',
          });
        }

        if (mapped.length === 0) {
          setImportMsg('No valid player rows found. Include First Name / Last Name (or Name) columns.');
          return;
        }
        const res = await api.importPlayers(mapped);
        setImportMsg(`Imported ${res.imported} new players, updated ${res.updated} existing players.`);
        await onRefresh();
      },
    });
    e.target.value = '';
  };

  const downloadCsvTemplate = () => {
    const csv = [
      'First Name,Last Name,GHIN,Handicap Index,Custom Handicap,Gender,Division,Email',
      'John,Doe,1234567,8.4,,M,Open,john@example.com',
      'Jane,Smith,7654321,14.2,15,F,Ladies,jane@example.com',
    ].join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'new-tpp-roster-template.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const selectedHomeCourse = courses.find((c) => c.id === form.homeCourseId);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Player Roster</h1>
          <p className="text-sm text-slate-500">
            Manage golfers, WHS Handicap Indexes, custom league handicaps, or import GHIN / spreadsheet CSVs.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={downloadCsvTemplate}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-4 w-4" /> CSV Template
          </button>
          <button
            onClick={() => fileRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-700 bg-white px-3 py-2 text-sm font-semibold text-emerald-800 hover:bg-emerald-50"
          >
            <Upload className="h-4 w-4" /> Import CSV / GHIN
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={handleCsvUpload}
          />
          <button
            onClick={() => {
              setEditingId(null);
              setForm(EMPTY_PLAYER);
              setShowForm(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800"
          >
            <Plus className="h-4 w-4" /> Add Player
          </button>
        </div>
      </div>

      {importMsg && (
        <div className="flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-900">
          <span>{importMsg}</span>
          <button onClick={() => setImportMsg(null)} className="text-xs font-semibold underline">
            Dismiss
          </button>
        </div>
      )}

      {showForm && (
        <form
          onSubmit={handleSave}
          className="rounded-xl border border-emerald-200 bg-white p-5 shadow-sm"
        >
          <h2 className="mb-4 text-base font-bold text-slate-800">
            {editingId ? 'Edit Player' : 'Add New Player'}
          </h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
            <div>
              <label className="block text-xs font-medium text-slate-600">First Name *</label>
              <input
                type="text"
                required
                value={form.firstName}
                onChange={(e) => setForm({ ...form, firstName: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600">Last Name *</label>
              <input
                type="text"
                required
                value={form.lastName}
                onChange={(e) => setForm({ ...form, lastName: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600">GHIN # (Optional)</label>
              <input
                type="text"
                value={form.ghinNumber}
                onChange={(e) => setForm({ ...form, ghinNumber: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600">Gender &amp; Division</label>
              <div className="mt-1 flex gap-2">
                <select
                  value={form.gender}
                  onChange={(e) => setForm({ ...form, gender: e.target.value as 'M' | 'F' })}
                  className="w-20 rounded-lg border border-slate-300 px-2 py-2 text-sm"
                >
                  <option value="M">M</option>
                  <option value="F">F</option>
                </select>
                <input
                  type="text"
                  value={form.divisionTag}
                  onChange={(e) => setForm({ ...form, divisionTag: e.target.value })}
                  placeholder="Open / Senior"
                  className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600">
                WHS Handicap Index (type +1.2 for plus)
              </label>
              <HandicapInput
                value={form.handicapIndex}
                onChange={(val) => setForm({ ...form, handicapIndex: val })}
                placeholder="e.g. 12.4 or +1.2"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600">
                Custom League Handicap
              </label>
              <HandicapInput
                value={form.customHandicap}
                onChange={(val) => setForm({ ...form, customHandicap: val })}
                placeholder="e.g. 14 or +2"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex items-end pb-2">
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={form.useCustomHandicap}
                  onChange={(e) => setForm({ ...form, useCustomHandicap: e.target.checked })}
                  className="h-4 w-4 rounded text-emerald-700"
                />
                Default to Custom Handicap
              </label>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600">Email</label>
              <input
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600">Home Course</label>
              <select
                value={form.homeCourseId ?? ''}
                onChange={(e) =>
                  setForm({
                    ...form,
                    homeCourseId: e.target.value ? Number(e.target.value) : null,
                    homeTeeId: null,
                  })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">None</option>
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600">Home Tee</label>
              <select
                value={form.homeTeeId ?? ''}
                onChange={(e) =>
                  setForm({ ...form, homeTeeId: e.target.value ? Number(e.target.value) : null })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">Default</option>
                {selectedHomeCourse?.tees.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="mt-4 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-emerald-700 px-4 py-1.5 text-sm font-semibold text-white hover:bg-emerald-800"
            >
              {editingId ? 'Save Changes' : 'Add Player'}
            </button>
          </div>
        </form>
      )}

      {/* Search, Sort & Course Handicap Preview Bar */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4">
          <div className="relative w-full max-w-xs">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, GHIN #, or division..."
              className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-semibold text-slate-600">Sort:</span>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'name' | 'index')}
              className="rounded-lg border border-slate-300 px-2.5 py-1.5 font-medium"
            >
              <option value="name">Name (A–Z)</option>
              <option value="index">Handicap (Low → High)</option>
            </select>
            {courses.length > 0 && (
              <>
                <span className="ml-2 font-semibold text-slate-600">CH Tee:</span>
                <select
                  value={previewCourse?.id ?? ''}
                  onChange={(e) => {
                    const cid = Number(e.target.value);
                    setPreviewCourseId(cid);
                    const c = courses.find((cr) => cr.id === cid);
                    setPreviewTeeId(c?.tees[0]?.id ?? 0);
                  }}
                  className="rounded-lg border border-slate-300 px-2 py-1.5"
                >
                  {courses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <select
                  value={previewTee?.id ?? ''}
                  onChange={(e) => setPreviewTeeId(Number(e.target.value))}
                  className="rounded-lg border border-slate-300 px-2 py-1.5"
                >
                  {previewCourse?.tees.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.courseRating}/{t.slopeRating})
                    </option>
                  ))}
                </select>
              </>
            )}
            <span className="ml-2 font-medium text-slate-500">{filtered.length} players</span>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Player</th>
                <th className="px-4 py-3">GHIN #</th>
                <th className="px-4 py-3">Gender / Div</th>
                <th className="px-4 py-3 text-right">Index</th>
                <th className="px-4 py-3 text-right">CH</th>
                <th className="px-4 py-3 text-right">Custom Hcp</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                    No players found. Add players manually or import a CSV file.
                  </td>
                </tr>
              ) : (
                filtered.map((p) => {
                  const playerTee =
                    previewTee ??
                    courses
                      .find((c) => c.id === p.homeCourseId)
                      ?.tees.find((t) => t.id === p.homeTeeId);
                  const chVal = p.useCustomHandicap && p.customHandicap !== null
                    ? Math.round(p.customHandicap)
                    : playerTee && p.handicapIndex !== null
                    ? calculateCourseHandicap(
                        p.handicapIndex,
                        playerTee,
                        previewCourse?.holesCount ?? 18
                      )
                    : null;

                  return (
                    <tr key={p.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-semibold text-slate-900">
                        {p.lastName}, {p.firstName}
                        {p.email && <div className="text-xs font-normal text-slate-400">{p.email}</div>}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-600">{p.ghinNumber || '—'}</td>
                      <td className="px-4 py-3 text-slate-600">
                        {p.gender} • {p.divisionTag || 'Open'}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-medium">
                        {formatHandicapIndex(p.handicapIndex)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-bold text-emerald-800">
                        {formatCourseHandicap(chVal)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono">
                        {p.customHandicap !== null ? (
                          <span
                            className={`rounded px-2 py-0.5 text-xs font-semibold ${
                              p.useCustomHandicap
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {formatCourseHandicap(Math.round(p.customHandicap))}
                            {p.useCustomHandicap ? ' (Active)' : ''}
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          onClick={() => handleEdit(p)}
                          className="mr-1 rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                        >
                          <Edit3 className="h-4 w-4" />
                        </button>
                        <button
                          onClick={async () => {
                            if (confirm(`Delete ${p.firstName} ${p.lastName}?`)) {
                              await api.deletePlayer(p.id);
                              await onRefresh();
                            }
                          }}
                          className="rounded p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
