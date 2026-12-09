import React, { useState } from 'react';
import {
  Course,
  EventBundle,
  FORMAT_DEFINITIONS,
  TournamentFormat,
} from '@shared/types';
import { generatePlaceWeights } from '@shared/golfEngine';
import { api } from '../api';
import { Plus, Trash2, Save, DollarSign, Layers, MapPin, Calendar } from 'lucide-react';

interface EventSetupTabProps {
  bundle: EventBundle;
  courses: Course[];
  onRefresh: () => Promise<void>;
}

export const EventSetupTab: React.FC<EventSetupTabProps> = ({ bundle, courses, onRefresh }) => {
  const [ev, setEv] = useState(bundle.event);
  const [saving, setSaving] = useState(false);
  const [savedBanner, setSavedBanner] = useState(false);

  // Add Venue
  const [newVenueCourseId, setNewVenueCourseId] = useState<number>(courses[0]?.id ?? 0);
  const [newVenueLabel, setNewVenueLabel] = useState('');

  // Auto-flight
  const [autoFlightCount, setAutoFlightCount] = useState(Math.max(2, bundle.flights.length || 2));

  const saveEvent = async () => {
    setSaving(true);
    try {
      await api.updateEvent(ev.id, ev);
      await onRefresh();
      setSavedBanner(true);
      setTimeout(() => setSavedBanner(false), 2000);
    } finally {
      setSaving(false);
    }
  };

  const fmtDef = FORMAT_DEFINITIONS.find((f) => f.id === ev.primaryFormat);

  const handleUpdateFlightPayPct = async (flightId: number, payFieldPct: number) => {
    const f = bundle.flights.find((fl) => fl.id === flightId);
    if (!f) return;
    await api.upsertFlight(ev.id, { ...f, payFieldPct });
    setEv((prev) => ({
      ...prev,
      payoutConfig: {
        ...prev.payoutConfig,
        flightSettings: {
          ...prev.payoutConfig.flightSettings,
          [flightId]: {
            ...prev.payoutConfig.flightSettings[flightId],
            payFieldPct,
          },
        },
      },
    }));
    await onRefresh();
  };

  return (
    <div className="space-y-6">
      {/* Top Save Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-5 py-3.5 shadow-sm">
        <div>
          <h2 className="text-base font-bold text-slate-900">Tournament Settings &amp; Rules</h2>
          <p className="text-xs text-slate-500">
            Configure format, multi-venue courses, flights, skins, and optional purse payouts.
          </p>
        </div>
        <div className="flex items-center gap-3">
          {savedBanner && <span className="text-xs font-semibold text-emerald-700">Saved!</span>}
          <button
            onClick={saveEvent}
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
          >
            <Save className="h-4 w-4" /> {saving ? 'Saving...' : 'Save Settings'}
          </button>
        </div>
      </div>

      {/* Format & Handicapping */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h3 className="mb-3 text-sm font-bold uppercase tracking-wide text-slate-700">
            Format &amp; Handicaps
          </h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-600">Tournament Name</label>
              <input
                type="text"
                value={ev.name}
                onChange={(e) => setEv({ ...ev, name: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-600">Subtitle / Header</label>
              <input
                type="text"
                value={ev.subtitle}
                onChange={(e) => setEv({ ...ev, subtitle: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600">Primary Format</label>
              <select
                value={ev.primaryFormat}
                onChange={(e) => {
                  const nextFmt = e.target.value as TournamentFormat;
                  const def = FORMAT_DEFINITIONS.find((d) => d.id === nextFmt);
                  setEv({
                    ...ev,
                    primaryFormat: nextFmt,
                    handicapAllowancePct: def?.defaultAllowancePct ?? ev.handicapAllowancePct,
                    teamSize: def?.defaultTeamSize ?? ev.teamSize,
                  });
                }}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              >
                {FORMAT_DEFINITIONS.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600">
                Handicap Allowance (%)
              </label>
              <input
                type="number"
                min={0}
                max={150}
                value={ev.handicapAllowancePct}
                onChange={(e) => setEv({ ...ev, handicapAllowancePct: Number(e.target.value) })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600">Handicap Calculation</label>
              <select
                value={ev.handicapMode}
                onChange={(e) => setEv({ ...ev, handicapMode: e.target.value as 'whs' | 'manual' })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              >
                <option value="whs">WHS Course Handicap (from Index + Slope/Rating)</option>
                <option value="manual">Manual / Custom League Handicaps</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600">Tie-Breaker Rule</label>
              <select
                value={ev.tieBreakerMode}
                onChange={(e) =>
                  setEv({ ...ev, tieBreakerMode: e.target.value as 'match_of_cards' | 'tie' })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              >
                <option value="match_of_cards">USGA Match of Cards (9-6-3-1)</option>
                <option value="tie">Keep Ties Equal</option>
              </select>
            </div>
            {fmtDef?.supportsBestBallCount && (
              <div>
                <label className="block text-xs font-medium text-slate-600">
                  Best Balls Counted per Hole
                </label>
                <input
                  type="number"
                  min={1}
                  max={4}
                  value={ev.bestBallCount}
                  onChange={(e) => setEv({ ...ev, bestBallCount: Number(e.target.value) })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                />
              </div>
            )}
            {ev.primaryFormat === 'quota' && (
              <div>
                <label className="block text-xs font-medium text-slate-600">Quota Base (e.g. 36)</label>
                <input
                  type="number"
                  value={ev.quotaBase}
                  onChange={(e) => setEv({ ...ev, quotaBase: Number(e.target.value) })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                />
              </div>
            )}
          </div>
        </div>

        {/* Skins Game Setup */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h3 className="mb-3 text-sm font-bold uppercase tracking-wide text-slate-700">
            Skins Game Settings
          </h3>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="flex items-center gap-2 rounded-lg border border-slate-200 p-3 text-sm font-medium">
              <input
                type="checkbox"
                checked={ev.skinsGrossEnabled}
                onChange={(e) => setEv({ ...ev, skinsGrossEnabled: e.target.checked })}
                className="h-4 w-4 rounded text-emerald-700"
              />
              Enable Gross Skins
            </label>
            <label className="flex items-center gap-2 rounded-lg border border-slate-200 p-3 text-sm font-medium">
              <input
                type="checkbox"
                checked={ev.skinsNetEnabled}
                onChange={(e) => setEv({ ...ev, skinsNetEnabled: e.target.checked })}
                className="h-4 w-4 rounded text-emerald-700"
              />
              Enable Net Skins
            </label>
            <div>
              <label className="block text-xs font-medium text-slate-600">Gross Skins Pot ($)</label>
              <input
                type="number"
                min={0}
                step={10}
                value={ev.skinsGrossPot}
                onChange={(e) => setEv({ ...ev, skinsGrossPot: Number(e.target.value) })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600">Net Skins Pot ($)</label>
              <input
                type="number"
                min={0}
                step={10}
                value={ev.skinsNetPot}
                onChange={(e) => setEv({ ...ev, skinsNetPot: Number(e.target.value) })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600">Skins Scope</label>
              <select
                value={ev.skinsScope}
                onChange={(e) =>
                  setEv({
                    ...ev,
                    skinsScope: e.target.value as 'flight' | 'division' | 'field',
                  })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              >
                <option value="field">Entire Field</option>
                <option value="division">Separate by Division (e.g. Regular / Senior)</option>
                <option value="flight">Separate by Flight</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600">
                Net Skins Max Handicap (Blank = No Cap)
              </label>
              <input
                type="number"
                min={0}
                max={54}
                placeholder="e.g. 18 or 24"
                value={ev.skinsNetMaxHandicap ?? ''}
                onChange={(e) =>
                  setEv({
                    ...ev,
                    skinsNetMaxHandicap: e.target.value === '' ? null : Number(e.target.value),
                  })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              />
            </div>
            <div className="flex flex-col justify-end pb-1">
              <label className="inline-flex items-center gap-2 text-sm font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={ev.skinsCarryover}
                  onChange={(e) => setEv({ ...ev, skinsCarryover: e.target.checked })}
                  className="h-4 w-4 rounded text-emerald-700"
                />
                Carry over tied holes (unchecked = ties push)
              </label>
              <span className="mt-1 text-[11px] text-slate-500">
                Gross &amp; Net skins are scored independently; payouts round down to nearest $0.50.
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Multi-Venue & Rounds */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h3 className="mb-3 flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-slate-700">
            <MapPin className="h-4 w-4 text-emerald-700" /> Event Venues (Multi-Course Support)
          </h3>
          <div className="space-y-2">
            {bundle.venues.map((v) => (
              <div
                key={v.id}
                className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-sm"
              >
                <div>
                  <span className="font-semibold text-slate-900">{v.label}</span>
                  <span className="ml-2 text-xs text-slate-500">({v.course?.name})</span>
                </div>
                <button
                  onClick={async () => {
                    await api.deleteVenue(v.id);
                    await onRefresh();
                  }}
                  className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
          {courses.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-2">
              <select
                value={newVenueCourseId}
                onChange={(e) => setNewVenueCourseId(Number(e.target.value))}
                className="flex-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
              >
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={newVenueLabel}
                onChange={(e) => setNewVenueLabel(e.target.value)}
                placeholder="Label (optional)"
                className="w-36 rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
              />
              <button
                onClick={async () => {
                  const c = courses.find((cr) => cr.id === newVenueCourseId);
                  if (!c) return;
                  await api.addVenue(ev.id, c.id, newVenueLabel.trim() || c.name);
                  setNewVenueLabel('');
                  await onRefresh();
                }}
                className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-900"
              >
                <Plus className="h-3.5 w-3.5" /> Add Venue
              </button>
            </div>
          )}
        </div>

        {/* Rounds */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-slate-700">
              <Calendar className="h-4 w-4 text-emerald-700" /> Rounds
            </h3>
            <button
              onClick={async () => {
                await api.addRound(ev.id, {
                  defaultVenueId: bundle.venues[0]?.id ?? null,
                  roundDate: ev.startDate,
                });
                await onRefresh();
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-3 py-1 text-xs font-semibold text-white hover:bg-slate-900"
            >
              <Plus className="h-3.5 w-3.5" /> Add Round
            </button>
          </div>
          <div className="space-y-2">
            {bundle.rounds.map((r) => (
              <div
                key={r.id}
                className="grid grid-cols-12 items-center gap-2 rounded-lg border border-slate-200 p-2.5 text-xs"
              >
                <input
                  type="text"
                  defaultValue={r.name}
                  onBlur={async (e) => {
                    if (e.target.value !== r.name) {
                      await api.updateRound(r.id, { name: e.target.value });
                      await onRefresh();
                    }
                  }}
                  className="col-span-4 rounded border border-slate-300 px-2 py-1 font-medium"
                />
                <select
                  value={r.defaultVenueId ?? ''}
                  onChange={async (e) => {
                    await api.updateRound(r.id, {
                      defaultVenueId: e.target.value ? Number(e.target.value) : null,
                    });
                    await onRefresh();
                  }}
                  className="col-span-4 rounded border border-slate-300 px-2 py-1"
                >
                  <option value="">Default Venue</option>
                  {bundle.venues.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.label}
                    </option>
                  ))}
                </select>
                <select
                  value={r.startType}
                  onChange={async (e) => {
                    await api.updateRound(r.id, { startType: e.target.value as typeof r.startType });
                    await onRefresh();
                  }}
                  className="col-span-3 rounded border border-slate-300 px-2 py-1"
                >
                  <option value="tee_times">Tee Times</option>
                  <option value="split_tees">Split 1 &amp; 10</option>
                  <option value="shotgun">Shotgun</option>
                </select>
                <button
                  onClick={async () => {
                    if (bundle.rounds.length <= 1) return alert('At least 1 round is required.');
                    await api.deleteRound(r.id);
                    await onRefresh();
                  }}
                  className="col-span-1 flex justify-center text-slate-400 hover:text-rose-600"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Flights Management */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h3 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-slate-700">
            <Layers className="h-4 w-4 text-emerald-700" /> Flights &amp; Divisions
          </h3>
          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-500">Auto-flight {bundle.entries.length} players into</span>
            <input
              type="number"
              min={1}
              max={8}
              value={autoFlightCount}
              onChange={(e) => setAutoFlightCount(Number(e.target.value))}
              className="w-14 rounded border border-slate-300 px-2 py-1 text-center text-xs"
            />
            <button
              onClick={async () => {
                await api.autoFlight(ev.id, autoFlightCount);
                await onRefresh();
              }}
              className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
            >
              Auto-Assign Flights
            </button>
            <button
              onClick={async () => {
                await api.upsertFlight(ev.id, {
                  name: `Flight ${bundle.flights.length + 1}`,
                  division: 'Open',
                  payFieldPct: 25,
                });
                await onRefresh();
              }}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              + Add Flight
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          {bundle.flights.map((f) => {
            const count = bundle.entries.filter((e) => e.flightId === f.id).length;
            return (
              <div key={f.id} className="rounded-lg border border-slate-200 p-3 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <input
                    type="text"
                    defaultValue={f.name}
                    onBlur={async (e) => {
                      if (e.target.value !== f.name) {
                        await api.upsertFlight(ev.id, { ...f, name: e.target.value });
                        await onRefresh();
                      }
                    }}
                    className="w-40 rounded border border-slate-300 px-2 py-1 font-semibold"
                  />
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                    {count} players
                  </span>
                  <button
                    onClick={async () => {
                      await api.deleteFlight(f.id);
                      await onRefresh();
                    }}
                    className="text-slate-400 hover:text-rose-600"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
                <div className="mt-2 flex items-center justify-between gap-2 text-xs text-slate-500">
                  <div className="flex items-center gap-1.5">
                    <span>Division:</span>
                    <input
                      type="text"
                      defaultValue={f.division || 'Regular'}
                      placeholder="Regular / Senior"
                      onBlur={async (e) => {
                        if (e.target.value !== f.division) {
                          await api.upsertFlight(ev.id, { ...f, division: e.target.value.trim() || 'Regular' });
                          await onRefresh();
                        }
                      }}
                      className="w-28 rounded border border-slate-300 px-2 py-0.5 text-xs font-medium text-slate-800"
                    />
                  </div>
                  <span>
                    Idx: {f.minIndex ?? 'Any'}–{f.maxIndex ?? 'Any'}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Optional Purse & Payout Manager */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
          <div className="flex items-center gap-3">
            <DollarSign className="h-5 w-5 text-amber-600" />
            <div>
              <h3 className="text-sm font-bold uppercase tracking-wide text-slate-800">
                Optional Purse &amp; Flight Payout Manager
              </h3>
              <p className="text-xs text-slate-500">
                Enter total prize money and adjust the % of players paid per flight. Players cash in either Gross or Net (highest payout; Gross wins ties) and all payouts round down to the nearest $0.50.
              </p>
            </div>
          </div>
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-sm font-semibold">
            <input
              type="checkbox"
              checked={ev.payoutEnabled}
              onChange={(e) => setEv({ ...ev, payoutEnabled: e.target.checked })}
              className="h-4 w-4 rounded text-emerald-700"
            />
            Enable Payout Calculation
          </label>
        </div>

        {ev.payoutEnabled && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-5">
              <div>
                <label className="block text-xs font-medium text-slate-600">Total Prize Purse ($)</label>
                <input
                  type="number"
                  min={0}
                  step={10}
                  value={ev.payoutConfig.totalPurse}
                  onChange={(e) =>
                    setEv({
                      ...ev,
                      payoutConfig: { ...ev.payoutConfig, totalPurse: Number(e.target.value) },
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-semibold"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600">Gross Split (%)</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={ev.payoutConfig.grossPct}
                  onChange={(e) => {
                    const g = Math.max(0, Math.min(100, Number(e.target.value)));
                    setEv({
                      ...ev,
                      payoutConfig: { ...ev.payoutConfig, grossPct: g, netPct: 100 - g },
                    });
                  }}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600">Net Split (%)</label>
                <input
                  type="number"
                  disabled
                  value={100 - ev.payoutConfig.grossPct}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-100 px-3 py-1.5 text-sm text-slate-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600">Flight Purse Allocation</label>
                <select
                  value={ev.payoutConfig.flightAllocationMode}
                  onChange={(e) =>
                    setEv({
                      ...ev,
                      payoutConfig: {
                        ...ev.payoutConfig,
                        flightAllocationMode: e.target.value as 'proportional' | 'equal' | 'custom',
                      },
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                >
                  <option value="proportional">Proportional to Players</option>
                  <option value="equal">Equal Per Flight</option>
                  <option value="custom">Custom % Per Flight</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600">Tie Handling</label>
                <select
                  value={ev.payoutConfig.tieMode}
                  onChange={(e) =>
                    setEv({
                      ...ev,
                      payoutConfig: {
                        ...ev.payoutConfig,
                        tieMode: e.target.value as 'split' | 'match_of_cards',
                      },
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                >
                  <option value="split">Split Tied Prizes</option>
                  <option value="match_of_cards">Break via Match of Cards</option>
                </select>
              </div>
            </div>

            {/* Per-flight adjustable % paid */}
            <div className="space-y-2">
              <h4 className="text-xs font-bold uppercase text-slate-600">
                Flight Payout Depth (% of Players Paid per Flight)
              </h4>
              {(bundle.flights.length > 0
                ? bundle.flights
                : [{ id: 0, name: 'Overall Field', payFieldPct: ev.payoutConfig.flightSettings?.[0]?.payFieldPct ?? 25 }]
              ).map((fl) => {
                const count =
                  fl.id === 0
                    ? bundle.entries.length
                    : bundle.entries.filter((e) => e.flightId === fl.id).length;
                const payPct =
                  ev.payoutConfig.flightSettings?.[fl.id]?.payFieldPct ?? fl.payFieldPct ?? 25;
                const spots = count > 0 ? Math.max(1, Math.round((count * payPct) / 100)) : 0;
                const weights = generatePlaceWeights(spots);

                return (
                  <div
                    key={fl.id}
                    className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm"
                  >
                    <div>
                      <span className="font-bold text-slate-900">{fl.name}</span>
                      <span className="ml-2 text-xs text-slate-500">({count} players)</span>
                      <div className="mt-0.5 text-xs text-slate-600">
                        Paying top <strong>{spots}</strong> {spots === 1 ? 'place' : 'places'} • Curve:{' '}
                        {weights.map((w, i) => `${i + 1}st:${w}%`).join(' / ')}
                      </div>
                    </div>

                    <div className="flex items-center gap-3">
                      <label className="text-xs font-medium text-slate-600">% Paid:</label>
                      <input
                        type="range"
                        min={5}
                        max={100}
                        step={5}
                        value={payPct}
                        onChange={(e) => {
                          const val = Number(e.target.value);
                          if (fl.id === 0) {
                            setEv({
                              ...ev,
                              payoutConfig: {
                                ...ev.payoutConfig,
                                flightSettings: {
                                  ...ev.payoutConfig.flightSettings,
                                  [0]: { payFieldPct: val },
                                },
                              },
                            });
                          } else {
                            handleUpdateFlightPayPct(fl.id, val);
                          }
                        }}
                        className="w-32 accent-emerald-700"
                      />
                      <input
                        type="number"
                        min={1}
                        max={100}
                        value={payPct}
                        onChange={(e) => {
                          const val = Number(e.target.value);
                          if (fl.id === 0) {
                            setEv({
                              ...ev,
                              payoutConfig: {
                                ...ev.payoutConfig,
                                flightSettings: {
                                  ...ev.payoutConfig.flightSettings,
                                  [0]: { payFieldPct: val },
                                },
                              },
                            });
                          } else {
                            handleUpdateFlightPayPct(fl.id, val);
                          }
                        }}
                        className="w-16 rounded border border-slate-300 bg-white px-2 py-1 text-center text-xs font-semibold"
                      />
                      <span className="text-xs text-slate-500">%</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
