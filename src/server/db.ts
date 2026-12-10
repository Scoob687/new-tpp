import initSqlJs, { Database, SqlJsStatic } from 'sql.js';
import fs from 'node:fs';
import path from 'node:path';
import {
  Course,
  DEFAULT_PAYOUT_CONFIG,
  DEFAULT_STABLEFORD_POINTS,
  EventBundle,
  EventEntry,
  EventVenue,
  Flight,
  GolfEvent,
  MatchPlayMatch,
  PairingGroup,
  PairingMember,
  Player,
  Round,
  ScoreRecord,
  Team,
  Tee,
} from '@shared/types';

export class TppDatabase {
  private SQL!: SqlJsStatic;
  private db!: Database;
  private dbPath: string;

  constructor(dbPath: string) {
    this.dbPath = dbPath;
  }

  async init(): Promise<void> {
    const wasmCandidates = [
      path.resolve(__dirname, 'sql-wasm.wasm'),
      path.resolve(process.cwd(), 'dist-electron/sql-wasm.wasm'),
      path.resolve(process.cwd(), 'node_modules/sql.js/dist/sql-wasm.wasm'),
      path.resolve(__dirname, '../../node_modules/sql.js/dist/sql-wasm.wasm'),
      path.resolve(__dirname, '../node_modules/sql.js/dist/sql-wasm.wasm'),
    ];
    const wasmFile = wasmCandidates.find((p) => fs.existsSync(p));
    this.SQL = await initSqlJs(
      wasmFile ? { locateFile: () => wasmFile } : undefined
    );

    fs.mkdirSync(path.dirname(this.dbPath), { recursive: true });
    if (fs.existsSync(this.dbPath)) {
      const buf = fs.readFileSync(this.dbPath);
      this.db = new this.SQL.Database(buf);
    } else {
      this.db = new this.SQL.Database();
    }

    this.createSchema();
    this.persist();
  }

  public getDbPath(): string {
    return this.dbPath;
  }

  public persist(): void {
    const data = this.db.export();
    const tmp = `${this.dbPath}.tmp`;
    fs.writeFileSync(tmp, Buffer.from(data));
    fs.renameSync(tmp, this.dbPath);
  }

  public restoreFromBuffer(buf: Uint8Array): void {
    // Verify SQLite magic header ("SQLite format 3\0")
    const header = Buffer.from(buf.slice(0, 16)).toString('utf8');
    if (buf.length < 100 || !header.startsWith('SQLite format 3')) {
      throw new Error('Selected file is not a valid SQLite (.db) database.');
    }

    const candidate = new this.SQL.Database(buf);
    const prevDb = this.db;
    try {
      // Swap in temporarily to run non-destructive migrations & validate schema
      this.db = candidate;
      this.createSchema();
      this.queryAll('SELECT id FROM courses LIMIT 1');
      this.queryAll('SELECT id FROM players LIMIT 1');
      this.queryAll('SELECT id FROM events LIMIT 1');
      this.persist();
      prevDb.close();
    } catch (err) {
      this.db = prevDb;
      candidate.close();
      throw err instanceof Error
        ? err
        : new Error('Database file could not be loaded or is corrupted.');
    }
  }

  private createSchema(): void {
    this.db.run(`
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS courses (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        city TEXT DEFAULT '',
        state TEXT DEFAULT '',
        holes_count INTEGER DEFAULT 18,
        notes TEXT DEFAULT '',
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS tees (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        color TEXT DEFAULT '#1d4ed8',
        gender TEXT DEFAULT 'M',
        course_rating REAL DEFAULT 72.0,
        slope_rating INTEGER DEFAULT 113,
        par_total INTEGER DEFAULT 72,
        pars_json TEXT NOT NULL,
        stroke_index_json TEXT NOT NULL,
        yardages_json TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS players (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        first_name TEXT NOT NULL,
        last_name TEXT NOT NULL,
        email TEXT DEFAULT '',
        phone TEXT DEFAULT '',
        ghin_number TEXT DEFAULT '',
        gender TEXT DEFAULT 'M',
        division_tag TEXT DEFAULT '',
        handicap_index REAL,
        custom_handicap REAL,
        use_custom_handicap INTEGER DEFAULT 0,
        home_course_id INTEGER,
        home_tee_id INTEGER,
        notes TEXT DEFAULT '',
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        subtitle TEXT DEFAULT '',
        start_date TEXT NOT NULL,
        end_date TEXT NOT NULL,
        status TEXT DEFAULT 'setup',
        primary_format TEXT DEFAULT 'stroke_individual',
        handicap_mode TEXT DEFAULT 'whs',
        handicap_allowance_pct REAL DEFAULT 95,
        team_size INTEGER DEFAULT 1,
        best_ball_count INTEGER DEFAULT 1,
        skins_gross_enabled INTEGER DEFAULT 1,
        skins_net_enabled INTEGER DEFAULT 1,
        skins_carryover INTEGER DEFAULT 0,
        skins_scope TEXT DEFAULT 'field',
        skins_gross_pot REAL DEFAULT 0,
        skins_net_pot REAL DEFAULT 0,
        skins_net_max_handicap INTEGER,
        payout_enabled INTEGER DEFAULT 0,
        payout_config_json TEXT NOT NULL,
        stableford_points_json TEXT NOT NULL,
        quota_base INTEGER DEFAULT 36,
        tie_breaker_mode TEXT DEFAULT 'match_of_cards',
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS event_venues (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
        course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
        label TEXT NOT NULL,
        sort_order INTEGER DEFAULT 1
      );

      CREATE TABLE IF NOT EXISTS rounds (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
        round_number INTEGER NOT NULL,
        name TEXT NOT NULL,
        round_date TEXT DEFAULT '',
        start_type TEXT DEFAULT 'tee_times',
        first_tee_time TEXT DEFAULT '08:00',
        interval_minutes INTEGER DEFAULT 10,
        default_venue_id INTEGER
      );

      CREATE TABLE IF NOT EXISTS flights (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        division TEXT DEFAULT 'Open',
        min_index REAL,
        max_index REAL,
        sort_order INTEGER DEFAULT 1,
        pay_field_pct REAL DEFAULT 25,
        custom_purse_pct REAL
      );

      CREATE TABLE IF NOT EXISTS teams (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
        flight_id INTEGER,
        name TEXT NOT NULL,
        team_handicap_override REAL
      );

      CREATE TABLE IF NOT EXISTS event_entries (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
        player_id INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
        flight_id INTEGER,
        team_id INTEGER,
        handicap_index_snapshot REAL,
        manual_course_handicap INTEGER,
        default_tee_id INTEGER,
        paid_entry INTEGER DEFAULT 1,
        in_gross_skins INTEGER DEFAULT 1,
        in_net_skins INTEGER DEFAULT 1,
        UNIQUE(event_id, player_id)
      );

      CREATE TABLE IF NOT EXISTS pairing_groups (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        round_id INTEGER NOT NULL REFERENCES rounds(id) ON DELETE CASCADE,
        event_venue_id INTEGER,
        tee_time TEXT DEFAULT '08:00',
        starting_hole INTEGER DEFAULT 1,
        starting_wave TEXT DEFAULT '',
        group_number INTEGER DEFAULT 1,
        notes TEXT DEFAULT ''
      );

      CREATE TABLE IF NOT EXISTS pairing_members (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        group_id INTEGER NOT NULL REFERENCES pairing_groups(id) ON DELETE CASCADE,
        event_entry_id INTEGER NOT NULL REFERENCES event_entries(id) ON DELETE CASCADE,
        tee_id INTEGER,
        cart_number TEXT DEFAULT '',
        is_walking INTEGER DEFAULT 0,
        seat_position INTEGER DEFAULT 1
      );

      CREATE TABLE IF NOT EXISTS scores (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        round_id INTEGER NOT NULL REFERENCES rounds(id) ON DELETE CASCADE,
        event_entry_id INTEGER NOT NULL REFERENCES event_entries(id) ON DELETE CASCADE,
        event_venue_id INTEGER,
        tee_id INTEGER,
        holes_json TEXT NOT NULL,
        gross_total INTEGER,
        course_handicap INTEGER DEFAULT 0,
        playing_handicap INTEGER DEFAULT 0,
        net_total INTEGER,
        status TEXT DEFAULT 'ok',
        UNIQUE(round_id, event_entry_id)
      );

      CREATE TABLE IF NOT EXISTS match_play_matches (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        round_id INTEGER NOT NULL REFERENCES rounds(id) ON DELETE CASCADE,
        flight_id INTEGER,
        side_a_ids_json TEXT NOT NULL,
        side_b_ids_json TEXT NOT NULL,
        winner TEXT,
        result_text TEXT DEFAULT ''
      );
    `);

    // Non-destructive v2 migration: ensure is_walking exists on older v1 databases
    const pmCols = this.queryAll<{ name: string }>('PRAGMA table_info(pairing_members)');
    if (!pmCols.some((c) => c.name === 'is_walking')) {
      this.db.run('ALTER TABLE pairing_members ADD COLUMN is_walking INTEGER DEFAULT 0');
    }

    // Non-destructive v2.1 migration: ensure skins_net_max_handicap exists on older databases
    const evCols = this.queryAll<{ name: string }>('PRAGMA table_info(events)');
    if (!evCols.some((c) => c.name === 'skins_net_max_handicap')) {
      this.db.run('ALTER TABLE events ADD COLUMN skins_net_max_handicap INTEGER');
    }
  }

