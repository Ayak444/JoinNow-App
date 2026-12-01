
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
LANGUAGE SQL STABLE AS $$ SELECT EXTRACT(EPOCH FROM NULLIF(value,'')::timestamptz)::double precision / 86400.0 + 2440587.5 $$;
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

CREATE TABLE IF NOT EXISTS activity_composition (
 member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
 entry_key TEXT NOT NULL,
 payload TEXT NOT NULL,
 updated TEXT NOT NULL,
 PRIMARY KEY(member_id, entry_key)
);
ALTER TABLE activities ADD COLUMN IF NOT EXISTS approval_required INTEGER NOT NULL DEFAULT 1 CHECK(approval_required IN (0,1));
ALTER TABLE activities ADD COLUMN IF NOT EXISTS fee_per_person INTEGER CHECK(fee_per_person BETWEEN 0 AND 1000000);
ALTER TABLE activities ADD COLUMN IF NOT EXISTS beginner_friendly INTEGER NOT NULL DEFAULT 0 CHECK(beginner_friendly IN (0,1));
ALTER TABLE activities ADD COLUMN IF NOT EXISTS equipment TEXT NOT NULL DEFAULT '';
ALTER TABLE activities ADD COLUMN IF NOT EXISTS fee_details TEXT NOT NULL DEFAULT '';
ALTER TABLE activities ADD COLUMN IF NOT EXISTS offer_minutes INTEGER NOT NULL DEFAULT 1440 CHECK(offer_minutes BETWEEN 15 AND 1440);
ALTER TABLE activities ADD COLUMN IF NOT EXISTS cancelled_at TEXT;
ALTER TABLE activities ADD COLUMN IF NOT EXISTS created_at TEXT;
ALTER TABLE activities ADD COLUMN IF NOT EXISTS cancellation_reason TEXT;
CREATE INDEX IF NOT EXISTS activities_host_recent ON activities(host_id, id DESC);

CREATE TABLE IF NOT EXISTS activity_creation_requests (
 member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
 request_id TEXT NOT NULL,
 fingerprint TEXT NOT NULL,
 activity_id INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
 PRIMARY KEY(member_id, request_id)
);

ALTER TABLE members ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'USER' CHECK(role IN ('USER','MODERATOR','ADMIN'));
ALTER TABLE attendance ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'MANUAL' CHECK(source IN ('MANUAL','QR'));

