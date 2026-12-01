import Database from 'better-sqlite3';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdirSync } from 'node:fs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const dataDir = join(__dirname, '..', 'data');
mkdirSync(dataDir, { recursive: true });

const db = new Database(join(dataDir, 'babytrak.sqlite'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// Babies (profiles). weight/height carry their own unit so US/metric both work.
db.exec(`
  CREATE TABLE IF NOT EXISTS babies (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    name         TEXT NOT NULL,
    birthdate    TEXT,                              -- 'YYYY-MM-DD'
    gender       TEXT NOT NULL DEFAULT 'girl',      -- 'boy' | 'girl'
    weight_grams REAL,                              -- canonical; null = unknown
    weight_unit  TEXT NOT NULL DEFAULT 'lb_oz',     -- display pref: 'lb_oz' | 'kg' | 'g'
    height_cm    REAL,                              -- canonical; null = unknown
    height_unit  TEXT NOT NULL DEFAULT 'in',        -- display pref: 'in' | 'cm'
    created_at   TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- Caregivers (parents/others). They only track their own medications, so the
  -- profile is intentionally minimal compared to a baby.
  CREATE TABLE IF NOT EXISTS caregivers (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    name         TEXT NOT NULL,
    created_at   TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- Unified feeding: breast (nursing), bottle, or both in one session.
  CREATE TABLE IF NOT EXISTS feedings (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    baby_id      INTEGER REFERENCES babies(id),
    type         TEXT NOT NULL DEFAULT 'breast',   -- 'breast' | 'bottle' | 'both' | 'solid'
    start_time   TEXT NOT NULL,
    end_time     TEXT,
    left_seconds  INTEGER NOT NULL DEFAULT 0,      -- breast portion
    right_seconds INTEGER NOT NULL DEFAULT 0,      -- breast portion
    bottle_seconds INTEGER NOT NULL DEFAULT 0,     -- bottle portion duration
    amount       REAL,                             -- bottle portion volume
    unit         TEXT NOT NULL DEFAULT 'ml',        -- 'ml' | 'oz'
    milk_type    TEXT NOT NULL DEFAULT 'breast',   -- 'breast' | 'formula'
    food         TEXT,                             -- solid feeds: what was eaten
    comment      TEXT,
    created_at   TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS pumps (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    baby_id      INTEGER REFERENCES babies(id),
    start_time   TEXT NOT NULL,
    end_time     TEXT,
    amount       REAL,                             -- volume collected; null = not recorded
    unit         TEXT NOT NULL DEFAULT 'ml',        -- 'ml' | 'oz'
    duration_seconds INTEGER NOT NULL DEFAULT 0,
    comment      TEXT,
    created_at   TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS diapers (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    baby_id      INTEGER REFERENCES babies(id),
    time         TEXT NOT NULL,
    wet          INTEGER NOT NULL DEFAULT 0,        -- 0 | 1
    dirty        INTEGER NOT NULL DEFAULT 0,        -- 0 | 1
    stool_amount  TEXT,                             -- 'light'|'medium'|'heavy'|'blowout' (dirty only)
    stool_color   TEXT,                             -- named swatch (dirty only)
    stool_texture TEXT,                             -- 'runny'|'seedy'|'pasty'|'mushy'|'pebbles' (dirty only)
    comment      TEXT,
    created_at   TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- Catalog of medication names the user has entered before, kept only for
  -- reuse suggestions in the form.
  -- Name is unique within a category (see idx_med_name_cat) rather than globally,
  -- so the same drug name can exist in both the baby and caregiver dropdowns.
  CREATE TABLE IF NOT EXISTS medications (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    name         TEXT NOT NULL,
    default_unit TEXT NOT NULL DEFAULT 'ml',         -- 'pills' | 'mg' | 'drops' | 'ml'
    default_amount REAL,                             -- dose prefilled when picked; null = none
    category     TEXT NOT NULL DEFAULT 'baby',       -- 'baby' | 'caregiver' (which dropdown it shows in)
    hidden       INTEGER NOT NULL DEFAULT 0,         -- 1 = left out of the dropdown
    min_interval_minutes INTEGER,                    -- warn on a dose sooner than this after another; null = no limit
    max_per_day  INTEGER,                            -- warn past this many doses in 24 hours; null = no limit
    is_custom    INTEGER NOT NULL DEFAULT 0,
    created_at   TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- A logged dose given to a baby OR a caregiver. Exactly one of baby_id /
  -- caregiver_id is set. Name is denormalized so history survives even if the
  -- catalog entry is later removed.
  CREATE TABLE IF NOT EXISTS med_doses (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    baby_id      INTEGER REFERENCES babies(id),
    caregiver_id INTEGER REFERENCES caregivers(id),
    name         TEXT NOT NULL,
    amount       REAL,                               -- dose given; null = not recorded
    unit         TEXT NOT NULL DEFAULT 'ml',         -- 'pills' | 'mg' | 'drops' | 'ml'
    time         TEXT NOT NULL,
    comment      TEXT,
    created_at   TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- Catalog of milestone titles the user has entered before, kept only for
  -- reuse suggestions in the form.
  CREATE TABLE IF NOT EXISTS milestone_types (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    name         TEXT NOT NULL,
    is_custom    INTEGER NOT NULL DEFAULT 0,
    created_at   TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- A milestone a baby reached: a moment in time with a title and optional note.
  -- Name is denormalized so history survives even if the catalog entry is later
  -- removed.
  CREATE TABLE IF NOT EXISTS milestones (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    baby_id      INTEGER REFERENCES babies(id),
    name         TEXT NOT NULL,
    time         TEXT NOT NULL,
    comment      TEXT,
    created_at   TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- A sleep/nap session. end_time NULL means the nap is still in progress: the
  -- live timer is derived from start_time vs. now, so it survives reloads and app
  -- closes. Stopping sets end_time; duration is simply end - start.
  CREATE TABLE IF NOT EXISTS sleeps (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    baby_id      INTEGER REFERENCES babies(id),
    start_time   TEXT NOT NULL,
    end_time     TEXT,
    comment      TEXT,
    created_at   TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- A measurement taken at a point in time: weight and/or length(height). Values
  -- are stored canonically (grams / cm) with the unit the user entered in, so the
  -- same display preference as the baby profile can be honored. At least one of
  -- weight_grams / height_cm is set per row (the form requires it).
  CREATE TABLE IF NOT EXISTS measurements (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    baby_id      INTEGER REFERENCES babies(id),
    time         TEXT NOT NULL,
    weight_grams REAL,                              -- canonical; null = not recorded
    weight_unit  TEXT NOT NULL DEFAULT 'lb_oz',     -- display pref: 'lb_oz' | 'kg' | 'g'
    height_cm    REAL,                              -- canonical; null = not recorded
    height_unit  TEXT NOT NULL DEFAULT 'in',        -- display pref: 'in' | 'cm'
    comment      TEXT,
    created_at   TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- A temperature reading taken at a point in time. Like med_doses it can belong
  -- to a baby OR a caregiver (exactly one is set). The value is stored in the
  -- unit it was entered in ('F' | 'C') since the conversion is trivial.
  CREATE TABLE IF NOT EXISTS temperatures (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    baby_id      INTEGER REFERENCES babies(id),
    caregiver_id INTEGER REFERENCES caregivers(id),
    time         TEXT NOT NULL,
    temp         REAL NOT NULL,                     -- value, in the given unit
    unit         TEXT NOT NULL DEFAULT 'F',         -- 'F' | 'C'
    method       TEXT NOT NULL DEFAULT 'oral',      -- 'oral' | 'forehead' | 'axillary'
    comment      TEXT,
    created_at   TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- A blood-pressure reading for a baby OR a caregiver (exactly one owner set),
  -- like temperatures. Stored in mmHg (the universal cuff unit) so no conversion
  -- is needed. Pulse is optional — many cuffs report it alongside the reading.
  CREATE TABLE IF NOT EXISTS blood_pressures (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    baby_id      INTEGER REFERENCES babies(id),
    caregiver_id INTEGER REFERENCES caregivers(id),
    time         TEXT NOT NULL,
    systolic     INTEGER NOT NULL,                  -- top number, mmHg
    diastolic    INTEGER NOT NULL,                  -- bottom number, mmHg
    pulse        INTEGER,                           -- bpm; null = not recorded
    comment      TEXT,
    created_at   TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- A blood-sugar (glucose) reading for a baby OR a caregiver (exactly one owner
  -- set), like temperatures/blood_pressures. The value is stored in the unit it
  -- was entered in ('mg/dL' | 'mmol/L') since the conversion is a simple factor.
  -- The context column records when the reading was taken (fasting, before/after
  -- a meal, bedtime, random), which is what makes a glucose number interpretable.
  CREATE TABLE IF NOT EXISTS blood_sugars (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    baby_id      INTEGER REFERENCES babies(id),
    caregiver_id INTEGER REFERENCES caregivers(id),
    time         TEXT NOT NULL,
    value        REAL NOT NULL,                     -- reading, in the given unit
    unit         TEXT NOT NULL DEFAULT 'mg/dL',     -- 'mg/dL' | 'mmol/L'
    context      TEXT NOT NULL DEFAULT 'random',    -- 'fasting'|'before_meal'|'after_meal'|'bedtime'|'random'
    comment      TEXT,
    created_at   TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- A menstrual period, tracked by a caregiver. The start and the end are logged
  -- as separate events days apart, so one row accumulates: end_time NULL means
  -- the period is still running — the same in-progress convention as sleeps.
  --
  -- Start and end are only recorded to day + half-of-day precision, so each is
  -- stored twice: *_time is the canonical instant (ordering, timeline placement,
  -- day bucketing) and *_half is the answer the caregiver actually gave, which
  -- is what gets displayed. Same canonical-value-plus-display-form split as
  -- weight_grams / weight_unit; reading the half back out of the instant would
  -- flip if the device's timezone changed mid-cycle.
  CREATE TABLE IF NOT EXISTS periods (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    caregiver_id  INTEGER REFERENCES caregivers(id),
    start_time    TEXT NOT NULL,
    start_half    TEXT NOT NULL DEFAULT 'am',      -- 'am' | 'pm'
    start_comment TEXT,
    end_time      TEXT,                            -- null = period still running
    end_half      TEXT,                            -- 'am' | 'pm'; null while running
    end_comment   TEXT,
    created_at    TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- Catalog of symptom names the user has entered before, kept only for reuse
  -- suggestions in the form.
  CREATE TABLE IF NOT EXISTS symptom_types (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    name         TEXT NOT NULL,
    is_custom    INTEGER NOT NULL DEFAULT 0,
    created_at   TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- A symptom a caregiver logged. Unlike the period's own start/end, a symptom
  -- is a moment, so it carries a full timestamp. period_id is derived from that
  -- timestamp (the period whose window contains it) and is null for a symptom
  -- logged outside every period. Name is denormalized so history survives even
  -- if the catalog entry is later removed.
  CREATE TABLE IF NOT EXISTS period_symptoms (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    caregiver_id INTEGER REFERENCES caregivers(id),
    period_id    INTEGER REFERENCES periods(id),
    name         TEXT NOT NULL,
    severity     TEXT NOT NULL DEFAULT 'mild',     -- 'mild' | 'moderate' | 'severe'
    time         TEXT NOT NULL,
    comment      TEXT,
    created_at   TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

// --- Lightweight migrations ---
function columnExists(table, col) {
  return db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === col);
}
function ensureColumn(table, col, def) {
  if (!columnExists(table, col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
}
function tableExists(name) {
  return !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name);
}

for (const table of ['diapers', 'pumps']) {
  ensureColumn(table, 'baby_id', 'INTEGER REFERENCES babies(id)');
}
// Stool detail, only meaningful when a diaper is dirty (all null otherwise).
ensureColumn('diapers', 'stool_amount', 'TEXT');   // 'light' | 'medium' | 'heavy' | 'blowout'
ensureColumn('diapers', 'stool_color', 'TEXT');    // named swatch, e.g. 'yellow'
ensureColumn('diapers', 'stool_texture', 'TEXT');  // 'runny' | 'seedy' | 'pasty' | 'mushy' | 'pebbles'
ensureColumn('feedings', 'bottle_seconds', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('feedings', 'food', 'TEXT'); // solid feeds only
// Babies created under the older weight/height-with-simple-unit schema.
ensureColumn('babies', 'weight_grams', 'REAL');
ensureColumn('babies', 'height_cm', 'REAL');
ensureColumn('babies', 'weight_unit', "TEXT NOT NULL DEFAULT 'lb_oz'");
ensureColumn('babies', 'height_unit', "TEXT NOT NULL DEFAULT 'in'");
// Caregiver medication tracking: doses can belong to a caregiver instead of a
// baby, and the catalog is split into baby vs. caregiver dropdowns.
ensureColumn('med_doses', 'caregiver_id', 'INTEGER REFERENCES caregivers(id)');
ensureColumn('medications', 'category', "TEXT NOT NULL DEFAULT 'baby'");
// Temperature reading method (added after the temperatures table shipped).
ensureColumn('temperatures', 'method', "TEXT NOT NULL DEFAULT 'oral'");
// Where a measurement was taken: 'home' | 'doctor'; null for rows from before
// this was tracked.
ensureColumn('measurements', 'source', 'TEXT');

// Older databases created `medications.name` with a global UNIQUE constraint.
// Rebuild the table without it so a name can live in both categories; the
// (name, category) pair stays unique via idx_med_name_cat below.
const medSql = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='medications'").get()?.sql || '';
if (/UNIQUE/i.test(medSql)) {
  db.transaction(() => {
    db.exec(`
      ALTER TABLE medications RENAME TO medications_old;
      CREATE TABLE medications (
        id           INTEGER PRIMARY KEY AUTOINCREMENT,
        name         TEXT NOT NULL,
        default_unit TEXT NOT NULL DEFAULT 'ml',
        category     TEXT NOT NULL DEFAULT 'baby',
        is_custom    INTEGER NOT NULL DEFAULT 0,
        created_at   TEXT NOT NULL DEFAULT (datetime('now'))
      );
      INSERT INTO medications (id, name, default_unit, category, is_custom, created_at)
        SELECT id, name, default_unit, COALESCE(category, 'baby'), is_custom, created_at FROM medications_old;
      DROP TABLE medications_old;
    `);
  })();
}

// Managed from Settings: the dose prefilled when a medication is picked, and
// hiding one-offs from the dropdown. Added after the rebuild above, which only
// copies the original columns.
ensureColumn('medications', 'default_amount', 'REAL');
ensureColumn('medications', 'hidden', 'INTEGER NOT NULL DEFAULT 0');
// Dose spacing, also from Settings: the dose form warns (never blocks) on a
// dose too soon after another, or one too many in 24 hours.
ensureColumn('medications', 'min_interval_minutes', 'INTEGER');
ensureColumn('medications', 'max_per_day', 'INTEGER');

// Web push. The VAPID key pair identifies this server to the browsers' push
// services; it is made once and kept here so it is backed up with everything
// else (losing it means every device has to turn notifications on again).
// One subscription per device that turned notifications on.
db.exec(`
  CREATE TABLE IF NOT EXISTS push_vapid (
    id          INTEGER PRIMARY KEY CHECK (id = 1),
    public_key  TEXT NOT NULL,
    private_key TEXT NOT NULL,
    created_at  TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS push_subscriptions (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    endpoint    TEXT NOT NULL UNIQUE,
    p256dh      TEXT NOT NULL,
    auth        TEXT NOT NULL,
    origin      TEXT NOT NULL,                     -- the site it was made on; the VAPID subject
    user_agent  TEXT,
    created_at  TEXT NOT NULL DEFAULT (datetime('now'))
  );
  -- Reminders set in Settings → Notifications: "notify when it has been
  -- <minutes> since the last <kind> for <subject>". Sent once per latest entry:
  -- notified_for is the time of the entry the last reminder was about, so the
  -- next one waits for something new to be logged.
  CREATE TABLE IF NOT EXISTS reminders (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    subject_type TEXT NOT NULL,                    -- 'baby' | 'caregiver'
    subject_id   INTEGER NOT NULL,
    kind         TEXT NOT NULL,                    -- 'feed' | 'sleep' | 'diaper' | 'pump' | 'med'
    filter       TEXT,                             -- feed: 'milk'|'solid'; diaper: 'wet'|'dirty'; med: its name; null = any
    minutes      INTEGER NOT NULL,
    quiet_start  TEXT,                             -- 'HH:MM' local, both or neither
    quiet_end    TEXT,
    enabled      INTEGER NOT NULL DEFAULT 1,
    notified_for TEXT,
    created_at   TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

// Fold the old split breast_feedings / bottle_feedings tables into `feedings`.
// Runs once: the legacy tables are dropped afterward so it can't repeat.
if (tableExists('breast_feedings') || tableExists('bottle_feedings')) {
  db.transaction(() => {
    if (tableExists('breast_feedings')) {
      ensureColumn('breast_feedings', 'baby_id', 'INTEGER');
      db.exec(`
        INSERT INTO feedings (baby_id, type, start_time, end_time, left_seconds, right_seconds, milk_type, comment, created_at)
        SELECT baby_id, 'breast', start_time, end_time, left_seconds, right_seconds, milk_type, comment, created_at
        FROM breast_feedings;
      `);
      db.exec('DROP TABLE breast_feedings;');
    }
    if (tableExists('bottle_feedings')) {
      ensureColumn('bottle_feedings', 'baby_id', 'INTEGER');
      db.exec(`
        INSERT INTO feedings (baby_id, type, start_time, end_time, amount, unit, milk_type, comment, created_at)
        SELECT baby_id, 'bottle', start_time, end_time, amount, unit, milk_type, comment, created_at
        FROM bottle_feedings;
      `);
      db.exec('DROP TABLE bottle_feedings;');
    }
  })();
}

// Older builds shipped curated defaults in these catalogs. Remove any entries
// the user never actually logged, and keep used ones by converting them to the
// same custom rows newer builds create.
db.transaction(() => {
  db.prepare(`
    DELETE FROM medications
    WHERE is_custom = 0
      AND NOT EXISTS (
        SELECT 1
        FROM med_doses d
        WHERE d.name = medications.name COLLATE NOCASE
          AND ((medications.category = 'baby' AND d.baby_id IS NOT NULL)
            OR (medications.category = 'caregiver' AND d.caregiver_id IS NOT NULL))
      )
  `).run();
  db.prepare(`
    UPDATE medications
    SET is_custom = 1
    WHERE is_custom = 0
      AND EXISTS (
        SELECT 1
        FROM med_doses d
        WHERE d.name = medications.name COLLATE NOCASE
          AND ((medications.category = 'baby' AND d.baby_id IS NOT NULL)
            OR (medications.category = 'caregiver' AND d.caregiver_id IS NOT NULL))
      )
  `).run();

  db.prepare(`
    DELETE FROM milestone_types
    WHERE is_custom = 0
      AND NOT EXISTS (
        SELECT 1
        FROM milestones m
        WHERE m.name = milestone_types.name COLLATE NOCASE
      )
  `).run();
  db.prepare(`
    UPDATE milestone_types
    SET is_custom = 1
    WHERE is_custom = 0
      AND EXISTS (
        SELECT 1
        FROM milestones m
        WHERE m.name = milestone_types.name COLLATE NOCASE
      )
  `).run();

  db.prepare(`
    DELETE FROM symptom_types
    WHERE is_custom = 0
      AND NOT EXISTS (
        SELECT 1
        FROM period_symptoms s
        WHERE s.name = symptom_types.name COLLATE NOCASE
      )
  `).run();
  db.prepare(`
    UPDATE symptom_types
    SET is_custom = 1
    WHERE is_custom = 0
      AND EXISTS (
        SELECT 1
        FROM period_symptoms s
        WHERE s.name = symptom_types.name COLLATE NOCASE
      )
  `).run();
})();

db.exec(`
  CREATE INDEX IF NOT EXISTS idx_feeding_baby ON feedings(baby_id);
  CREATE INDEX IF NOT EXISTS idx_diaper_baby ON diapers(baby_id);
  CREATE INDEX IF NOT EXISTS idx_pump_baby ON pumps(baby_id);
  CREATE INDEX IF NOT EXISTS idx_meddose_baby ON med_doses(baby_id);
  CREATE INDEX IF NOT EXISTS idx_meddose_caregiver ON med_doses(caregiver_id);
  CREATE INDEX IF NOT EXISTS idx_milestone_baby ON milestones(baby_id);
  CREATE INDEX IF NOT EXISTS idx_sleep_baby ON sleeps(baby_id);
  CREATE INDEX IF NOT EXISTS idx_measurement_baby ON measurements(baby_id);
  CREATE INDEX IF NOT EXISTS idx_temperature_baby ON temperatures(baby_id);
  CREATE INDEX IF NOT EXISTS idx_temperature_caregiver ON temperatures(caregiver_id);
  CREATE INDEX IF NOT EXISTS idx_bloodpressure_baby ON blood_pressures(baby_id);
  CREATE INDEX IF NOT EXISTS idx_bloodpressure_caregiver ON blood_pressures(caregiver_id);
  CREATE INDEX IF NOT EXISTS idx_bloodsugar_baby ON blood_sugars(baby_id);
  CREATE INDEX IF NOT EXISTS idx_bloodsugar_caregiver ON blood_sugars(caregiver_id);
  CREATE INDEX IF NOT EXISTS idx_period_caregiver ON periods(caregiver_id);
  CREATE INDEX IF NOT EXISTS idx_symptom_caregiver ON period_symptoms(caregiver_id);
  CREATE INDEX IF NOT EXISTS idx_symptom_period ON period_symptoms(period_id);
  CREATE UNIQUE INDEX IF NOT EXISTS idx_med_name_cat ON medications(name, category);
  CREATE UNIQUE INDEX IF NOT EXISTS idx_milestone_type_name ON milestone_types(name);
  CREATE UNIQUE INDEX IF NOT EXISTS idx_symptom_type_name ON symptom_types(name);
`);

export default db;
