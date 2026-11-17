
CREATE TABLE IF NOT EXISTS members (
 id SERIAL PRIMARY KEY, email TEXT NOT NULL UNIQUE,
 name TEXT NOT NULL, password TEXT NOT NULL, preferences TEXT NOT NULL DEFAULT '{}', bio TEXT NOT NULL DEFAULT '', password_changed_at TEXT, email_verified_at TEXT
);
CREATE TABLE IF NOT EXISTS sessions (
 token TEXT PRIMARY KEY, member_id INTEGER NOT NULL REFERENCES members(id), expires DOUBLE PRECISION NOT NULL
);
CREATE TABLE IF NOT EXISTS session_records (
 id SERIAL PRIMARY KEY, public_id TEXT NOT NULL UNIQUE, token_digest TEXT NOT NULL UNIQUE,
 member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
 created DOUBLE PRECISION, last_seen DOUBLE PRECISION, expires DOUBLE PRECISION NOT NULL,
 browser TEXT NOT NULL, system TEXT NOT NULL, device TEXT NOT NULL, network TEXT NOT NULL,
 source TEXT NOT NULL, ended_at DOUBLE PRECISION, end_reason TEXT
);
CREATE INDEX IF NOT EXISTS session_record_member ON session_records(member_id,id DESC);
CREATE TABLE IF NOT EXISTS mail_jobs (
 id TEXT PRIMARY KEY, status TEXT NOT NULL CHECK(status IN ('queued','sending','sent','failed')),
 created DOUBLE PRECISION NOT NULL, available DOUBLE PRECISION NOT NULL, expires DOUBLE PRECISION NOT NULL, attempts INTEGER NOT NULL,
 lease TEXT, lease_until DOUBLE PRECISION, finished DOUBLE PRECISION, last_error TEXT
);
CREATE INDEX IF NOT EXISTS mail_jobs_ready ON mail_jobs(status,available);
CREATE TABLE IF NOT EXISTS maintenance_state (key TEXT PRIMARY KEY,value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS auth_limits (
 bucket TEXT PRIMARY KEY, identity TEXT, attempts INTEGER NOT NULL,
 window_started DOUBLE PRECISION NOT NULL, window_seconds INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS auth_limit_identity ON auth_limits(identity);
CREATE TABLE IF NOT EXISTS password_attempts (
 member_id INTEGER PRIMARY KEY REFERENCES members(id) ON DELETE CASCADE,
 failures INTEGER NOT NULL, window_started DOUBLE PRECISION NOT NULL
);
CREATE TABLE IF NOT EXISTS password_reset_tokens (
 digest TEXT PRIMARY KEY, member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
 created DOUBLE PRECISION NOT NULL, expires DOUBLE PRECISION NOT NULL
);
CREATE INDEX IF NOT EXISTS reset_token_member ON password_reset_tokens(member_id);
CREATE TABLE IF NOT EXISTS password_reset_limits (
 bucket TEXT PRIMARY KEY, attempts INTEGER NOT NULL, window_started DOUBLE PRECISION NOT NULL, last_request DOUBLE PRECISION NOT NULL
);
CREATE TABLE IF NOT EXISTS email_tokens (
 digest TEXT PRIMARY KEY, member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
 purpose TEXT NOT NULL CHECK(purpose IN ('verify','change')), target_email TEXT NOT NULL,
 original_email TEXT NOT NULL, created DOUBLE PRECISION NOT NULL, expires DOUBLE PRECISION NOT NULL,
 UNIQUE(member_id,purpose)
);
CREATE TABLE IF NOT EXISTS activities (
 id SERIAL PRIMARY KEY, host_id INTEGER NOT NULL REFERENCES members(id),
 title TEXT NOT NULL, description TEXT NOT NULL, category TEXT NOT NULL,
 start TEXT NOT NULL, "end" TEXT NOT NULL, deadline TEXT NOT NULL,
 location TEXT NOT NULL, capacity INTEGER NOT NULL CHECK(capacity > 0),
 urgency TEXT NOT NULL CHECK(urgency IN ('urgent','soon','long')),
 conditions TEXT NOT NULL DEFAULT '', latitude DOUBLE PRECISION, longitude DOUBLE PRECISION,
 is_online INTEGER NOT NULL DEFAULT 0 CHECK(is_online IN (0,1)),
 status TEXT NOT NULL DEFAULT 'OPEN'
 CHECK(status IN ('OPEN','CLOSED','COMPLETED'))
);
CREATE TABLE IF NOT EXISTS applications (
 id SERIAL PRIMARY KEY, activity_id INTEGER NOT NULL REFERENCES activities(id),
 member_id INTEGER NOT NULL REFERENCES members(id), message TEXT NOT NULL DEFAULT '',
 status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','ACCEPTED','REJECTED')), created TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS one_pending ON applications(activity_id,member_id) WHERE status='PENDING';
CREATE TABLE IF NOT EXISTS participations (
 id SERIAL PRIMARY KEY, activity_id INTEGER NOT NULL REFERENCES activities(id),
 member_id INTEGER NOT NULL REFERENCES members(id), application_id INTEGER UNIQUE REFERENCES applications(id),
 role TEXT NOT NULL DEFAULT 'MEMBER', status TEXT NOT NULL DEFAULT 'ACTIVE'
 CHECK(status IN ('ACTIVE','LEFT','REMOVED'))
);
CREATE UNIQUE INDEX IF NOT EXISTS one_active ON participations(activity_id,member_id) WHERE status='ACTIVE';
CREATE TABLE IF NOT EXISTS notifications (
 id SERIAL PRIMARY KEY, member_id INTEGER NOT NULL REFERENCES members(id),
 activity_id INTEGER NOT NULL REFERENCES activities(id), text TEXT NOT NULL,
 created TEXT NOT NULL, "read" INTEGER NOT NULL DEFAULT 0, event_key TEXT UNIQUE,
 kind TEXT NOT NULL DEFAULT 'general', scheduled_for TEXT
);
CREATE INDEX IF NOT EXISTS inbox_member ON notifications(member_id,"read",id DESC);
CREATE TABLE IF NOT EXISTS notification_settings (
 member_id INTEGER PRIMARY KEY REFERENCES members(id) ON DELETE CASCADE, settings TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS member_email_casefold ON members(lower(email));
CREATE TABLE IF NOT EXISTS mail_payloads (
 job_id TEXT PRIMARY KEY REFERENCES mail_jobs(id) ON DELETE CASCADE,
 ciphertext TEXT NOT NULL
);
CREATE OR REPLACE FUNCTION julianday(value TEXT) RETURNS DOUBLE PRECISION
LANGUAGE SQL STABLE AS $$ SELECT EXTRACT(EPOCH FROM value::timestamptz)::double precision / 86400.0 + 2440587.5 $$;
CREATE OR REPLACE FUNCTION instr(haystack TEXT, needle TEXT) RETURNS INTEGER
LANGUAGE SQL IMMUTABLE AS $$ SELECT strpos(haystack,needle) $$;

CREATE TABLE IF NOT EXISTS favorites (
 member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
 activity_id INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
 created TEXT NOT NULL, PRIMARY KEY(member_id,activity_id)
);
CREATE TABLE IF NOT EXISTS category_follows (
 member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
 category TEXT NOT NULL, created TEXT NOT NULL, PRIMARY KEY(member_id,category)
);
CREATE TABLE IF NOT EXISTS waitlist_entries (
 id SERIAL PRIMARY KEY, activity_id INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
 member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
 message TEXT NOT NULL DEFAULT '', created TEXT NOT NULL, updated TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'WAITING' CHECK(status IN ('WAITING','APPROVED','OFFERED','JOINED','REJECTED','CANCELLED','EXPIRED')),
 offer_expires TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS one_waitlist ON waitlist_entries(activity_id,member_id) WHERE status IN ('WAITING','APPROVED','OFFERED');
CREATE INDEX IF NOT EXISTS waitlist_activity ON waitlist_entries(activity_id,status,id);
CREATE TABLE IF NOT EXISTS attendance (
 participation_id INTEGER PRIMARY KEY REFERENCES participations(id) ON DELETE CASCADE,
 status TEXT NOT NULL CHECK(status IN ('PRESENT','ABSENT')),
 updated TEXT NOT NULL, updated_by INTEGER NOT NULL REFERENCES members(id)
);

CREATE TABLE IF NOT EXISTS activity_series (
 id SERIAL PRIMARY KEY, host_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
 title TEXT NOT NULL, interval_weeks INTEGER NOT NULL CHECK(interval_weeks IN (1,2,4)),
 count INTEGER NOT NULL CHECK(count BETWEEN 2 AND 12), created TEXT NOT NULL,
 request_key TEXT NOT NULL, fingerprint TEXT NOT NULL, UNIQUE(host_id,request_key)
);
CREATE TABLE IF NOT EXISTS series_occurrences (
 activity_id INTEGER PRIMARY KEY REFERENCES activities(id) ON DELETE CASCADE,
 series_id INTEGER NOT NULL REFERENCES activity_series(id) ON DELETE CASCADE,
 position INTEGER NOT NULL, UNIQUE(series_id,position)
);
CREATE TABLE IF NOT EXISTS checkin_tickets (
 participation_id INTEGER PRIMARY KEY REFERENCES participations(id) ON DELETE CASCADE,
 digest TEXT NOT NULL UNIQUE, created DOUBLE PRECISION NOT NULL, expires DOUBLE PRECISION NOT NULL, used_at DOUBLE PRECISION
);