CREATE TABLE IF NOT EXISTS moderation_cases (
 id SERIAL PRIMARY KEY,
 reporter_id INTEGER NOT NULL REFERENCES members(id),
 subject_id INTEGER NOT NULL REFERENCES members(id),
 activity_id INTEGER NOT NULL REFERENCES activities(id),
 kind TEXT NOT NULL,
 description TEXT NOT NULL,
 evidence TEXT NOT NULL DEFAULT '',
 state TEXT NOT NULL DEFAULT 'OPEN' CHECK(state IN ('OPEN','DISMISSED','ACTIONED','APPEAL_PENDING','UPHELD','REVOKED')),
 created TEXT NOT NULL,
 level INTEGER CHECK(level BETWEEN 0 AND 5),
 restriction_until TEXT,
 decision_reason TEXT,
 verified_evidence TEXT,
 reviewer_id INTEGER REFERENCES members(id),
 reviewed_at TEXT,
 appeal_note TEXT,
 appeal_result TEXT,
 CHECK(reporter_id <> subject_id)
);
CREATE INDEX IF NOT EXISTS moderation_reporter ON moderation_cases(reporter_id,created);
CREATE INDEX IF NOT EXISTS moderation_subject ON moderation_cases(subject_id,state,level,restriction_until);
CREATE TABLE IF NOT EXISTS moderation_audit (
 id SERIAL PRIMARY KEY,
 actor_id INTEGER REFERENCES members(id),
 case_id INTEGER REFERENCES moderation_cases(id),
 action TEXT NOT NULL,
 created TEXT NOT NULL,
 details TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS moderation_policy (
 id INTEGER PRIMARY KEY CHECK(id=1),
 payload TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS participation_confirmations (
 participation_id INTEGER PRIMARY KEY REFERENCES participations(id) ON DELETE CASCADE,
 confirmed_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS activity_messages (
 id SERIAL PRIMARY KEY,
 activity_id INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
 member_id INTEGER NOT NULL REFERENCES members(id),
 kind TEXT NOT NULL CHECK(kind IN ('chat','announcement')),
 body TEXT NOT NULL,
 created TEXT NOT NULL,
 request_id TEXT NOT NULL,
 pinned INTEGER NOT NULL DEFAULT 0 CHECK(pinned IN (0,1)),
 UNIQUE(activity_id,member_id,request_id)
);
CREATE INDEX IF NOT EXISTS activity_messages_history ON activity_messages(activity_id,id);
ALTER TABLE activity_messages ADD COLUMN IF NOT EXISTS arrival_status TEXT CHECK(arrival_status IN ('ON_WAY','LATE','NEED_DIRECTIONS'));
CREATE INDEX IF NOT EXISTS activity_messages_arrivals ON activity_messages(activity_id,member_id,id) WHERE arrival_status IS NOT NULL;
CREATE INDEX IF NOT EXISTS activity_messages_sender ON activity_messages(member_id,created);
CREATE UNIQUE INDEX IF NOT EXISTS activity_messages_one_pin ON activity_messages(activity_id) WHERE pinned=1;

CREATE TABLE IF NOT EXISTS activity_chat_state (
 activity_id INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
 member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
 last_read_id INTEGER NOT NULL DEFAULT 0 CHECK(last_read_id>=0),
 announcements_only INTEGER NOT NULL DEFAULT 0 CHECK(announcements_only IN (0,1)),
 PRIMARY KEY(activity_id,member_id)
);

ALTER TABLE activities ADD COLUMN IF NOT EXISTS rescheduled_at TEXT;
ALTER TABLE activities ADD COLUMN IF NOT EXISTS cancel_notice_minutes INTEGER NOT NULL DEFAULT 0 CHECK(cancel_notice_minutes BETWEEN 0 AND 10080);
ALTER TABLE participations ADD COLUMN IF NOT EXISTS exited_at TEXT;
ALTER TABLE participations ADD COLUMN IF NOT EXISTS exit_timing TEXT CHECK(exit_timing IN ('EARLY','LATE'));

CREATE TABLE IF NOT EXISTS poll_options (
 activity_id INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
 start TEXT NOT NULL, finish TEXT NOT NULL CHECK(finish>start), PRIMARY KEY(activity_id,start)
);
CREATE TABLE IF NOT EXISTS poll_votes (
 activity_id INTEGER NOT NULL, start TEXT NOT NULL,
 member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
 answer TEXT NOT NULL CHECK(answer IN ('yes','maybe','no')),
 PRIMARY KEY(activity_id,start,member_id),
 FOREIGN KEY(activity_id,start) REFERENCES poll_options(activity_id,start) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS member_blocks (
 owner_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
 target_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
 PRIMARY KEY(owner_id,target_id), CHECK(owner_id<>target_id)
);
CREATE INDEX IF NOT EXISTS blocked_target ON member_blocks(target_id,owner_id);
CREATE TABLE IF NOT EXISTS event_feedback (
 activity_id INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
 member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
 experience TEXT NOT NULL CHECK(experience IN ('good','mixed','poor')),
 held TEXT NOT NULL CHECK(held IN ('yes','no','unsure')),
 note TEXT NOT NULL, created TEXT NOT NULL, PRIMARY KEY(activity_id,member_id)
);
CREATE TABLE IF NOT EXISTS activity_covers (
 activity_id INTEGER PRIMARY KEY REFERENCES activities(id) ON DELETE CASCADE,
 content TEXT NOT NULL, updated TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS case_attachments (
 case_id INTEGER PRIMARY KEY REFERENCES moderation_cases(id) ON DELETE CASCADE,
 content TEXT NOT NULL, expires TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS case_attachment_expiry ON case_attachments(expires);

CREATE TABLE IF NOT EXISTS image_upload_budget (member_id INTEGER PRIMARY KEY REFERENCES members(id) ON DELETE CASCADE, day TEXT NOT NULL, uses INTEGER NOT NULL);

CREATE INDEX IF NOT EXISTS activities_category_time ON activities(category,(CASE WHEN start='' THEN 1 ELSE 0 END),start,id);

CREATE TABLE IF NOT EXISTS product_metrics_preferences (
 member_id INTEGER PRIMARY KEY REFERENCES members(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS product_metrics_budget (
 member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
 day TEXT NOT NULL, uses INTEGER NOT NULL CHECK(uses BETWEEN 1 AND 80),
 PRIMARY KEY(member_id,day)
);
CREATE TABLE IF NOT EXISTS product_metrics_daily (
 day TEXT NOT NULL, event TEXT NOT NULL, total INTEGER NOT NULL CHECK(total>0), PRIMARY KEY(day,event)
);
