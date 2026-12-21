PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS auth_attempt (
  user_id TEXT PRIMARY KEY,
  minute INTEGER NOT NULL,
  attempts INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS workspace_record (
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('profile','job','doc:chat','doc:tailor','doc:search')),
  key TEXT NOT NULL,
  revision TEXT NOT NULL,
  hash TEXT NOT NULL,
  updated_at TEXT,
  size_bytes INTEGER NOT NULL,
  PRIMARY KEY (user_id, kind, key),
  CHECK (kind != 'profile' OR key = '')
);
CREATE TABLE IF NOT EXISTS workspace_chunk (
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  key TEXT NOT NULL,
  part INTEGER NOT NULL,
  -- D1 serializes BLOBs as number arrays. Base64 text uses less Worker heap
  -- when reading a large document, while each stored row stays below 2 MB.
  body TEXT NOT NULL,
  PRIMARY KEY (user_id, kind, key, part),
  FOREIGN KEY (user_id, kind, key) REFERENCES workspace_record(user_id, kind, key) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS "user" ("id" text not null primary key, "name" text not null, "email" text not null unique, "emailVerified" integer not null, "image" text, "createdAt" date not null, "updatedAt" date not null, "twoFactorEnabled" integer not null, "disabled" integer not null);

CREATE TABLE IF NOT EXISTS "session" ("id" text not null primary key, "expiresAt" date not null, "token" text not null unique, "createdAt" date not null, "updatedAt" date not null, "ipAddress" text, "userAgent" text, "userId" text not null references "user" ("id") on delete cascade, "mfaVerified" integer not null);

CREATE TABLE IF NOT EXISTS "account" ("id" text not null primary key, "accountId" text not null, "providerId" text not null, "userId" text not null references "user" ("id") on delete cascade, "accessToken" text, "refreshToken" text, "idToken" text, "accessTokenExpiresAt" date, "refreshTokenExpiresAt" date, "scope" text, "password" text, "createdAt" date not null, "updatedAt" date not null);

CREATE TABLE IF NOT EXISTS "verification" ("id" text not null primary key, "identifier" text not null, "value" text not null, "expiresAt" date not null, "createdAt" date not null, "updatedAt" date not null);

CREATE TABLE IF NOT EXISTS "twoFactor" ("id" text not null primary key, "secret" text not null, "backupCodes" text not null, "userId" text not null references "user" ("id") on delete cascade, "verified" integer, "failedVerificationCount" integer, "lockedUntil" date);

CREATE INDEX IF NOT EXISTS "session_userId_idx" on "session" ("userId");

CREATE INDEX IF NOT EXISTS "account_userId_idx" on "account" ("userId");

CREATE INDEX IF NOT EXISTS "verification_identifier_idx" on "verification" ("identifier");

CREATE INDEX IF NOT EXISTS "twoFactor_secret_idx" on "twoFactor" ("secret");

CREATE INDEX IF NOT EXISTS "twoFactor_userId_idx" on "twoFactor" ("userId");

CREATE UNIQUE INDEX IF NOT EXISTS account_provider_identity_unique ON account(providerId, accountId);
CREATE UNIQUE INDEX IF NOT EXISTS two_factor_owner_unique ON twoFactor(userId);
