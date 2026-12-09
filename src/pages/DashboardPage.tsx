import React, { useState } from 'react';
import {
  Course,
  DEFAULT_PAYOUT_CONFIG,
  DEFAULT_STABLEFORD_POINTS,
  FORMAT_DEFINITIONS,
  GolfEvent,
  TournamentFormat,
} from '@shared/types';
import { api } from '../api';
import { Plus, Trophy, Calendar, Sparkles, Trash2, ArrowRight } from 'lucide-react';

interface DashboardPageProps {
  events: GolfEvent[];
  courses: Course[];
  onOpenEvent: (eventId: number) => Promise<void>;
  onRefresh: () => Promise<void>;
}

export const DashboardPage: React.FC<DashboardPageProps> = ({
  events,
  courses,
  onOpenEvent,
  onRefresh,
}) => {
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [startDate, setStartDate] = useState(new Date().toISOString().slice(0, 10));
  const [roundCount, setRoundCount] = useState(1);
  const [format, setFormat] = useState<TournamentFormat>('stroke_individual');
  const [selectedCourseIds, setSelectedCourseIds] = useState<number[]>(
    courses[0] ? [courses[0].id] : []
  );
  const [payoutEnabled, setPayoutEnabled] = useState(true);
  const [totalPurse, setTotalPurse] = useState(1000);
  const [seeding, setSeeding] = useState(false);

  const selectedFmtDef = FORMAT_DEFINITIONS.find((f) => f.id === format)!;

  const toggleCourse = (cid: number) => {
    setSelectedCourseIds((prev) =>
      prev.includes(cid) ? prev.filter((id) => id !== cid) : [...prev, cid]
    );
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const venueCourseIds = selectedCourseIds.map((cid) => {
      const c = courses.find((cr) => cr.id === cid);
      return { courseId: cid, label: c?.name ?? `Venue ${cid}` };
    });

    const bundle = await api.createEvent({
      name: name.trim(),
      subtitle: subtitle.trim(),
      startDate,
      endDate: startDate,
      status: 'active',
      primaryFormat: format,
      handicapMode: 'whs',
      handicapAllowancePct: selectedFmtDef.defaultAllowancePct,
      teamSize: selectedFmtDef.defaultTeamSize,
      bestBallCount: 1,
      skinsGrossEnabled: true,
      skinsNetEnabled: true,
      skinsCarryover: false,
      skinsScope: 'field',
      skinsGrossPot: 200,
      skinsNetPot: 200,
      skinsNetMaxHandicap: 24,
      payoutEnabled,
      payoutConfig: {
        ...DEFAULT_PAYOUT_CONFIG,
        totalPurse,
      },
      stablefordPoints: DEFAULT_STABLEFORD_POINTS,
      quotaBase: 36,
      tieBreakerMode: 'match_of_cards',
      venueCourseIds,
      roundCount,
    });
    setShowCreate(false);
    setName('');
    setSubtitle('');
    await onRefresh();
    await onOpenEvent(bundle.event.id);
  };

  const handleSeedDemo = async () => {
    setSeeding(true);
    try {
      const res = await api.seedDemo();
      await onRefresh();
      await onOpenEvent(res.eventId);
    } finally {
      setSeeding(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Tournaments</h1>
          <p className="text-sm text-slate-500">
            Create single or multi-venue golf tournaments, manage pairings, scorecards, skins, and payouts.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={handleSeedDemo}
            disabled={seeding}
            className="inline-flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2 text-sm font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
          >
            <Sparkles className="h-4 w-4 text-amber-600" />
            {seeding ? 'Loading Demo...' : 'Load Sample 2-Venue Tournament'}
          </button>
          <button
            onClick={() => {
              if (courses.length > 0 && selectedCourseIds.length === 0) {
                setSelectedCourseIds([courses[0].id]);
              }
              setShowCreate(true);
            }}
            className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-emerald-800"
          >
            <Plus className="h-4 w-4" /> New Tournament
          </button>
        </div>
      </div>

      {showCreate && (
        <form
          onSubmit={handleCreate}
          className="rounded-xl border border-emerald-200 bg-white p-6 shadow-sm"
        >
          <h2 className="mb-4 text-lg font-bold text-slate-900">Create New Tournament</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-600">Tournament Name *</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. 2026 Club Member-Member"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600">Start Date</label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-600">Subtitle / Notes</label>
              <input
                type="text"
                value={subtitle}
                onChange={(e) => setSubtitle(e.target.value)}
                placeholder="Optional header shown on scorecards & cart signs"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600">Number of Rounds</label>
              <input
                type="number"
                min={1}
                max={10}
                value={roundCount}
                onChange={(e) => setRoundCount(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-600">Primary Format</label>
              <select
                value={format}
                onChange={(e) => setFormat(e.target.value as TournamentFormat)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                {FORMAT_DEFINITIONS.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.label} — {f.description}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600">
                Payout Management (Optional)
              </label>
              <div className="mt-2 flex items-center gap-3">
                <label className="inline-flex items-center gap-2 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    checked={payoutEnabled}
                    onChange={(e) => setPayoutEnabled(e.target.checked)}
                    className="h-4 w-4 rounded text-emerald-700"
                  />
                  Enable Purse
                </label>
                {payoutEnabled && (
                  <input
                    type="number"
                    min={0}
                    step={10}
                    value={totalPurse}
                    onChange={(e) => setTotalPurse(Number(e.target.value))}
                    className="w-28 rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                    placeholder="$ Purse"
                  />
                )}
              </div>
            </div>
          </div>

          <div className="mt-4">
            <label className="block text-xs font-medium text-slate-600">
              Venues / Courses Used in This Event (Select 1 or Multiple)
            </label>
            {courses.length === 0 ? (
              <p className="mt-1 text-xs text-amber-700">
                No courses created yet. You can create courses in the Courses tab and attach them later.
              </p>
            ) : (
              <div className="mt-2 flex flex-wrap gap-2">
                {courses.map((c) => {
                  const active = selectedCourseIds.includes(c.id);
                  return (
                    <button
                      type="button"
                      key={c.id}
                      onClick={() => toggleCourse(c.id)}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                        active
                          ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                          : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {active ? '✓ ' : '+ '}
                      {c.name}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="mt-5 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-emerald-700 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-800"
            >
              Create &amp; Open Tournament
            </button>
          </div>
        </form>
      )}

      {events.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center">
          <Trophy className="mx-auto h-10 w-10 text-emerald-600/70" />
          <h3 className="mt-3 text-lg font-semibold text-slate-900">No Tournaments Yet</h3>
          <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">
            Click <strong>New Tournament</strong> to set up an event from scratch, or click{' '}
            <strong>Load Sample 2-Venue Tournament</strong> to explore a pre-built multi-course event.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {events.map((ev) => {
            const fmt = FORMAT_DEFINITIONS.find((f) => f.id === ev.primaryFormat);
            return (
              <div
                key={ev.id}
                className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-emerald-400"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
                      {fmt?.label ?? ev.primaryFormat}
                    </span>
                    <button
                      onClick={async () => {
                        if (confirm(`Delete tournament "${ev.name}"?`)) {
                          await api.deleteEvent(ev.id);
                          await onRefresh();
                        }
                      }}
                      className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      title="Delete Tournament"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                  <h3 className="mt-2.5 text-lg font-bold text-slate-900">{ev.name}</h3>
                  {ev.subtitle && <p className="mt-0.5 text-xs text-slate-500">{ev.subtitle}</p>}

                  <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-slate-600">
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="h-3.5 w-3.5" /> {ev.startDate}
                    </span>
                    {ev.skinsGrossEnabled && (
                      <span className="rounded bg-slate-100 px-2 py-0.5 font-medium">Gross Skins</span>
                    )}
                    {ev.skinsNetEnabled && (
                      <span className="rounded bg-slate-100 px-2 py-0.5 font-medium">Net Skins</span>
                    )}
                    {ev.payoutEnabled && (
                      <span className="rounded bg-amber-50 px-2 py-0.5 font-medium text-amber-800">
                        Purse: ${ev.payoutConfig.totalPurse.toLocaleString()}
                      </span>
                    )}
                  </div>
                </div>

                <button
                  onClick={() => onOpenEvent(ev.id)}
                  className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
                >
                  Open Tournament <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
