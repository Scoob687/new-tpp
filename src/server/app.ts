import express, { Request, Response } from 'express';
import cors from 'cors';
import fs from 'node:fs';
import { TppDatabase } from './db';

export function createApiApp(db: TppDatabase) {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '50mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, app: 'New TPP', dbPath: db.getDbPath() });
  });

  // Courses & Tees
  app.get('/api/courses', (_req, res) => {
    res.json(db.listCourses());
  });
  app.post('/api/courses', (req, res) => {
    res.status(201).json(db.createCourse(req.body));
  });
  app.post('/api/courses/import', (req, res) => {
    const incoming = Array.isArray(req.body.courses) ? req.body.courses : Array.isArray(req.body) ? req.body : [];
    res.json(db.importCourses(incoming));
  });
  app.put('/api/courses/:id', (req, res) => {
    const updated = db.updateCourse(Number(req.params.id), req.body);
    if (!updated) return res.status(404).json({ error: 'Course not found' });
    res.json(updated);
  });
  app.delete('/api/courses/:id', (req, res) => {
    db.deleteCourse(Number(req.params.id));
    res.json({ ok: true });
  });
  app.post('/api/courses/:id/tees', (req, res) => {
    res.status(201).json(db.addTee(Number(req.params.id), req.body));
  });
  app.put('/api/tees/:teeId', (req, res) => {
    const updated = db.updateTee(Number(req.params.teeId), req.body);
    if (!updated) return res.status(404).json({ error: 'Tee not found' });
    res.json(updated);
  });
  app.delete('/api/tees/:teeId', (req, res) => {
    db.deleteTee(Number(req.params.teeId));
    res.json({ ok: true });
  });

  // Players
  app.get('/api/players', (_req, res) => {
    res.json(db.listPlayers());
  });
  app.post('/api/players', (req, res) => {
    res.status(201).json(db.createPlayer(req.body));
  });
  app.post('/api/players/import', (req, res) => {
    const result = db.bulkImportPlayers(req.body.players || []);
    res.json(result);
  });
  app.put('/api/players/:id', (req, res) => {
    const updated = db.updatePlayer(Number(req.params.id), req.body);
    if (!updated) return res.status(404).json({ error: 'Player not found' });
    res.json(updated);
  });
  app.delete('/api/players/:id', (req, res) => {
    db.deletePlayer(Number(req.params.id));
    res.json({ ok: true });
  });

  // Events
  app.get('/api/events', (_req, res) => {
    res.json(db.listEvents());
  });
  app.post('/api/events', (req, res) => {
    res.status(201).json(db.createEvent(req.body));
  });
  app.get('/api/events/:id', (req, res) => {
    const bundle = db.getEventBundle(Number(req.params.id));
    if (!bundle) return res.status(404).json({ error: 'Event not found' });
    res.json(bundle);
  });
  app.put('/api/events/:id', (req, res) => {
    const updated = db.updateEvent(Number(req.params.id), req.body);
    if (!updated) return res.status(404).json({ error: 'Event not found' });
    res.json(db.getEventBundle(Number(req.params.id)));
  });
  app.delete('/api/events/:id', (req, res) => {
    db.deleteEvent(Number(req.params.id));
    res.json({ ok: true });
  });

  // Venues
  app.post('/api/events/:id/venues', (req, res) => {
    const v = db.addEventVenue(Number(req.params.id), Number(req.body.courseId), req.body.label);
    res.status(201).json(v);
  });
  app.delete('/api/venues/:venueId', (req, res) => {
    db.deleteEventVenue(Number(req.params.venueId));
    res.json({ ok: true });
  });

  // Rounds
  app.post('/api/events/:id/rounds', (req, res) => {
    res.status(201).json(db.addRound(Number(req.params.id), req.body));
  });
  app.put('/api/rounds/:roundId', (req, res) => {
    db.updateRound(Number(req.params.roundId), req.body);
    res.json({ ok: true });
  });
  app.delete('/api/rounds/:roundId', (req, res) => {
    db.deleteRound(Number(req.params.roundId));
    res.json({ ok: true });
  });

  // Flights
  app.post('/api/events/:id/flights/auto', (req, res) => {
    db.autoFlightEntries(Number(req.params.id), Number(req.body.flightCount || 2));
    res.json(db.getEventBundle(Number(req.params.id)));
  });
  app.post('/api/events/:id/flights', (req, res) => {
    res.json(db.upsertFlight(Number(req.params.id), req.body));
  });
  app.delete('/api/flights/:flightId', (req, res) => {
    db.deleteFlight(Number(req.params.flightId));
    res.json({ ok: true });
  });

  // Entries
  app.post('/api/events/:id/entries', (req, res) => {
    db.addPlayersToEvent(Number(req.params.id), req.body.playerIds || []);
    res.json(db.getEventBundle(Number(req.params.id)));
  });
  app.put('/api/events/:id/entries', (req, res) => {
    db.bulkUpdateEventEntries(req.body.entries || []);
    res.json(db.getEventBundle(Number(req.params.id)));
  });
  app.put('/api/entries/:entryId', (req, res) => {
    db.updateEventEntry(Number(req.params.entryId), req.body);
    res.json({ ok: true });
  });
  app.delete('/api/entries/:entryId', (req, res) => {
    db.removeEventEntry(Number(req.params.entryId));
    res.json({ ok: true });
  });

  // Teams
  app.post('/api/events/:id/teams', (req, res) => {
    const t = db.createTeam(
      Number(req.params.id),
      req.body.name,
      req.body.flightId ?? null,
      req.body.memberEntryIds || []
    );
    res.status(201).json(t);
  });
  app.delete('/api/teams/:teamId', (req, res) => {
    db.deleteTeam(Number(req.params.teamId));
    res.json({ ok: true });
  });

  // Pairings
  app.put('/api/rounds/:roundId/pairings', (req, res) => {
    db.saveRoundPairings(Number(req.params.roundId), req.body.groups || []);
    res.json({ ok: true });
  });

  // Scores
  app.put('/api/rounds/:roundId/scores', (req, res) => {
    const roundId = Number(req.params.roundId);
    const items = Array.isArray(req.body) ? req.body : [req.body];
    for (const s of items) {
      db.upsertScore({ ...s, roundId });
    }
    res.json({ ok: true });
  });

  // Match play
  app.put('/api/rounds/:roundId/matches', (req, res) => {
    db.saveRoundMatches(Number(req.params.roundId), req.body.matches || []);
    res.json({ ok: true });
  });

  // Seed demo & DB backup download
  app.post('/api/seed-demo', (_req, res) => {
    res.json(db.seedDemoData());
  });

  app.get('/api/backup/download', (_req, res) => {
    const dbPath = db.getDbPath();
    if (!fs.existsSync(dbPath)) return res.status(404).end();
    res.download(dbPath, 'new-tpp-backup.db');
  });

  app.post('/api/backup/restore', (req, res) => {
    try {
      const base64 = String(req.body?.base64 || '');
      if (!base64) {
        return res.status(400).json({ error: 'Missing database file payload.' });
      }
      const buf = Buffer.from(base64, 'base64');
      db.restoreFromBuffer(new Uint8Array(buf));
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to restore database.',
      });
    }
  });

  return app;
}
