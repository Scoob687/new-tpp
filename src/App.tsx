import React, { useCallback, useEffect, useState } from 'react';
import { Course, EventBundle, GolfEvent, Player } from '@shared/types';
import { api } from './api';
import { DashboardPage } from './pages/DashboardPage';
import { CoursesPage } from './pages/CoursesPage';
import { PlayersPage } from './pages/PlayersPage';
import { EventSetupTab } from './components/EventSetupTab';
import { EventEntriesTab } from './components/EventEntriesTab';
import { PairingsTab } from './components/PairingsTab';
import { ScoreEntryTab } from './components/ScoreEntryTab';
import { LeaderboardTab } from './components/LeaderboardTab';
import { ReportsTab } from './components/ReportsTab';
import {
  Flag,
  Trophy,
  Users,
  MapPin,
  Settings,
  ClipboardList,
  BarChart3,
  Printer,
  ArrowLeft,
  Download,
} from 'lucide-react';

type TopSection = 'events' | 'courses' | 'players';
type EventTab = 'setup' | 'entries' | 'pairings' | 'scores' | 'leaderboard' | 'reports';

export function App() {
  const [section, setSection] = useState<TopSection>('events');
  const [courses, setCourses] = useState<Course[]>([]);
  const [players, setPlayers] = useState<Player[]>([]);
  const [events, setEvents] = useState<GolfEvent[]>([]);
  const [activeBundle, setActiveBundle] = useState<EventBundle | null>(null);
  const [eventTab, setEventTab] = useState<EventTab>('setup');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadMasterData = useCallback(async () => {
    try {
      const [c, p, e] = await Promise.all([
        api.listCourses(),
        api.listPlayers(),
        api.listEvents(),
      ]);
      setCourses(c);
      setPlayers(p);
      setEvents(e);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to connect to New TPP backend');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMasterData();
  }, [loadMasterData]);

  const openEvent = async (eventId: number) => {
    const bundle = await api.getEvent(eventId);
    setActiveBundle(bundle);
    setEventTab('setup');
    setSection('events');
  };

  const refreshActiveBundle = async () => {
    await loadMasterData();
    if (activeBundle) {
      const bundle = await api.getEvent(activeBundle.event.id);
      setActiveBundle(bundle);
    }
  };

  return (
    <div className="flex min-h-screen bg-slate-100 text-slate-900">
      {/* Left Navigation Sidebar */}
      <aside className="no-print flex w-64 shrink-0 flex-col justify-between bg-slate-900 text-slate-100">
        <div>
          <div className="flex items-center gap-3 border-b border-slate-800 px-5 py-5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-600 text-white shadow">
              <Flag className="h-5 w-5" />
            </div>
            <div>
              <div className="text-lg font-extrabold tracking-tight text-white">New TPP</div>
              <div className="text-[11px] font-medium text-emerald-400">
                Tournament Pairing &amp; Scoring
              </div>
            </div>
          </div>

          <nav className="space-y-1 p-3">
            <button
              onClick={() => {
                setSection('events');
                setActiveBundle(null);
              }}
              className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-semibold transition ${
                section === 'events' && !activeBundle
                  ? 'bg-emerald-700 text-white'
                  : 'text-slate-300 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <Trophy className="h-4 w-4" /> Tournaments
            </button>
            <button
              onClick={() => {
                setSection('courses');
                setActiveBundle(null);
              }}
              className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-semibold transition ${
                section === 'courses'
                  ? 'bg-emerald-700 text-white'
                  : 'text-slate-300 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <MapPin className="h-4 w-4" /> Courses &amp; Venues
            </button>
            <button
              onClick={() => {
                setSection('players');
                setActiveBundle(null);
              }}
              className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-semibold transition ${
                section === 'players'
                  ? 'bg-emerald-700 text-white'
                  : 'text-slate-300 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <Users className="h-4 w-4" /> Player Roster
            </button>
          </nav>

          {activeBundle && (
            <div className="mt-4 border-t border-slate-800 p-3">
              <div className="px-3 pb-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Active Tournament
              </div>
              <div className="mb-2 px-3 text-xs font-bold text-emerald-300">
                {activeBundle.event.name}
              </div>
              <div className="space-y-1">
                {(
                  [
                    { id: 'setup', label: 'Setup & Payouts', icon: Settings },
                    { id: 'entries', label: 'Players & Teams', icon: Users },
                    { id: 'pairings', label: 'Pairings & Tee Sheet', icon: ClipboardList },
                    { id: 'scores', label: 'Score Entry', icon: Flag },
                    { id: 'leaderboard', label: 'Leaderboard & Skins', icon: BarChart3 },
                    { id: 'reports', label: 'Print & PDF / Images', icon: Printer },
                  ] as const
                ).map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      onClick={() => setEventTab(item.id)}
                      className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-semibold transition ${
                        eventTab === item.id
                          ? 'bg-emerald-600 text-white'
                          : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" /> {item.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="border-t border-slate-800 p-4 text-xs text-slate-400">
          <a
            href={`${window.__NEW_TPP_API_BASE__ || ''}/api/backup/download`}
            className="flex items-center gap-2 rounded-lg border border-slate-700 px-3 py-2 font-medium text-slate-300 hover:bg-slate-800 hover:text-white"
          >
            <Download className="h-3.5 w-3.5" /> Backup Database (.db)
          </a>
          <div className="mt-2 text-[10px] text-slate-500">
            Offline SQLite • Mac, Windows &amp; Server Ready
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 overflow-y-auto p-6 lg:p-8">
        {error && (
          <div className="no-print mb-6 rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-sm text-rose-800">
            <strong>Backend Notice:</strong> {error}
          </div>
        )}

        {loading ? (
          <div className="py-20 text-center text-sm text-slate-500">Loading New TPP...</div>
        ) : activeBundle && section === 'events' ? (
          <div className="space-y-5">
            <div className="no-print flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
              <div className="flex items-center gap-3">
                <button
                  onClick={() => setActiveBundle(null)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <ArrowLeft className="h-3.5 w-3.5" /> All Events
                </button>
                <div>
                  <h1 className="text-xl font-extrabold text-slate-900">
                    {activeBundle.event.name}
                  </h1>
                  <p className="text-xs text-slate-500">
                    {activeBundle.venues.map((v) => v.label).join(' + ') || 'No venues linked'} •{' '}
                    {activeBundle.rounds.length} Round(s) • {activeBundle.entries.length} Players
                  </p>
                </div>
              </div>
            </div>

            {eventTab === 'setup' && (
              <EventSetupTab
                bundle={activeBundle}
                courses={courses}
                onRefresh={refreshActiveBundle}
              />
            )}
            {eventTab === 'entries' && (
              <EventEntriesTab
                bundle={activeBundle}
                allPlayers={players}
                onRefresh={refreshActiveBundle}
              />
            )}
            {eventTab === 'pairings' && (
              <PairingsTab
                bundle={activeBundle}
                allPlayers={players}
                onRefresh={refreshActiveBundle}
              />
            )}
            {eventTab === 'scores' && (
              <ScoreEntryTab bundle={activeBundle} onRefresh={refreshActiveBundle} />
            )}
            {eventTab === 'leaderboard' && <LeaderboardTab bundle={activeBundle} />}
            {eventTab === 'reports' && <ReportsTab bundle={activeBundle} />}
          </div>
        ) : section === 'courses' ? (
          <CoursesPage courses={courses} onRefresh={loadMasterData} />
        ) : section === 'players' ? (
          <PlayersPage players={players} courses={courses} onRefresh={loadMasterData} />
        ) : (
          <DashboardPage
            events={events}
            courses={courses}
            onOpenEvent={openEvent}
            onRefresh={loadMasterData}
          />
        )}
      </main>
    </div>
  );
}

export default App;
