import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { TppDatabase } from '../server/db';
import { createApiApp } from '../server/app';
import { buildIndividualLeaderboard, calculateEventPayouts, calculateSkins } from './golfEngine';

describe('TppDatabase Integration', () => {
  it('seeds a 2-venue demo tournament, persists scores, and computes skins & payouts', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'new-tpp-test-'));
    const dbPath = path.join(tmpDir, 'test.db');

    const db = new TppDatabase(dbPath);
    await db.init();

    const { eventId } = db.seedDemoData();
    const bundle = db.getEventBundle(eventId)!;

    expect(bundle.venues).toHaveLength(2);
    expect(bundle.rounds).toHaveLength(2);
    expect(bundle.flights).toHaveLength(2);
    expect(bundle.entries).toHaveLength(8);
    expect(bundle.groups.length).toBeGreaterThanOrEqual(4);

    // Enter a sample Round 1 score for player 1 & player 2
    const r1 = bundle.rounds[0];
    const e1 = bundle.entries[0];
    const e2 = bundle.entries[1];

    db.upsertScore({
      roundId: r1.id,
      eventEntryId: e1.id,
      eventVenueId: bundle.venues[0].id,
      teeId: bundle.venues[0].course!.tees[0].id,
      holes: [3, 5, 3, 4, 4, 3, 4, 5, 4, 4, 3, 4, 5, 4, 4, 3, 4, 5], // 71 gross
      grossTotal: 71,
      courseHandicap: 4,
      playingHandicap: 4,
      netTotal: 67,
      status: 'ok',
    });
    db.upsertScore({
      roundId: r1.id,
      eventEntryId: e2.id,
      eventVenueId: bundle.venues[0].id,
      teeId: bundle.venues[0].course!.tees[0].id,
      holes: [4, 5, 3, 4, 4, 3, 4, 5, 4, 4, 3, 4, 5, 4, 4, 3, 4, 5], // 72 gross
      grossTotal: 72,
      courseHandicap: 7,
      playingHandicap: 7,
      netTotal: 65,
      status: 'ok',
    });

    // Reload from disk to confirm persistence
    const db2 = new TppDatabase(dbPath);
    await db2.init();
    const reloaded = db2.getEventBundle(eventId)!;
    const lb = buildIndividualLeaderboard(reloaded);
    const skins = calculateSkins(reloaded, 'gross');
    const payouts = calculateEventPayouts(reloaded, lb);

    expect(skins[0].totalSkinsWon).toBe(1); // e1 won hole 1 with 3
    expect(payouts.allocatedPurse).toBe(1200);

    // Verify Express app initializes cleanly with all API routes
    const app = createApiApp(db2);
    expect(typeof app).toBe('function');

    fs.rmSync(tmpDir, { recursive: true, force: true });
  });
});