  private queryAll<T = Record<string, unknown>>(sql: string, params: unknown[] = []): T[] {
    const stmt = this.db.prepare(sql);
    stmt.bind(params as (string | number | null | Uint8Array)[]);
    const rows: T[] = [];
    while (stmt.step()) {
      rows.push(stmt.getAsObject() as T);
    }
    stmt.free();
    return rows;
  }

  private queryOne<T = Record<string, unknown>>(sql: string, params: unknown[] = []): T | undefined {
    return this.queryAll<T>(sql, params)[0];
  }

  private run(sql: string, params: unknown[] = []): number {
    this.db.run(sql, params as (string | number | null | Uint8Array)[]);
    const res = this.queryOne<{ id: number }>('SELECT last_insert_rowid() as id');
    return res?.id ?? 0;
  }

  // ==================== COURSES & TEES ====================

  listCourses(): Course[] {
    const courses = this.queryAll<Record<string, unknown>>('SELECT * FROM courses ORDER BY name');
    const tees = this.queryAll<Record<string, unknown>>('SELECT * FROM tees ORDER BY id');
    const teesByCourse = new Map<number, Tee[]>();
    for (const t of tees) {
      const mapped = this.mapTee(t);
      const arr = teesByCourse.get(mapped.courseId) ?? [];
      arr.push(mapped);
      teesByCourse.set(mapped.courseId, arr);
    }
    return courses.map((c) => ({
      id: Number(c.id),
      name: String(c.name),
      city: String(c.city ?? ''),
      state: String(c.state ?? ''),
      holesCount: (Number(c.holes_count) === 9 ? 9 : 18) as 9 | 18,
      notes: String(c.notes ?? ''),
      tees: teesByCourse.get(Number(c.id)) ?? [],
    }));
  }

  private mapTee(t: Record<string, unknown>): Tee {
    return {
      id: Number(t.id),
      courseId: Number(t.course_id),
      name: String(t.name),
      color: String(t.color ?? '#1d4ed8'),
      gender: (String(t.gender ?? 'M') as 'M' | 'F' | 'Any'),
      courseRating: Number(t.course_rating ?? 72),
      slopeRating: Number(t.slope_rating ?? 113),
      parTotal: Number(t.par_total ?? 72),
      pars: JSON.parse(String(t.pars_json)),
      strokeIndex: JSON.parse(String(t.stroke_index_json)),
      yardages: JSON.parse(String(t.yardages_json)),
    };
  }

  createCourse(data: Omit<Course, 'id' | 'tees'> & { tees?: Omit<Tee, 'id' | 'courseId'>[] }): Course {
    const courseId = this.run(
      'INSERT INTO courses (name, city, state, holes_count, notes) VALUES (?, ?, ?, ?, ?)',
      [data.name, data.city || '', data.state || '', data.holesCount || 18, data.notes || '']
    );
    if (data.tees) {
      for (const tee of data.tees) {
        this.addTee(courseId, tee);
      }
    }
    this.persist();
    return this.listCourses().find((c) => c.id === courseId)!;
  }

  updateCourse(id: number, data: Partial<Omit<Course, 'id' | 'tees'>>): Course | undefined {
    const existing = this.queryOne('SELECT * FROM courses WHERE id = ?', [id]);
    if (!existing) return undefined;
    this.run('UPDATE courses SET name = ?, city = ?, state = ?, holes_count = ?, notes = ? WHERE id = ?', [
      data.name ?? existing.name,
      data.city ?? existing.city,
      data.state ?? existing.state,
      data.holesCount ?? existing.holes_count,
      data.notes ?? existing.notes,
      id,
    ]);
    this.persist();
    return this.listCourses().find((c) => c.id === id);
  }

  deleteCourse(id: number): void {
    this.run('DELETE FROM courses WHERE id = ?', [id]);
    this.persist();
  }

