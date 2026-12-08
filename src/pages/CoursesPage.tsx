import React, { useRef, useState } from 'react';
import { Course, Tee } from '@shared/types';
import { api } from '../api';
import { Plus, Trash2, MapPin, Flag, CheckCircle2, AlertTriangle, Download, Upload } from 'lucide-react';

interface CoursesPageProps {
  courses: Course[];
  onRefresh: () => Promise<void>;
}

const DEFAULT_PARS = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 4, 3, 5, 4, 4, 3, 4, 5];
const DEFAULT_SI = [1, 3, 5, 7, 9, 11, 13, 15, 17, 2, 4, 6, 8, 10, 12, 14, 16, 18];
const DEFAULT_YARDS = [390, 410, 175, 520, 400, 380, 160, 430, 510, 395, 415, 185, 535, 405, 375, 165, 420, 515];

export const CoursesPage: React.FC<CoursesPageProps> = ({ courses, onRefresh }) => {
  const [selectedId, setSelectedId] = useState<number | null>(courses[0]?.id ?? null);
  const [showNewCourse, setShowNewCourse] = useState(false);
  const [newName, setNewName] = useState('');
  const [newCity, setNewCity] = useState('');
  const [newState, setNewState] = useState('');
  const [newHoles, setNewHoles] = useState<9 | 18>(18);
  const [editingTee, setEditingTee] = useState<Tee | null>(null);
  const [newTeeMode, setNewTeeMode] = useState(false);
  const [transferMsg, setTransferMsg] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);

  const selectedCourse = courses.find((c) => c.id === selectedId) ?? courses[0] ?? null;

  const exportCoursePack = (list: Course[], filename: string) => {
    const payload = {
      format: 'new-tpp-courses-v1',
      exportedAt: new Date().toISOString(),
      courses: list.map((c) => ({
        name: c.name,
        city: c.city,
        state: c.state,
        holesCount: c.holesCount,
        notes: c.notes,
        tees: c.tees.map((t) => ({
          name: t.name,
          color: t.color,
          gender: t.gender,
          courseRating: t.courseRating,
          slopeRating: t.slopeRating,
          parTotal: t.parTotal,
          pars: t.pars,
          strokeIndex: t.strokeIndex,
          yardages: t.yardages,
        })),
      })),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportCoursePack = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const list = Array.isArray(parsed) ? parsed : parsed.courses;
      if (!Array.isArray(list) || list.length === 0) {
        setTransferMsg('No valid courses found in that file.');
        return;
      }
      const res = await api.importCourses(list);
      setTransferMsg(
        `Imported ${res.coursesAdded} new course(s), updated ${res.coursesUpdated} course(s), added ${res.teesAdded} tee set(s), updated ${res.teesUpdated} tee set(s).`
      );
      await onRefresh();
    } catch {
      setTransferMsg('Could not read file. Please select a valid New TPP course export (.json).');
    } finally {
      e.target.value = '';
    }
  };

  const handleCreateCourse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    const created = await api.createCourse({
      name: newName.trim(),
      city: newCity.trim(),
      state: newState.trim(),
      holesCount: newHoles,
      notes: '',
      tees: [
        {
          name: 'White',
          color: '#cbd5e1',
          gender: 'Any',
          courseRating: newHoles === 18 ? 71.2 : 35.6,
          slopeRating: 124,
          parTotal: newHoles === 18 ? 72 : 36,
          pars: DEFAULT_PARS.slice(0, newHoles),
          strokeIndex: newHoles === 18 ? DEFAULT_SI : [1, 3, 5, 7, 9, 2, 4, 6, 8],
          yardages: DEFAULT_YARDS.slice(0, newHoles),
        },
      ],
    });
    setNewName('');
    setNewCity('');
    setNewState('');
    setShowNewCourse(false);
    await onRefresh();
    setSelectedId(created.id);
  };

  const handleDeleteCourse = async (id: number) => {
    if (!confirm('Delete this course and all its tee sets?')) return;
    await api.deleteCourse(id);
    await onRefresh();
    setSelectedId(null);
  };

  const startNewTee = () => {
    if (!selectedCourse) return;
    const hc = selectedCourse.holesCount;
    setNewTeeMode(true);
    setEditingTee({
      id: 0,
      courseId: selectedCourse.id,
      name: 'Blue',
      color: '#1d4ed8',
      gender: 'M',
      courseRating: hc === 18 ? 72.5 : 36.2,
      slopeRating: 130,
      parTotal: hc === 18 ? 72 : 36,
      pars: DEFAULT_PARS.slice(0, hc),
      strokeIndex: hc === 18 ? DEFAULT_SI : [1, 3, 5, 7, 9, 2, 4, 6, 8],
      yardages: DEFAULT_YARDS.slice(0, hc),
    });
  };

  const handleSaveTee = async () => {
    if (!editingTee || !selectedCourse) return;
    const parTotal = editingTee.pars.reduce((a, b) => a + Number(b || 0), 0);
    if (newTeeMode) {
      await api.addTee(selectedCourse.id, { ...editingTee, parTotal });
    } else {
      await api.updateTee(editingTee.id, { ...editingTee, parTotal });
    }
    setEditingTee(null);
    setNewTeeMode(false);
    await onRefresh();
  };

  const validateStrokeIndexes = (si: number[], holesCount: number) => {
    const slice = si.slice(0, holesCount);
    const set = new Set(slice);
    const allInRange = slice.every((n) => n >= 1 && n <= holesCount);
    return allInRange && set.size === holesCount;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Courses &amp; Venues</h1>
          <p className="text-sm text-slate-500">
            Configure course pars, slope/course ratings, and hole stroke indexes (1–18), or share course packs.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {courses.length > 0 && (
            <button
              onClick={() => exportCoursePack(courses, 'new-tpp-all-courses.json')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-4 w-4" /> Export All Courses
            </button>
          )}
          <button
            onClick={() => importInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-700 bg-white px-3 py-2 text-sm font-semibold text-emerald-800 hover:bg-emerald-50"
          >
            <Upload className="h-4 w-4" /> Import Course Pack
          </button>
          <input
            ref={importInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={handleImportCoursePack}
          />
          <button
            onClick={() => setShowNewCourse(true)}
            className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-emerald-800"
          >
            <Plus className="h-4 w-4" /> Add Course / Venue
          </button>
        </div>
      </div>

      {transferMsg && (
        <div className="flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-900">
          <span>{transferMsg}</span>
          <button onClick={() => setTransferMsg(null)} className="text-xs font-semibold underline">
            Dismiss
          </button>
        </div>
      )}

      {showNewCourse && (
        <form
          onSubmit={handleCreateCourse}
          className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-5 shadow-sm"
        >
          <h2 className="mb-3 text-base font-semibold text-slate-800">New Golf Course / Venue</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-600">Course Name *</label>
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="e.g., Pine Ridge — North Course"
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600">City</label>
              <input
                type="text"
                value={newCity}
                onChange={(e) => setNewCity(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600">State / Holes</label>
              <div className="mt-1 flex gap-2">
                <input
                  type="text"
                  value={newState}
                  onChange={(e) => setNewState(e.target.value)}
                  placeholder="KY"
                  className="w-20 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                />
                <select
                  value={newHoles}
                  onChange={(e) => setNewHoles(Number(e.target.value) as 9 | 18)}
                  className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  <option value={18}>18 Holes</option>
                  <option value={9}>9 Holes</option>
                </select>
              </div>
            </div>
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowNewCourse(false)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-emerald-700 px-4 py-1.5 text-sm font-semibold text-white hover:bg-emerald-800"
            >
              Create Course
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Course List */}
        <div className="space-y-2 lg:col-span-4">
          {courses.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
              No courses added yet. Add a course above or load the Demo Tournament from the Dashboard.
            </div>
          ) : (
            courses.map((c) => (
              <button
                key={c.id}
                onClick={() => {
                  setSelectedId(c.id);
                  setEditingTee(null);
                }}
                className={`w-full rounded-xl border p-4 text-left transition ${
                  selectedCourse?.id === c.id
                    ? 'border-emerald-600 bg-emerald-50/70 ring-1 ring-emerald-600'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-semibold text-slate-900">{c.name}</div>
                    <div className="mt-1 flex items-center gap-2 text-xs text-slate-500">
                      <MapPin className="h-3.5 w-3.5" />
                      <span>{[c.city, c.state].filter(Boolean).join(', ') || 'Local Venue'}</span>
                      <span>•</span>
                      <span>{c.holesCount} holes</span>
                    </div>
                  </div>
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                    {c.tees.length} {c.tees.length === 1 ? 'tee' : 'tees'}
                  </span>
                </div>
              </button>
            ))
          )}
        </div>

        {/* Right Course Details & Tees */}
        <div className="lg:col-span-8">
          {selectedCourse ? (
            <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
                <div>
                  <h2 className="text-xl font-bold text-slate-900">{selectedCourse.name}</h2>
                  <p className="text-sm text-slate-500">
                    {[selectedCourse.city, selectedCourse.state].filter(Boolean).join(', ')} •{' '}
                    {selectedCourse.holesCount} Holes
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={() => {
                      const slug = selectedCourse.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
                      exportCoursePack([selectedCourse], `${slug}-course.json`);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Download className="h-3.5 w-3.5" /> Export Course
                  </button>
                  <button
                    onClick={startNewTee}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
                  >
                    <Plus className="h-3.5 w-3.5" /> Add Tee Set
                  </button>
                  <button
                    onClick={() => handleDeleteCourse(selectedCourse.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Delete Course
                  </button>
                </div>
              </div>

              {/* Tee List */}
              <div className="mt-4 space-y-3">
                {selectedCourse.tees.map((t) => {
                  const siValid = validateStrokeIndexes(t.strokeIndex, selectedCourse.holesCount);
                  return (
                    <div
                      key={t.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 p-3 hover:bg-slate-50"
                    >
                      <div className="flex items-center gap-3">
                        <span
                          className="h-4 w-4 rounded-full border border-slate-300"
                          style={{ backgroundColor: t.color }}
                        />
                        <div>
                          <div className="font-semibold text-slate-900">
                            {t.name}{' '}
                            <span className="ml-1 text-xs font-normal text-slate-500">
                              ({t.gender === 'Any' ? 'Unisex' : t.gender})
                            </span>
                          </div>
                          <div className="text-xs text-slate-600">
                            Par <strong>{t.parTotal}</strong> • Rating <strong>{t.courseRating}</strong> •
                            Slope <strong>{t.slopeRating}</strong>
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        {siValid ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">
                            <CheckCircle2 className="h-3 w-3" /> SI Valid
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700">
                            <AlertTriangle className="h-3 w-3" /> Check Stroke Index
                          </span>
                        )}
                        <button
                          onClick={() => {
                            setNewTeeMode(false);
                            setEditingTee({ ...t });
                          }}
                          className="rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                        >
                          Edit Holes / Ratings
                        </button>
                        <button
                          onClick={async () => {
                            if (confirm(`Delete tee "${t.name}"?`)) {
                              await api.deleteTee(t.id);
                              await onRefresh();
                            }
                          }}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Tee Editor */}
              {editingTee && (
                <div className="mt-6 rounded-xl border border-emerald-200 bg-slate-50 p-4">
                  <div className="mb-3 flex items-center justify-between">
                    <h3 className="flex items-center gap-2 text-sm font-bold text-slate-800">
                      <Flag className="h-4 w-4 text-emerald-700" />
                      {newTeeMode ? 'Create Tee Set' : `Editing Tee: ${editingTee.name}`}
                    </h3>
                    {!validateStrokeIndexes(editingTee.strokeIndex, selectedCourse.holesCount) && (
                      <span className="text-xs font-medium text-amber-700">
                        Tip: Stroke indexes should contain each number 1–{selectedCourse.holesCount} once.
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                    <div className="col-span-2 sm:col-span-1">
                      <label className="block text-xs font-medium text-slate-600">Tee Name</label>
                      <input
                        type="text"
                        value={editingTee.name}
                        onChange={(e) => setEditingTee({ ...editingTee, name: e.target.value })}
                        className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600">Gender</label>
                      <select
                        value={editingTee.gender}
                        onChange={(e) =>
                          setEditingTee({ ...editingTee, gender: e.target.value as 'M' | 'F' | 'Any' })
                        }
                        className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                      >
                        <option value="M">Men (M)</option>
                        <option value="F">Women (F)</option>
                        <option value="Any">Any</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600">Course Rating</label>
                      <input
                        type="number"
                        step="0.1"
                        value={editingTee.courseRating}
                        onChange={(e) =>
                          setEditingTee({ ...editingTee, courseRating: Number(e.target.value) })
                        }
                        className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600">Slope Rating</label>
                      <input
                        type="number"
                        value={editingTee.slopeRating}
                        onChange={(e) =>
                          setEditingTee({ ...editingTee, slopeRating: Number(e.target.value) })
                        }
                        className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600">Color</label>
                      <input
                        type="color"
                        value={editingTee.color}
                        onChange={(e) => setEditingTee({ ...editingTee, color: e.target.value })}
                        className="mt-1 h-9 w-full rounded border border-slate-300 bg-white p-1"
                      />
                    </div>
                  </div>

                  {/* 18-hole / 9-hole Grid */}
                  <div className="mt-4 overflow-x-auto">
                    <table className="w-full border-collapse text-center text-xs">
                      <thead>
                        <tr className="bg-slate-200 text-slate-700">
                          <th className="border border-slate-300 px-2 py-1 text-left">Hole</th>
                          {Array.from({ length: selectedCourse.holesCount }, (_, i) => (
                            <th key={i} className="border border-slate-300 px-1.5 py-1">
                              {i + 1}
                            </th>
                          ))}
                          <th className="border border-slate-300 px-2 py-1 font-bold">Tot</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr>
                          <td className="border border-slate-300 bg-white px-2 py-1 text-left font-semibold">
                            Par
                          </td>
                          {Array.from({ length: selectedCourse.holesCount }, (_, i) => (
                            <td key={i} className="border border-slate-300 bg-white p-0.5">
                              <input
                                type="number"
                                min={3}
                                max={6}
                                value={editingTee.pars[i] ?? 4}
                                onChange={(e) => {
                                  const next = [...editingTee.pars];
                                  next[i] = Number(e.target.value);
                                  setEditingTee({ ...editingTee, pars: next });
                                }}
                                className="w-10 rounded py-0.5 text-center text-xs focus:bg-emerald-50 focus:outline-none"
                              />
                            </td>
                          ))}
                          <td className="border border-slate-300 bg-slate-100 px-2 py-1 font-bold">
                            {editingTee.pars
                              .slice(0, selectedCourse.holesCount)
                              .reduce((a, b) => a + Number(b || 0), 0)}
                          </td>
                        </tr>
                        <tr>
                          <td className="border border-slate-300 bg-white px-2 py-1 text-left font-semibold">
                            Hcp (SI)
                          </td>
                          {Array.from({ length: selectedCourse.holesCount }, (_, i) => (
                            <td key={i} className="border border-slate-300 bg-white p-0.5">
                              <input
                                type="number"
                                min={1}
                                max={selectedCourse.holesCount}
                                value={editingTee.strokeIndex[i] ?? i + 1}
                                onChange={(e) => {
                                  const next = [...editingTee.strokeIndex];
                                  next[i] = Number(e.target.value);
                                  setEditingTee({ ...editingTee, strokeIndex: next });
                                }}
                                className="w-10 rounded py-0.5 text-center text-xs focus:bg-emerald-50 focus:outline-none"
                              />
                            </td>
                          ))}
                          <td className="border border-slate-300 bg-slate-100 px-2 py-1 text-slate-400">—</td>
                        </tr>
                        <tr>
                          <td className="border border-slate-300 bg-white px-2 py-1 text-left font-semibold">
                            Yards
                          </td>
                          {Array.from({ length: selectedCourse.holesCount }, (_, i) => (
                            <td key={i} className="border border-slate-300 bg-white p-0.5">
                              <input
                                type="number"
                                value={editingTee.yardages[i] ?? 380}
                                onChange={(e) => {
                                  const next = [...editingTee.yardages];
                                  next[i] = Number(e.target.value);
                                  setEditingTee({ ...editingTee, yardages: next });
                                }}
                                className="w-11 rounded py-0.5 text-center text-xs focus:bg-emerald-50 focus:outline-none"
                              />
                            </td>
                          ))}
                          <td className="border border-slate-300 bg-slate-100 px-2 py-1 font-bold">
                            {editingTee.yardages
                              .slice(0, selectedCourse.holesCount)
                              .reduce((a, b) => a + Number(b || 0), 0)}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>

                  <div className="mt-4 flex justify-end gap-2">
                    <button
                      onClick={() => {
                        setEditingTee(null);
                        setNewTeeMode(false);
                      }}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
                    >
                      Cancel
                    </button>
                    <button
                      onClick={handleSaveTee}
                      className="rounded-lg bg-emerald-700 px-4 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
                    >
                      Save Tee Set
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 bg-white p-12 text-center text-sm text-slate-500">
              Select a course to view and edit its tee sets.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
