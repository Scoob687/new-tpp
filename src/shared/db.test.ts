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

    // Verify v2 features: course pack import/merge, bulk entry skins toggle, and walking flag
    const importRes = db2.importCourses([
      {
        name: 'Pebble Creek GC',
        city: 'Austin',
        state: 'TX',
        holesCount: 18,
        notes: 'Shared course pack',
        tees: [
          {
            name: 'Blue',
            color: '#1d4ed8',
            gender: 'M',
            courseRating: 72.1,
            slopeRating: 130,
            parTotal: 72,
            pars: new Array(18).fill(4),
            strokeIndex: Array.from({ length: 18 }, (_, i) => i + 1),
            yardages: new Array(18).fill(390),
          },
          {
            name: 'White',
            color: '#e2e8f0',
            gender: 'Any',
            courseRating: 70.0,
            slopeRating: 122,
            parTotal: 72,
            pars: new Array(18).fill(4),
            strokeIndex: Array.from({ length: 18 }, (_, i) => i + 1),
            yardages: new Array(18).fill(365),
          },
        ],
      },
    ]);
    expect(importRes.coursesAdded).toBe(1);
    expect(importRes.teesAdded).toBe(2);

    // Re-importing same course updates rather than duplicating
    const importRes2 = db2.importCourses([
      {
        name: 'Pebble Creek GC',
        city: 'Austin',
        state: 'TX',
        holesCount: 18,
        notes: 'Updated notes',
        tees: [
          {
            name: 'Blue',
            color: '#1d4ed8',
            gender: 'M',
            courseRating: 72.3,
            slopeRating: 131,
            parTotal: 72,
            pars: new Array(18).fill(4),
            strokeIndex: Array.from({ length: 18 }, (_, i) => i + 1),
            yardages: new Array(18).fill(395),
          },
        ],
      },
    ]);
    expect(importRes2.coursesAdded).toBe(0);
    expect(importRes2.coursesUpdated).toBe(1);
    expect(importRes2.teesUpdated).toBe(1);

    // Bulk entry skins update persists cleanly
    db2.bulkUpdateEventEntries([{ id: e1.id, inGrossSkins: false, inNetSkins: true }]);
    const afterBulk = db2.getEventBundle(eventId)!;
    const updatedE1 = afterBulk.entries.find((en) => en.id === e1.id)!;
    expect(updatedE1.inGrossSkins).toBe(false);
    expect(updatedE1.inNetSkins).toBe(true);

    // Walking flag persists cleanly in pairings
    const g0 = afterBulk.groups[0];
    db2.saveRoundPairings(r1.id, [
      {
        ...g0,
        members: g0.members.map((m, idx) => ({ ...m, isWalking: idx === 0, cartNumber: '' })),
      },
    ]);
    const afterPairings = db2.getEventBundle(eventId)!;
    const savedG0 = afterPairings.groups.find((g) => g.roundId === r1.id)!;
    expect(savedG0.members[0].isWalking).toBe(true);
    expect(savedG0.members[1].isWalking).toBe(false);

    // Regression test: changing defaultTeeId in Players & Teams syncs pairing_members.tee_id at same course,
    // and updating player handicapIndex in Master Roster syncs active event_entries.handicap_index_snapshot
    const whiteTeeId = afterPairings.venues[0].course!.tees[1].id;
    db2.bulkUpdateEventEntries([{ id: e1.id, defaultTeeId: whiteTeeId, handicapIndexSnapshot: -1.2 }]);
    const afterTeeSync = db2.getEventBundle(eventId)!;
    const syncedMember = afterTeeSync.groups
      .find((g) => g.roundId === r1.id)!
      .members.find((m) => m.eventEntryId === e1.id)!;
    expect(syncedMember.teeId).toBe(whiteTeeId);

    db2.updatePlayer(e1.playerId, { handicapIndex: -1.5 });
    const afterPlayerUpdate = db2.getEventBundle(eventId)!;
    expect(afterPlayerUpdate.entries.find((en) => en.id === e1.id)!.handicapIndexSnapshot).toBe(-1.5);

    // Verify restoreFromBuffer imports a valid .db file cleanly and rejects invalid files
    const exportedBytes = fs.readFileSync(dbPath);
    const targetDbPath = path.join(tmpDir, 'coworker.db');
    const coworkerDb = new TppDatabase(targetDbPath);
    await coworkerDb.init();
    expect(coworkerDb.listEvents()).toHaveLength(0);

    expect(() => coworkerDb.restoreFromBuffer(new Uint8Array(Buffer.from('not a db')))).toThrow();
    coworkerDb.restoreFromBuffer(new Uint8Array(exportedBytes));
    expect(coworkerDb.listEvents()).toHaveLength(1);
    expect(coworkerDb.listPlayers().length).toBeGreaterThanOrEqual(8);

    fs.rmSync(tmpDir, { recursive: true, force: true });
  });
});