  addTee(courseId: number, tee: Omit<Tee, 'id' | 'courseId'>): Tee {
    const parTotal = tee.pars.reduce((a, b) => a + Number(b || 0), 0);
    const teeId = this.run(
      `INSERT INTO tees (course_id, name, color, gender, course_rating, slope_rating, par_total, pars_json, stroke_index_json, yardages_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        courseId,
        tee.name,
        tee.color || '#1d4ed8',
        tee.gender || 'M',
        tee.courseRating ?? 72,
        tee.slopeRating ?? 113,
        parTotal || tee.parTotal || 72,
        JSON.stringify(tee.pars),
        JSON.stringify(tee.strokeIndex),
        JSON.stringify(tee.yardages),
      ]
    );
    this.persist();
    return this.mapTee(this.queryOne('SELECT * FROM tees WHERE id = ?', [teeId])!);
  }

  updateTee(teeId: number, tee: Partial<Omit<Tee, 'id' | 'courseId'>>): Tee | undefined {
    const existing = this.queryOne('SELECT * FROM tees WHERE id = ?', [teeId]);
    if (!existing) return undefined;
    const pars = tee.pars ?? JSON.parse(String(existing.pars_json));
    const parTotal = pars.reduce((a: number, b: number) => a + Number(b || 0), 0);
    this.run(
      `UPDATE tees SET name = ?, color = ?, gender = ?, course_rating = ?, slope_rating = ?, par_total = ?, pars_json = ?, stroke_index_json = ?, yardages_json = ? WHERE id = ?`,
      [
        tee.name ?? existing.name,
        tee.color ?? existing.color,
        tee.gender ?? existing.gender,
        tee.courseRating ?? existing.course_rating,
        tee.slopeRating ?? existing.slope_rating,
        parTotal,
        JSON.stringify(pars),
        JSON.stringify(tee.strokeIndex ?? JSON.parse(String(existing.stroke_index_json))),
        JSON.stringify(tee.yardages ?? JSON.parse(String(existing.yardages_json))),
        teeId,
      ]
    );
    this.persist();
    return this.mapTee(this.queryOne('SELECT * FROM tees WHERE id = ?', [teeId])!);
  }

  deleteTee(teeId: number): void {
    this.run('DELETE FROM tees WHERE id = ?', [teeId]);
    this.persist();
  }

  importCourses(
    incoming: (Omit<Course, 'id' | 'tees'> & { tees?: Omit<Tee, 'id' | 'courseId'>[] })[]
  ): { coursesAdded: number; coursesUpdated: number; teesAdded: number; teesUpdated: number } {
    let coursesAdded = 0;
    let coursesUpdated = 0;
    let teesAdded = 0;
    let teesUpdated = 0;

    for (const c of incoming) {
      if (!c.name || !c.name.trim()) continue;
      const existingCourse = this.queryOne<{ id: number }>(
        'SELECT id FROM courses WHERE lower(trim(name)) = lower(trim(?))',
        [c.name]
      );
      let courseId: number;
      if (existingCourse) {
        courseId = Number(existingCourse.id);
        this.run('UPDATE courses SET city = ?, state = ?, holes_count = ?, notes = ? WHERE id = ?', [
          c.city || '',
          c.state || '',
          c.holesCount || 18,
          c.notes || '',
          courseId,
        ]);
        coursesUpdated++;
      } else {
        courseId = this.run(
          'INSERT INTO courses (name, city, state, holes_count, notes) VALUES (?, ?, ?, ?, ?)',
          [c.name.trim(), c.city || '', c.state || '', c.holesCount || 18, c.notes || '']
        );
        coursesAdded++;
      }

      for (const tee of c.tees || []) {
        if (!tee.name || !tee.name.trim()) continue;
        const parTotal = (tee.pars || []).reduce((a, b) => a + Number(b || 0), 0) || tee.parTotal || 72;
        const existingTee = this.queryOne<{ id: number }>(
          'SELECT id FROM tees WHERE course_id = ? AND lower(trim(name)) = lower(trim(?))',
          [courseId, tee.name]
        );
        if (existingTee) {
          this.run(
            `UPDATE tees SET color=?, gender=?, course_rating=?, slope_rating=?, par_total=?, pars_json=?, stroke_index_json=?, yardages_json=? WHERE id=?`,
            [
              tee.color || '#1d4ed8',
              tee.gender || 'M',
              tee.courseRating ?? 72,
              tee.slopeRating ?? 113,
              parTotal,
              JSON.stringify(tee.pars || []),
              JSON.stringify(tee.strokeIndex || []),
              JSON.stringify(tee.yardages || []),
              existingTee.id,
            ]
          );
          teesUpdated++;
        } else {
          this.run(
            `INSERT INTO tees (course_id, name, color, gender, course_rating, slope_rating, par_total, pars_json, stroke_index_json, yardages_json)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              courseId,
              tee.name.trim(),
              tee.color || '#1d4ed8',
              tee.gender || 'M',
              tee.courseRating ?? 72,
              tee.slopeRating ?? 113,
              parTotal,
              JSON.stringify(tee.pars || []),
              JSON.stringify(tee.strokeIndex || []),
              JSON.stringify(tee.yardages || []),
            ]
          );
          teesAdded++;
        }
      }
    }

    this.persist();
    return { coursesAdded, coursesUpdated, teesAdded, teesUpdated };
  }

  // ==================== PLAYERS ====================

  private mapPlayer(r: Record<string, unknown>): Player {
    return {
      id: Number(r.id),
      firstName: String(r.first_name),
      lastName: String(r.last_name),
      email: String(r.email ?? ''),
      phone: String(r.phone ?? ''),
      ghinNumber: String(r.ghin_number ?? ''),
      gender: (String(r.gender ?? 'M') as 'M' | 'F'),
      divisionTag: String(r.division_tag ?? ''),
      handicapIndex: r.handicap_index !== null && r.handicap_index !== undefined ? Number(r.handicap_index) : null,
      customHandicap: r.custom_handicap !== null && r.custom_handicap !== undefined ? Number(r.custom_handicap) : null,
      useCustomHandicap: Boolean(Number(r.use_custom_handicap)),
      homeCourseId: r.home_course_id ? Number(r.home_course_id) : null,
      homeTeeId: r.home_tee_id ? Number(r.home_tee_id) : null,
      notes: String(r.notes ?? ''),
    };
  }

  listPlayers(): Player[] {
    return this.queryAll('SELECT * FROM players ORDER BY last_name, first_name').map((r) => this.mapPlayer(r));
  }

  createPlayer(p: Omit<Player, 'id'>): Player {
    const id = this.run(
      `INSERT INTO players (first_name, last_name, email, phone, ghin_number, gender, division_tag, handicap_index, custom_handicap, use_custom_handicap, home_course_id, home_tee_id, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        p.firstName,
        p.lastName,
        p.email || '',
        p.phone || '',
        p.ghinNumber || '',
        p.gender || 'M',
        p.divisionTag || '',
        p.handicapIndex,
        p.customHandicap,
        p.useCustomHandicap ? 1 : 0,
        p.homeCourseId,
        p.homeTeeId,
        p.notes || '',
      ]
    );
    this.persist();
    return this.mapPlayer(this.queryOne('SELECT * FROM players WHERE id = ?', [id])!);
  }

  bulkImportPlayers(players: Omit<Player, 'id'>[]): { imported: number; updated: number } {
    let imported = 0;
    let updated = 0;
    for (const p of players) {
      let existing: Record<string, unknown> | undefined;
      if (p.ghinNumber) {
        existing = this.queryOne('SELECT * FROM players WHERE ghin_number = ?', [p.ghinNumber]);
      }
      if (!existing) {
        existing = this.queryOne(
          'SELECT * FROM players WHERE lower(first_name) = lower(?) AND lower(last_name) = lower(?)',
          [p.firstName, p.lastName]
        );
      }
      if (existing) {
        this.run(
          `UPDATE players SET email = COALESCE(NULLIF(?, ''), email), phone = COALESCE(NULLIF(?, ''), phone),
           ghin_number = COALESCE(NULLIF(?, ''), ghin_number), gender = ?, division_tag = COALESCE(NULLIF(?, ''), division_tag),
           handicap_index = ?, custom_handicap = ?, use_custom_handicap = ? WHERE id = ?`,
          [
            p.email || '',
            p.phone || '',
            p.ghinNumber || '',
            p.gender || existing.gender,
            p.divisionTag || '',
            p.handicapIndex ?? existing.handicap_index,
            p.customHandicap ?? existing.custom_handicap,
            p.useCustomHandicap ? 1 : Number(existing.use_custom_handicap),
            existing.id,
          ]
        );
        updated++;
      } else {
        this.run(
          `INSERT INTO players (first_name, last_name, email, phone, ghin_number, gender, division_tag, handicap_index, custom_handicap, use_custom_handicap, home_course_id, home_tee_id, notes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            p.firstName,
            p.lastName,
            p.email || '',
            p.phone || '',
            p.ghinNumber || '',
            p.gender || 'M',
            p.divisionTag || '',
            p.handicapIndex,
            p.customHandicap,
            p.useCustomHandicap ? 1 : 0,
            p.homeCourseId ?? null,
            p.homeTeeId ?? null,
            p.notes || '',
          ]
        );
        imported++;
      }
    }
    this.persist();
    return { imported, updated };
  }

  updatePlayer(id: number, p: Partial<Omit<Player, 'id'>>): Player | undefined {
    const ex = this.queryOne('SELECT * FROM players WHERE id = ?', [id]);
    if (!ex) return undefined;
    this.run(
      `UPDATE players SET first_name=?, last_name=?, email=?, phone=?, ghin_number=?, gender=?, division_tag=?,
       handicap_index=?, custom_handicap=?, use_custom_handicap=?, home_course_id=?, home_tee_id=?, notes=? WHERE id=?`,
      [
        p.firstName ?? ex.first_name,
        p.lastName ?? ex.last_name,
        p.email ?? ex.email,
        p.phone ?? ex.phone,
        p.ghinNumber ?? ex.ghin_number,
        p.gender ?? ex.gender,
        p.divisionTag ?? ex.division_tag,
        p.handicapIndex !== undefined ? p.handicapIndex : ex.handicap_index,
        p.customHandicap !== undefined ? p.customHandicap : ex.custom_handicap,
        p.useCustomHandicap !== undefined ? (p.useCustomHandicap ? 1 : 0) : ex.use_custom_handicap,
        p.homeCourseId !== undefined ? p.homeCourseId : ex.home_course_id,
        p.homeTeeId !== undefined ? p.homeTeeId : ex.home_tee_id,
        p.notes ?? ex.notes,
        id,
      ]
    );

    // Keep active/setup tournament entry snapshots in sync when a player's handicap is updated in Master Roster
    if (p.handicapIndex !== undefined) {
      this.run(
        `UPDATE event_entries SET handicap_index_snapshot = ?
         WHERE player_id = ? AND event_id IN (SELECT id FROM events WHERE status != 'completed')`,
        [p.handicapIndex, id]
      );
    }

    this.persist();
    return this.mapPlayer(this.queryOne('SELECT * FROM players WHERE id = ?', [id])!);
  }

  deletePlayer(id: number): void {
    this.run('DELETE FROM players WHERE id = ?', [id]);
    this.persist();
  }

  // ==================== EVENTS ====================

  private mapEvent(r: Record<string, unknown>): GolfEvent {
    return {
      id: Number(r.id),
      name: String(r.name),
      subtitle: String(r.subtitle ?? ''),
      startDate: String(r.start_date),
      endDate: String(r.end_date),
      status: String(r.status) as GolfEvent['status'],
      primaryFormat: String(r.primary_format) as GolfEvent['primaryFormat'],
      handicapMode: String(r.handicap_mode) as 'whs' | 'manual',
      handicapAllowancePct: Number(r.handicap_allowance_pct ?? 95),
      teamSize: Number(r.team_size ?? 1),
      bestBallCount: Number(r.best_ball_count ?? 1),
      skinsGrossEnabled: Boolean(Number(r.skins_gross_enabled)),
      skinsNetEnabled: Boolean(Number(r.skins_net_enabled)),
      skinsCarryover: Boolean(Number(r.skins_carryover)),
      skinsScope: (String(r.skins_scope ?? 'field') as 'flight' | 'division' | 'field'),
      skinsGrossPot: Number(r.skins_gross_pot ?? 0),
      skinsNetPot: Number(r.skins_net_pot ?? 0),
      skinsNetMaxHandicap:
        r.skins_net_max_handicap !== null && r.skins_net_max_handicap !== undefined
          ? Number(r.skins_net_max_handicap)
          : null,
      payoutEnabled: Boolean(Number(r.payout_enabled)),
      payoutConfig: JSON.parse(String(r.payout_config_json)),
      stablefordPoints: JSON.parse(String(r.stableford_points_json)),
      quotaBase: Number(r.quota_base ?? 36),
      tieBreakerMode: (String(r.tie_breaker_mode ?? 'match_of_cards') as 'match_of_cards' | 'tie'),
    };
  }

  listEvents(): GolfEvent[] {
    return this.queryAll('SELECT * FROM events ORDER BY start_date DESC, id DESC').map((r) => this.mapEvent(r));
  }

  createEvent(
    e: Omit<GolfEvent, 'id'> & { venueCourseIds?: { courseId: number; label: string }[]; roundCount?: number }
  ): EventBundle {
    const eventId = this.run(
      `INSERT INTO events (name, subtitle, start_date, end_date, status, primary_format, handicap_mode, handicap_allowance_pct,
        team_size, best_ball_count, skins_gross_enabled, skins_net_enabled, skins_carryover, skins_scope, skins_gross_pot, skins_net_pot,
        skins_net_max_handicap, payout_enabled, payout_config_json, stableford_points_json, quota_base, tie_breaker_mode)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        e.name,
        e.subtitle || '',
        e.startDate,
        e.endDate || e.startDate,
        e.status || 'setup',
        e.primaryFormat || 'stroke_individual',
        e.handicapMode || 'whs',
        e.handicapAllowancePct ?? 95,
        e.teamSize ?? 1,
        e.bestBallCount ?? 1,
        e.skinsGrossEnabled ? 1 : 0,
        e.skinsNetEnabled ? 1 : 0,
        e.skinsCarryover ? 1 : 0,
        e.skinsScope || 'field',
        e.skinsGrossPot ?? 0,
        e.skinsNetPot ?? 0,
        e.skinsNetMaxHandicap ?? null,
        e.payoutEnabled ? 1 : 0,
        JSON.stringify(e.payoutConfig ?? DEFAULT_PAYOUT_CONFIG),
        JSON.stringify(e.stablefordPoints ?? DEFAULT_STABLEFORD_POINTS),
        e.quotaBase ?? 36,
        e.tieBreakerMode || 'match_of_cards',
      ]
    );

    const createdVenueIds: number[] = [];
    if (e.venueCourseIds && e.venueCourseIds.length > 0) {
      e.venueCourseIds.forEach((v, idx) => {
        const vid = this.run(
          'INSERT INTO event_venues (event_id, course_id, label, sort_order) VALUES (?, ?, ?, ?)',
          [eventId, v.courseId, v.label, idx + 1]
        );
        createdVenueIds.push(vid);
      });
    }

    const rCount = Math.max(1, e.roundCount ?? 1);
    for (let r = 1; r <= rCount; r++) {
      const venueId = createdVenueIds[(r - 1) % Math.max(1, createdVenueIds.length)] ?? null;
      this.run(
        `INSERT INTO rounds (event_id, round_number, name, round_date, start_type, first_tee_time, interval_minutes, default_venue_id)
         VALUES (?, ?, ?, ?, 'tee_times', '08:00', 10, ?)`,
        [eventId, r, `Round ${r}`, e.startDate, venueId]
      );
    }

    this.persist();
    return this.getEventBundle(eventId)!;
  }

  updateEvent(id: number, e: Partial<Omit<GolfEvent, 'id'>>): GolfEvent | undefined {
    const ex = this.queryOne('SELECT * FROM events WHERE id = ?', [id]);
    if (!ex) return undefined;
    this.run(
      `UPDATE events SET name=?, subtitle=?, start_date=?, end_date=?, status=?, primary_format=?, handicap_mode=?,
       handicap_allowance_pct=?, team_size=?, best_ball_count=?, skins_gross_enabled=?, skins_net_enabled=?,
       skins_carryover=?, skins_scope=?, skins_gross_pot=?, skins_net_pot=?, skins_net_max_handicap=?, payout_enabled=?, payout_config_json=?,
       stableford_points_json=?, quota_base=?, tie_breaker_mode=? WHERE id=?`,
      [
        e.name ?? ex.name,
        e.subtitle ?? ex.subtitle,
        e.startDate ?? ex.start_date,
        e.endDate ?? ex.end_date,
        e.status ?? ex.status,
        e.primaryFormat ?? ex.primary_format,
        e.handicapMode ?? ex.handicap_mode,
        e.handicapAllowancePct ?? ex.handicap_allowance_pct,
        e.teamSize ?? ex.team_size,
        e.bestBallCount ?? ex.best_ball_count,
        e.skinsGrossEnabled !== undefined ? (e.skinsGrossEnabled ? 1 : 0) : ex.skins_gross_enabled,
        e.skinsNetEnabled !== undefined ? (e.skinsNetEnabled ? 1 : 0) : ex.skins_net_enabled,
        e.skinsCarryover !== undefined ? (e.skinsCarryover ? 1 : 0) : ex.skins_carryover,
        e.skinsScope ?? ex.skins_scope,
        e.skinsGrossPot ?? ex.skins_gross_pot,
        e.skinsNetPot ?? ex.skins_net_pot,
        e.skinsNetMaxHandicap !== undefined ? e.skinsNetMaxHandicap : ex.skins_net_max_handicap,
        e.payoutEnabled !== undefined ? (e.payoutEnabled ? 1 : 0) : ex.payout_enabled,
        e.payoutConfig ? JSON.stringify(e.payoutConfig) : ex.payout_config_json,
        e.stablefordPoints ? JSON.stringify(e.stablefordPoints) : ex.stableford_points_json,
        e.quotaBase ?? ex.quota_base,
        e.tieBreakerMode ?? ex.tie_breaker_mode,
        id,
      ]
    );
    this.persist();
    return this.mapEvent(this.queryOne('SELECT * FROM events WHERE id = ?', [id])!);
  }

  deleteEvent(id: number): void {
    this.run('DELETE FROM events WHERE id = ?', [id]);
    this.persist();
  }

  getEventBundle(eventId: number): EventBundle | undefined {
    const evRow = this.queryOne('SELECT * FROM events WHERE id = ?', [eventId]);
    if (!evRow) return undefined;
    const event = this.mapEvent(evRow);
    const courses = this.listCourses();
    const courseMap = new Map(courses.map((c) => [c.id, c]));

    const venues: EventVenue[] = this.queryAll(
      'SELECT * FROM event_venues WHERE event_id = ? ORDER BY sort_order, id',
      [eventId]
    ).map((v) => ({
      id: Number(v.id),
      eventId: Number(v.event_id),
      courseId: Number(v.course_id),
      label: String(v.label),
      sortOrder: Number(v.sort_order),
      course: courseMap.get(Number(v.course_id)),
    }));

    const rounds: Round[] = this.queryAll(
      'SELECT * FROM rounds WHERE event_id = ? ORDER BY round_number, id',
      [eventId]
    ).map((r) => ({
      id: Number(r.id),
      eventId: Number(r.event_id),
      roundNumber: Number(r.round_number),
      name: String(r.name),
      roundDate: String(r.round_date ?? ''),
      startType: String(r.start_type ?? 'tee_times') as Round['startType'],
      firstTeeTime: String(r.first_tee_time ?? '08:00'),
      intervalMinutes: Number(r.interval_minutes ?? 10),
      defaultVenueId: r.default_venue_id ? Number(r.default_venue_id) : null,
    }));

    const flights: Flight[] = this.queryAll(
      'SELECT * FROM flights WHERE event_id = ? ORDER BY sort_order, id',
      [eventId]
    ).map((f) => ({
      id: Number(f.id),
      eventId: Number(f.event_id),
      name: String(f.name),
      division: String(f.division ?? 'Open'),
      minIndex: f.min_index !== null && f.min_index !== undefined ? Number(f.min_index) : null,
      maxIndex: f.max_index !== null && f.max_index !== undefined ? Number(f.max_index) : null,
      sortOrder: Number(f.sort_order ?? 1),
      payFieldPct: Number(f.pay_field_pct ?? 25),
      customPursePct: f.custom_purse_pct !== null && f.custom_purse_pct !== undefined ? Number(f.custom_purse_pct) : null,
    }));

    const teams: Team[] = this.queryAll('SELECT * FROM teams WHERE event_id = ? ORDER BY id', [eventId]).map(
      (t) => ({
        id: Number(t.id),
        eventId: Number(t.event_id),
        flightId: t.flight_id ? Number(t.flight_id) : null,
        name: String(t.name),
        teamHandicapOverride:
          t.team_handicap_override !== null && t.team_handicap_override !== undefined
            ? Number(t.team_handicap_override)
            : null,
      })
    );

    const players = this.listPlayers();
    const playerMap = new Map(players.map((p) => [p.id, p]));

    const entries: EventEntry[] = this.queryAll(
      'SELECT * FROM event_entries WHERE event_id = ? ORDER BY id',
      [eventId]
    ).map((en) => ({
      id: Number(en.id),
      eventId: Number(en.event_id),
      playerId: Number(en.player_id),
      flightId: en.flight_id ? Number(en.flight_id) : null,
      teamId: en.team_id ? Number(en.team_id) : null,
      handicapIndexSnapshot:
        en.handicap_index_snapshot !== null && en.handicap_index_snapshot !== undefined
          ? Number(en.handicap_index_snapshot)
          : null,
      manualCourseHandicap:
        en.manual_course_handicap !== null && en.manual_course_handicap !== undefined
          ? Number(en.manual_course_handicap)
          : null,
      defaultTeeId: en.default_tee_id ? Number(en.default_tee_id) : null,
      paidEntry: Boolean(Number(en.paid_entry)),
      inGrossSkins: Boolean(Number(en.in_gross_skins)),
      inNetSkins: Boolean(Number(en.in_net_skins)),
      player: playerMap.get(Number(en.player_id)),
    }));

    const roundIds = rounds.map((r) => r.id);
    let groups: PairingGroup[] = [];
    let scores: ScoreRecord[] = [];
    let matches: MatchPlayMatch[] = [];

    if (roundIds.length > 0) {
      const placeholders = roundIds.map(() => '?').join(',');
      const rawGroups = this.queryAll(
        `SELECT * FROM pairing_groups WHERE round_id IN (${placeholders}) ORDER BY round_id, tee_time, starting_hole, group_number`,
        roundIds
      );
      const groupIds = rawGroups.map((g) => Number(g.id));
      const membersByGroup = new Map<number, PairingMember[]>();
      if (groupIds.length > 0) {
        const gPh = groupIds.map(() => '?').join(',');
        const rawMembers = this.queryAll(
          `SELECT * FROM pairing_members WHERE group_id IN (${gPh}) ORDER BY seat_position, id`,
          groupIds
        );
        for (const m of rawMembers) {
          const mapped: PairingMember = {
            id: Number(m.id),
            groupId: Number(m.group_id),
            eventEntryId: Number(m.event_entry_id),
            teeId: m.tee_id ? Number(m.tee_id) : null,
            cartNumber: String(m.cart_number ?? ''),
            isWalking: Boolean(Number(m.is_walking ?? 0)),
            seatPosition: Number(m.seat_position ?? 1),
          };
          const arr = membersByGroup.get(mapped.groupId) ?? [];
          arr.push(mapped);
          membersByGroup.set(mapped.groupId, arr);
        }
      }
      groups = rawGroups.map((g) => ({
        id: Number(g.id),
        roundId: Number(g.round_id),
        eventVenueId: g.event_venue_id ? Number(g.event_venue_id) : null,
        teeTime: String(g.tee_time ?? '08:00'),
        startingHole: Number(g.starting_hole ?? 1),
        startingWave: String(g.starting_wave ?? ''),
        groupNumber: Number(g.group_number ?? 1),
        notes: String(g.notes ?? ''),
        members: membersByGroup.get(Number(g.id)) ?? [],
      }));

      scores = this.queryAll(`SELECT * FROM scores WHERE round_id IN (${placeholders})`, roundIds).map(
        (s) => ({
          id: Number(s.id),
          roundId: Number(s.round_id),
          eventEntryId: Number(s.event_entry_id),
          eventVenueId: s.event_venue_id ? Number(s.event_venue_id) : null,
          teeId: s.tee_id ? Number(s.tee_id) : null,
          holes: JSON.parse(String(s.holes_json)),
          grossTotal: s.gross_total !== null && s.gross_total !== undefined ? Number(s.gross_total) : null,
          courseHandicap: Number(s.course_handicap ?? 0),
          playingHandicap: Number(s.playing_handicap ?? 0),
          netTotal: s.net_total !== null && s.net_total !== undefined ? Number(s.net_total) : null,
          status: String(s.status ?? 'ok') as ScoreRecord['status'],
        })
      );

      matches = this.queryAll(
        `SELECT * FROM match_play_matches WHERE round_id IN (${placeholders}) ORDER BY id`,
        roundIds
      ).map((m) => ({
        id: Number(m.id),
        roundId: Number(m.round_id),
        flightId: m.flight_id ? Number(m.flight_id) : null,
        sideAEntryIds: JSON.parse(String(m.side_a_ids_json)),
        sideBEntryIds: JSON.parse(String(m.side_b_ids_json)),
        winner: m.winner ? (String(m.winner) as 'A' | 'B' | 'halved') : null,
        resultText: String(m.result_text ?? ''),
      }));
    }

    return { event, venues, rounds, flights, teams, entries, groups, scores, matches };
  }

  // ==================== VENUES, ROUNDS, FLIGHTS, ENTRIES, TEAMS ====================

  addEventVenue(eventId: number, courseId: number, label: string): EventVenue {
    const existingCount = this.queryAll('SELECT id FROM event_venues WHERE event_id = ?', [eventId]).length;
    const id = this.run(
      'INSERT INTO event_venues (event_id, course_id, label, sort_order) VALUES (?, ?, ?, ?)',
      [eventId, courseId, label, existingCount + 1]
    );
    this.persist();
    const course = this.listCourses().find((c) => c.id === courseId);
    return { id, eventId, courseId, label, sortOrder: existingCount + 1, course };
  }

  deleteEventVenue(venueId: number): void {
    this.run('DELETE FROM event_venues WHERE id = ?', [venueId]);
    this.persist();
  }

  addRound(eventId: number, r: Partial<Omit<Round, 'id' | 'eventId'>>): Round {
    const existing = this.queryAll('SELECT round_number FROM rounds WHERE event_id = ?', [eventId]);
    const nextNum = existing.reduce((m, row) => Math.max(m, Number(row.round_number)), 0) + 1;
    const id = this.run(
      `INSERT INTO rounds (event_id, round_number, name, round_date, start_type, first_tee_time, interval_minutes, default_venue_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        eventId,
        r.roundNumber ?? nextNum,
        r.name ?? `Round ${nextNum}`,
        r.roundDate ?? '',
        r.startType ?? 'tee_times',
        r.firstTeeTime ?? '08:00',
        r.intervalMinutes ?? 10,
        r.defaultVenueId ?? null,
      ]
    );
    this.persist();
    const row = this.queryOne('SELECT * FROM rounds WHERE id = ?', [id])!;
    return {
      id: Number(row.id),
      eventId: Number(row.event_id),
      roundNumber: Number(row.round_number),
      name: String(row.name),
      roundDate: String(row.round_date ?? ''),
      startType: String(row.start_type) as Round['startType'],
      firstTeeTime: String(row.first_tee_time),
      intervalMinutes: Number(row.interval_minutes),
      defaultVenueId: row.default_venue_id ? Number(row.default_venue_id) : null,
    };
  }

  updateRound(roundId: number, r: Partial<Omit<Round, 'id' | 'eventId'>>): void {
    const ex = this.queryOne('SELECT * FROM rounds WHERE id = ?', [roundId]);
    if (!ex) return;
    this.run(
      `UPDATE rounds SET name=?, round_date=?, start_type=?, first_tee_time=?, interval_minutes=?, default_venue_id=? WHERE id=?`,
      [
        r.name ?? ex.name,
        r.roundDate ?? ex.round_date,
        r.startType ?? ex.start_type,
        r.firstTeeTime ?? ex.first_tee_time,
        r.intervalMinutes ?? ex.interval_minutes,
        r.defaultVenueId !== undefined ? r.defaultVenueId : ex.default_venue_id,
        roundId,
      ]
    );
    this.persist();
  }

  deleteRound(roundId: number): void {
    this.run('DELETE FROM rounds WHERE id = ?', [roundId]);
    this.persist();
  }

  saveFlights(eventId: number, flights: Omit<Flight, 'id' | 'eventId'>[]): Flight[] {
    // Clear existing flight assignments on entries only if removing flights; better to replace and re-assign or update
    this.run('DELETE FROM flights WHERE event_id = ?', [eventId]);
    this.run('UPDATE event_entries SET flight_id = NULL WHERE event_id = ?', [eventId]);
    const created: Flight[] = [];
    flights.forEach((f, idx) => {
      const id = this.run(
        `INSERT INTO flights (event_id, name, division, min_index, max_index, sort_order, pay_field_pct, custom_purse_pct)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          eventId,
          f.name,
          f.division || 'Open',
          f.minIndex,
          f.maxIndex,
          f.sortOrder ?? idx + 1,
          f.payFieldPct ?? 25,
          f.customPursePct ?? null,
        ]
      );
      created.push({ ...f, id, eventId });
    });
    this.persist();
    return created;
  }

  upsertFlight(eventId: number, f: Partial<Flight> & { name: string }): Flight {
    if (f.id) {
      this.run(
        `UPDATE flights SET name=?, division=?, min_index=?, max_index=?, sort_order=?, pay_field_pct=?, custom_purse_pct=? WHERE id=?`,
        [
          f.name,
          f.division ?? 'Open',
          f.minIndex ?? null,
          f.maxIndex ?? null,
          f.sortOrder ?? 1,
          f.payFieldPct ?? 25,
          f.customPursePct ?? null,
          f.id,
        ]
      );
      this.persist();
      const row = this.queryOne('SELECT * FROM flights WHERE id = ?', [f.id])!;
      return {
        id: Number(row.id),
        eventId,
        name: String(row.name),
        division: String(row.division),
        minIndex: row.min_index !== null ? Number(row.min_index) : null,
        maxIndex: row.max_index !== null ? Number(row.max_index) : null,
        sortOrder: Number(row.sort_order),
        payFieldPct: Number(row.pay_field_pct),
        customPursePct: row.custom_purse_pct !== null ? Number(row.custom_purse_pct) : null,
      };
    }
    const existingCount = this.queryAll('SELECT id FROM flights WHERE event_id = ?', [eventId]).length;
    const id = this.run(
      `INSERT INTO flights (event_id, name, division, min_index, max_index, sort_order, pay_field_pct, custom_purse_pct)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        eventId,
        f.name,
        f.division ?? 'Open',
        f.minIndex ?? null,
        f.maxIndex ?? null,
        f.sortOrder ?? existingCount + 1,
        f.payFieldPct ?? 25,
        f.customPursePct ?? null,
      ]
    );
    this.persist();
    return {
      id,
      eventId,
      name: f.name,
      division: f.division ?? 'Open',
      minIndex: f.minIndex ?? null,
      maxIndex: f.maxIndex ?? null,
      sortOrder: f.sortOrder ?? existingCount + 1,
      payFieldPct: f.payFieldPct ?? 25,
      customPursePct: f.customPursePct ?? null,
    };
  }

  deleteFlight(flightId: number): void {
    this.run('UPDATE event_entries SET flight_id = NULL WHERE flight_id = ?', [flightId]);
    this.run('DELETE FROM flights WHERE id = ?', [flightId]);
    this.persist();
  }

  autoFlightEntries(eventId: number, flightCount: number): void {
    const entries = this.queryAll(
      `SELECT ee.id, COALESCE(ee.handicap_index_snapshot, p.handicap_index, 0) as idx
       FROM event_entries ee JOIN players p ON ee.player_id = p.id
       WHERE ee.event_id = ? ORDER BY idx ASC`,
      [eventId]
    );
    if (entries.length === 0) return;
    const count = Math.max(1, Math.min(flightCount, entries.length));
    this.run('DELETE FROM flights WHERE event_id = ?', [eventId]);

    const letters = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
    const baseSize = Math.floor(entries.length / count);
    const remainder = entries.length % count;
    let cursor = 0;

    for (let i = 0; i < count; i++) {
      const size = baseSize + (i < remainder ? 1 : 0);
      const slice = entries.slice(cursor, cursor + size);
      cursor += size;
      const minIdx = slice.length > 0 ? Number(slice[0].idx) : null;
      const maxIdx = slice.length > 0 ? Number(slice[slice.length - 1].idx) : null;
      const flightName = count === 1 ? 'Open Flight' : `Flight ${letters[i] ?? i + 1}`;
      const fId = this.run(
        `INSERT INTO flights (event_id, name, division, min_index, max_index, sort_order, pay_field_pct)
         VALUES (?, ?, 'Open', ?, ?, ?, 25)`,
        [eventId, flightName, minIdx, maxIdx, i + 1]
      );
      for (const item of slice) {
        this.run('UPDATE event_entries SET flight_id = ? WHERE id = ?', [fId, item.id]);
      }
    }
    this.persist();
  }

  addPlayersToEvent(eventId: number, playerIds: number[]): void {
    for (const pid of playerIds) {
      const player = this.queryOne('SELECT * FROM players WHERE id = ?', [pid]);
      if (!player) continue;
      this.run(
        `INSERT OR IGNORE INTO event_entries (event_id, player_id, handicap_index_snapshot, manual_course_handicap, default_tee_id, paid_entry, in_gross_skins, in_net_skins)
         VALUES (?, ?, ?, ?, ?, 1, 1, 1)`,
        [
          eventId,
          pid,
          player.handicap_index,
          Number(player.use_custom_handicap) && player.custom_handicap !== null
            ? Math.round(Number(player.custom_handicap))
            : null,
          player.home_tee_id ?? null,
        ]
      );
    }
    this.persist();
  }

  updateEventEntry(entryId: number, patch: Partial<EventEntry>): void {
    const ex = this.queryOne('SELECT * FROM event_entries WHERE id = ?', [entryId]);
    if (!ex) return;
    this.run(
      `UPDATE event_entries SET flight_id=?, team_id=?, handicap_index_snapshot=?, manual_course_handicap=?,
       default_tee_id=?, paid_entry=?, in_gross_skins=?, in_net_skins=? WHERE id=?`,
      [
        patch.flightId !== undefined ? patch.flightId : ex.flight_id,
        patch.teamId !== undefined ? patch.teamId : ex.team_id,
        patch.handicapIndexSnapshot !== undefined ? patch.handicapIndexSnapshot : ex.handicap_index_snapshot,
        patch.manualCourseHandicap !== undefined ? patch.manualCourseHandicap : ex.manual_course_handicap,
        patch.defaultTeeId !== undefined ? patch.defaultTeeId : ex.default_tee_id,
        patch.paidEntry !== undefined ? (patch.paidEntry ? 1 : 0) : ex.paid_entry,
        patch.inGrossSkins !== undefined ? (patch.inGrossSkins ? 1 : 0) : ex.in_gross_skins,
        patch.inNetSkins !== undefined ? (patch.inNetSkins ? 1 : 0) : ex.in_net_skins,
        entryId,
      ]
    );
    this.persist();
  }

  bulkUpdateEventEntries(entries: (Partial<EventEntry> & { id: number })[]): void {
    for (const entry of entries) {
      const ex = this.queryOne('SELECT * FROM event_entries WHERE id = ?', [entry.id]);
      if (!ex) continue;
      const nextTeeId = entry.defaultTeeId !== undefined ? entry.defaultTeeId : ex.default_tee_id;
      this.run(
        `UPDATE event_entries SET flight_id=?, team_id=?, handicap_index_snapshot=?, manual_course_handicap=?,
         default_tee_id=?, paid_entry=?, in_gross_skins=?, in_net_skins=? WHERE id=?`,
        [
          entry.flightId !== undefined ? entry.flightId : ex.flight_id,
          entry.teamId !== undefined ? entry.teamId : ex.team_id,
          entry.handicapIndexSnapshot !== undefined
            ? entry.handicapIndexSnapshot
            : ex.handicap_index_snapshot,
          entry.manualCourseHandicap !== undefined
            ? entry.manualCourseHandicap
            : ex.manual_course_handicap,
          nextTeeId,
          entry.paidEntry !== undefined ? (entry.paidEntry ? 1 : 0) : ex.paid_entry,
          entry.inGrossSkins !== undefined ? (entry.inGrossSkins ? 1 : 0) : ex.in_gross_skins,
          entry.inNetSkins !== undefined ? (entry.inNetSkins ? 1 : 0) : ex.in_net_skins,
          entry.id,
        ]
      );

      // Keep pairing_members.tee_id synced for any pairing groups at the same course as the selected tee
      if (nextTeeId) {
        const teeRow = this.queryOne<{ course_id: number }>('SELECT course_id FROM tees WHERE id = ?', [
          nextTeeId,
        ]);
        if (teeRow) {
          this.run(
            `UPDATE pairing_members SET tee_id = ?
             WHERE event_entry_id = ?
               AND group_id IN (
                 SELECT pg.id FROM pairing_groups pg
                 JOIN event_venues ev ON pg.event_venue_id = ev.id
                 WHERE ev.course_id = ?
               )`,
            [nextTeeId, entry.id, teeRow.course_id]
          );
        }
      }
    }
    this.persist();
  }

  removeEventEntry(entryId: number): void {
    this.run('DELETE FROM event_entries WHERE id = ?', [entryId]);
    this.persist();
  }

  // ==================== TEAMS ====================

  createTeam(eventId: number, name: string, flightId: number | null, memberEntryIds: number[]): Team {
    const teamId = this.run(
      'INSERT INTO teams (event_id, flight_id, name) VALUES (?, ?, ?)',
      [eventId, flightId, name]
    );
    for (const eid of memberEntryIds) {
      this.run('UPDATE event_entries SET team_id = ? WHERE id = ?', [teamId, eid]);
    }
    this.persist();
    return { id: teamId, eventId, flightId, name, teamHandicapOverride: null };
  }

  deleteTeam(teamId: number): void {
    this.run('UPDATE event_entries SET team_id = NULL WHERE team_id = ?', [teamId]);
    this.run('DELETE FROM teams WHERE id = ?', [teamId]);
    this.persist();
  }

  // ==================== PAIRINGS ====================

  saveRoundPairings(
    roundId: number,
    groups: {
      eventVenueId: number | null;
      teeTime: string;
      startingHole: number;
      startingWave: string;
      groupNumber: number;
      notes: string;
      members: {
        eventEntryId: number;
        teeId: number | null;
        cartNumber?: string;
        isWalking?: boolean;
        seatPosition: number;
      }[];
    }[]
  ): void {
    this.run('DELETE FROM pairing_groups WHERE round_id = ?', [roundId]);
    for (const g of groups) {
      const gId = this.run(
        `INSERT INTO pairing_groups (round_id, event_venue_id, tee_time, starting_hole, starting_wave, group_number, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [roundId, g.eventVenueId, g.teeTime, g.startingHole, g.startingWave || '', g.groupNumber, g.notes || '']
      );
      g.members.forEach((m, idx) => {
        this.run(
          `INSERT INTO pairing_members (group_id, event_entry_id, tee_id, cart_number, is_walking, seat_position)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [
            gId,
            m.eventEntryId,
            m.teeId,
            m.cartNumber || '',
            m.isWalking ? 1 : 0,
            m.seatPosition ?? idx + 1,
          ]
        );
      });
    }
    this.persist();
  }

  // ==================== SCORES ====================

  upsertScore(score: Omit<ScoreRecord, 'id'>): void {
    this.run(
      `INSERT INTO scores (round_id, event_entry_id, event_venue_id, tee_id, holes_json, gross_total, course_handicap, playing_handicap, net_total, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(round_id, event_entry_id) DO UPDATE SET
         event_venue_id=excluded.event_venue_id,
         tee_id=excluded.tee_id,
         holes_json=excluded.holes_json,
         gross_total=excluded.gross_total,
         course_handicap=excluded.course_handicap,
         playing_handicap=excluded.playing_handicap,
         net_total=excluded.net_total,
         status=excluded.status`,
      [
        score.roundId,
        score.eventEntryId,
        score.eventVenueId,
        score.teeId,
        JSON.stringify(score.holes),
        score.grossTotal,
        score.courseHandicap,
        score.playingHandicap,
        score.netTotal,
        score.status || 'ok',
      ]
    );
    this.persist();
  }

  // ==================== MATCH PLAY ====================

  saveRoundMatches(roundId: number, matches: Omit<MatchPlayMatch, 'id' | 'roundId'>[]): void {
    this.run('DELETE FROM match_play_matches WHERE round_id = ?', [roundId]);
    for (const m of matches) {
      this.run(
        `INSERT INTO match_play_matches (round_id, flight_id, side_a_ids_json, side_b_ids_json, winner, result_text)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [roundId, m.flightId, JSON.stringify(m.sideAEntryIds), JSON.stringify(m.sideBEntryIds), m.winner, m.resultText || '']
      );
    }
    this.persist();
  }

  // ==================== DEMO DATA SEED ====================

  seedDemoData(): { eventId: number } {
    const north = this.createCourse({
      name: 'Oakmont Valley — North Course',
      city: 'Lexington',
      state: 'KY',
      holesCount: 18,
      notes: 'Championship parkland layout',
      tees: [
        {
          name: 'Blue (Championship)',
          color: '#1d4ed8',
          gender: 'M',
          courseRating: 72.4,
          slopeRating: 132,
          parTotal: 72,
          pars: [4, 5, 3, 4, 4, 3, 4, 5, 4, 4, 3, 4, 5, 4, 4, 3, 4, 5],
          strokeIndex: [5, 1, 15, 7, 3, 17, 9, 11, 13, 6, 18, 2, 8, 4, 12, 16, 10, 14],
          yardages: [410, 540, 185, 425, 440, 165, 390, 515, 375, 405, 175, 450, 535, 420, 395, 190, 415, 520],
        },
        {
          name: 'White (Member)',
          color: '#e2e8f0',
          gender: 'Any',
          courseRating: 70.1,
          slopeRating: 124,
          parTotal: 72,
          pars: [4, 5, 3, 4, 4, 3, 4, 5, 4, 4, 3, 4, 5, 4, 4, 3, 4, 5],
          strokeIndex: [5, 1, 15, 7, 3, 17, 9, 11, 13, 6, 18, 2, 8, 4, 12, 16, 10, 14],
          yardages: [380, 505, 160, 395, 410, 145, 365, 485, 350, 375, 155, 415, 500, 390, 365, 165, 385, 490],
        },
      ],
    });

    const south = this.createCourse({
      name: 'Oakmont Valley — South Links',
      city: 'Lexington',
      state: 'KY',
      holesCount: 18,
      notes: 'Links-style wind-swept track',
      tees: [
        {
          name: 'Gold (Tournament)',
          color: '#ca8a04',
          gender: 'M',
          courseRating: 73.6,
          slopeRating: 137,
          parTotal: 72,
          pars: [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 4, 5, 3, 4, 4, 3, 5, 4],
          strokeIndex: [3, 9, 17, 1, 7, 13, 15, 5, 11, 4, 10, 2, 18, 6, 14, 16, 8, 12],
          yardages: [425, 405, 195, 560, 430, 395, 170, 445, 530, 415, 390, 550, 160, 435, 385, 180, 525, 440],
        },
        {
          name: 'White (Member)',
          color: '#e2e8f0',
          gender: 'Any',
          courseRating: 71.0,
          slopeRating: 127,
          parTotal: 72,
          pars: [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 4, 5, 3, 4, 4, 3, 5, 4],
          strokeIndex: [3, 9, 17, 1, 7, 13, 15, 5, 11, 4, 10, 2, 18, 6, 14, 16, 8, 12],
          yardages: [390, 375, 170, 520, 400, 370, 150, 410, 495, 385, 360, 510, 140, 400, 360, 160, 490, 405],
        },
      ],
    });

    const demoPlayers: Omit<Player, 'id'>[] = [
      { firstName: 'Michael', lastName: 'Bennett', email: 'mbennett@example.com', phone: '', ghinNumber: '4829103', gender: 'M', divisionTag: 'Open', handicapIndex: 3.2, customHandicap: null, useCustomHandicap: false, homeCourseId: north.id, homeTeeId: north.tees[0].id, notes: '' },
      { firstName: 'David', lastName: 'Callahan', email: 'dcallahan@example.com', phone: '', ghinNumber: '3910482', gender: 'M', divisionTag: 'Open', handicapIndex: 5.8, customHandicap: null, useCustomHandicap: false, homeCourseId: north.id, homeTeeId: north.tees[0].id, notes: '' },
      { firstName: 'Ryan', lastName: 'Kowalski', email: 'rkowalski@example.com', phone: '', ghinNumber: '5928371', gender: 'M', divisionTag: 'Open', handicapIndex: 7.4, customHandicap: null, useCustomHandicap: false, homeCourseId: north.id, homeTeeId: north.tees[0].id, notes: '' },
      { firstName: 'Tyler', lastName: 'Hendershot', email: 'thendershot@example.com', phone: '', ghinNumber: '7482910', gender: 'M', divisionTag: 'Open', handicapIndex: 8.9, customHandicap: null, useCustomHandicap: false, homeCourseId: north.id, homeTeeId: north.tees[1].id, notes: '' },
      { firstName: 'Greg', lastName: 'Vance', email: 'gvance@example.com', phone: '', ghinNumber: '6619204', gender: 'M', divisionTag: 'Senior', handicapIndex: 11.2, customHandicap: null, useCustomHandicap: false, homeCourseId: north.id, homeTeeId: north.tees[1].id, notes: '' },
      { firstName: 'Kevin', lastName: 'Okafor', email: 'kokafor@example.com', phone: '', ghinNumber: '2819473', gender: 'M', divisionTag: 'Open', handicapIndex: 12.6, customHandicap: null, useCustomHandicap: false, homeCourseId: north.id, homeTeeId: north.tees[1].id, notes: '' },
      { firstName: 'Marcus', lastName: 'Delgado', email: 'mdelgado@example.com', phone: '', ghinNumber: '9102837', gender: 'M', divisionTag: 'Open', handicapIndex: 14.5, customHandicap: null, useCustomHandicap: false, homeCourseId: north.id, homeTeeId: north.tees[1].id, notes: '' },
      { firstName: 'Paul', lastName: 'Whitaker', email: 'pwhitaker@example.com', phone: '', ghinNumber: '1192834', gender: 'M', divisionTag: 'Senior', handicapIndex: 17.8, customHandicap: null, useCustomHandicap: false, homeCourseId: north.id, homeTeeId: north.tees[1].id, notes: '' },
    ];

    const playerIds = demoPlayers.map((dp) => this.createPlayer(dp).id);

    const bundle = this.createEvent({
      name: 'Two-Venue Member Stroke Play & Skins',
      subtitle: 'North Course (Rd 1) & South Links (Rd 2)',
      startDate: new Date().toISOString().slice(0, 10),
      endDate: new Date().toISOString().slice(0, 10),
      status: 'active',
      primaryFormat: 'stroke_individual',
      handicapMode: 'whs',
      handicapAllowancePct: 95,
      teamSize: 1,
      bestBallCount: 1,
      skinsGrossEnabled: true,
      skinsNetEnabled: true,
      skinsCarryover: false,
      skinsScope: 'field',
      skinsGrossPot: 200,
      skinsNetPot: 200,
      skinsNetMaxHandicap: 24,
      payoutEnabled: true,
      payoutConfig: {
        ...DEFAULT_PAYOUT_CONFIG,
        totalPurse: 1200,
        grossPct: 35,
        netPct: 65,
        flightAllocationMode: 'proportional',
        tieMode: 'split',
        roundTo: 'dollars',
        flightSettings: {},
      },
      stablefordPoints: DEFAULT_STABLEFORD_POINTS,
      quotaBase: 36,
      tieBreakerMode: 'match_of_cards',
      venueCourseIds: [
        { courseId: north.id, label: 'North Course' },
        { courseId: south.id, label: 'South Links' },
      ],
      roundCount: 2,
    });

    this.addPlayersToEvent(bundle.event.id, playerIds);
    this.autoFlightEntries(bundle.event.id, 2);

    const refreshed = this.getEventBundle(bundle.event.id)!;
    // Create pairings for Round 1 (North) and Round 2 (South)
    const r1 = refreshed.rounds[0];
    const r2 = refreshed.rounds[1];
    const v1 = refreshed.venues[0];
    const v2 = refreshed.venues[1];

    if (r1 && v1) {
      this.saveRoundPairings(r1.id, [
        {
          eventVenueId: v1.id,
          teeTime: '08:00',
          startingHole: 1,
          startingWave: '',
          groupNumber: 1,
          notes: '',
          members: refreshed.entries.slice(0, 4).map((e, i) => ({
            eventEntryId: e.id,
            teeId: north.tees[0].id,
            cartNumber: '',
            isWalking: false,
            seatPosition: i + 1,
          })),
        },
        {
          eventVenueId: v1.id,
          teeTime: '08:10',
          startingHole: 1,
          startingWave: '',
          groupNumber: 2,
          notes: '',
          members: refreshed.entries.slice(4, 8).map((e, i) => ({
            eventEntryId: e.id,
            teeId: north.tees[1].id,
            cartNumber: '',
            isWalking: false,
            seatPosition: i + 1,
          })),
        },
      ]);
    }

    if (r2 && v2) {
      this.saveRoundPairings(r2.id, [
        {
          eventVenueId: v2.id,
          teeTime: '08:30',
          startingHole: 1,
          startingWave: '',
          groupNumber: 1,
          notes: '',
          members: refreshed.entries.slice(0, 4).map((e, i) => ({
            eventEntryId: e.id,
            teeId: south.tees[0].id,
            cartNumber: '',
            isWalking: false,
            seatPosition: i + 1,
          })),
        },
        {
          eventVenueId: v2.id,
          teeTime: '08:40',
          startingHole: 1,
          startingWave: '',
          groupNumber: 2,
          notes: '',
          members: refreshed.entries.slice(4, 8).map((e, i) => ({
            eventEntryId: e.id,
            teeId: south.tees[1].id,
            cartNumber: '',
            isWalking: false,
            seatPosition: i + 1,
          })),
        },
      ]);
    }

    return { eventId: bundle.event.id };
  }
}
