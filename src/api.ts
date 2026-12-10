import { Course, EventBundle, EventEntry, GolfEvent, MatchPlayMatch, Player, Round, ScoreRecord, Tee } from '@shared/types';

declare global {
  interface Window {
    __NEW_TPP_API_BASE__?: string;
    newTppDesktop?: {
      isElectron: boolean;
      exportPdf: (
        defaultFilename: string,
        opts?: { landscape?: boolean; zeroMargins?: boolean }
      ) => Promise<{ ok: boolean; canceled?: boolean; filePath?: string }>;
      printPage: (opts?: { landscape?: boolean }) => Promise<void>;
    };
  }
}

function getBaseUrl(): string {
  if (typeof window !== 'undefined' && window.__NEW_TPP_API_BASE__) {
    return window.__NEW_TPP_API_BASE__;
  }
  return '';
}

async function req<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${getBaseUrl()}${url}`, {
    headers: { 'Content-Type': 'application/json', ...(options?.headers || {}) },
    ...options,
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(text || `Request failed (${res.status})`);
  }
  return res.json() as Promise<T>;
}

export const api = {
  health: () => req<{ ok: boolean; app: string; dbPath: string }>('/api/health'),
  seedDemo: () => req<{ eventId: number }>('/api/seed-demo', { method: 'POST' }),
  restoreBackup: (base64: string) =>
    req<{ ok: boolean }>('/api/backup/restore', {
      method: 'POST',
      body: JSON.stringify({ base64 }),
    }),

  // Courses
  listCourses: () => req<Course[]>('/api/courses'),
  createCourse: (body: Omit<Course, 'id' | 'tees'> & { tees?: Omit<Tee, 'id' | 'courseId'>[] }) =>
    req<Course>('/api/courses', { method: 'POST', body: JSON.stringify(body) }),
  importCourses: (courses: (Omit<Course, 'id' | 'tees'> & { tees?: Omit<Tee, 'id' | 'courseId'>[] })[]) =>
    req<{ coursesAdded: number; coursesUpdated: number; teesAdded: number; teesUpdated: number }>(
      '/api/courses/import',
      { method: 'POST', body: JSON.stringify({ courses }) }
    ),
  updateCourse: (id: number, body: Partial<Course>) =>
    req<Course>(`/api/courses/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  deleteCourse: (id: number) => req(`/api/courses/${id}`, { method: 'DELETE' }),
  addTee: (courseId: number, body: Omit<Tee, 'id' | 'courseId'>) =>
    req<Tee>(`/api/courses/${courseId}/tees`, { method: 'POST', body: JSON.stringify(body) }),
  updateTee: (teeId: number, body: Partial<Tee>) =>
    req<Tee>(`/api/tees/${teeId}`, { method: 'PUT', body: JSON.stringify(body) }),
  deleteTee: (teeId: number) => req(`/api/tees/${teeId}`, { method: 'DELETE' }),

  // Players
  listPlayers: () => req<Player[]>('/api/players'),
  createPlayer: (body: Omit<Player, 'id'>) =>
    req<Player>('/api/players', { method: 'POST', body: JSON.stringify(body) }),
  importPlayers: (players: Omit<Player, 'id'>[]) =>
    req<{ imported: number; updated: number }>('/api/players/import', {
      method: 'POST',
      body: JSON.stringify({ players }),
    }),
  updatePlayer: (id: number, body: Partial<Player>) =>
    req<Player>(`/api/players/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  deletePlayer: (id: number) => req(`/api/players/${id}`, { method: 'DELETE' }),

  // Events
  listEvents: () => req<GolfEvent[]>('/api/events'),
  createEvent: (
    body: Omit<GolfEvent, 'id'> & { venueCourseIds?: { courseId: number; label: string }[]; roundCount?: number }
  ) => req<EventBundle>('/api/events', { method: 'POST', body: JSON.stringify(body) }),
  getEvent: (id: number) => req<EventBundle>(`/api/events/${id}`),
  updateEvent: (id: number, body: Partial<GolfEvent>) =>
    req<EventBundle>(`/api/events/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  deleteEvent: (id: number) => req(`/api/events/${id}`, { method: 'DELETE' }),

  // Venues & Rounds
  addVenue: (eventId: number, courseId: number, label: string) =>
    req(`/api/events/${eventId}/venues`, { method: 'POST', body: JSON.stringify({ courseId, label }) }),
  deleteVenue: (venueId: number) => req(`/api/venues/${venueId}`, { method: 'DELETE' }),
  addRound: (eventId: number, body: Partial<Round>) =>
    req(`/api/events/${eventId}/rounds`, { method: 'POST', body: JSON.stringify(body) }),
  updateRound: (roundId: number, body: Partial<Round>) =>
    req(`/api/rounds/${roundId}`, { method: 'PUT', body: JSON.stringify(body) }),
  deleteRound: (roundId: number) => req(`/api/rounds/${roundId}`, { method: 'DELETE' }),

  // Flights
  autoFlight: (eventId: number, flightCount: number) =>
    req<EventBundle>(`/api/events/${eventId}/flights/auto`, {
      method: 'POST',
      body: JSON.stringify({ flightCount }),
    }),
  upsertFlight: (eventId: number, body: Record<string, unknown>) =>
    req(`/api/events/${eventId}/flights`, { method: 'POST', body: JSON.stringify(body) }),
  deleteFlight: (flightId: number) => req(`/api/flights/${flightId}`, { method: 'DELETE' }),

  // Entries & Teams
  addEntries: (eventId: number, playerIds: number[]) =>
    req<EventBundle>(`/api/events/${eventId}/entries`, {
      method: 'POST',
      body: JSON.stringify({ playerIds }),
    }),
  bulkUpdateEntries: (eventId: number, entries: (Partial<EventEntry> & { id: number })[]) =>
    req<EventBundle>(`/api/events/${eventId}/entries`, {
      method: 'PUT',
      body: JSON.stringify({ entries }),
    }),
  updateEntry: (entryId: number, body: Partial<EventEntry>) =>
    req(`/api/entries/${entryId}`, { method: 'PUT', body: JSON.stringify(body) }),
  deleteEntry: (entryId: number) => req(`/api/entries/${entryId}`, { method: 'DELETE' }),
  createTeam: (eventId: number, name: string, flightId: number | null, memberEntryIds: number[]) =>
    req(`/api/events/${eventId}/teams`, {
      method: 'POST',
      body: JSON.stringify({ name, flightId, memberEntryIds }),
    }),
  deleteTeam: (teamId: number) => req(`/api/teams/${teamId}`, { method: 'DELETE' }),

  // Pairings & Scores
  savePairings: (roundId: number, groups: unknown[]) =>
    req(`/api/rounds/${roundId}/pairings`, { method: 'PUT', body: JSON.stringify({ groups }) }),
  saveScores: (roundId: number, scores: Omit<ScoreRecord, 'id'>[]) =>
    req(`/api/rounds/${roundId}/scores`, { method: 'PUT', body: JSON.stringify(scores) }),
  saveMatches: (roundId: number, matches: Omit<MatchPlayMatch, 'id' | 'roundId'>[]) =>
    req(`/api/rounds/${roundId}/matches`, { method: 'PUT', body: JSON.stringify({ matches }) }),
};
