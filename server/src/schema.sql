-- Nexora veritabanı şeması
-- Sunucu mesaj içeriğini asla görmez: envelopes.body yalnızca Signal Protocol şifreli metnidir,
-- media.data yalnızca istemcide AES-256-GCM ile şifrelenmiş blobdur.

CREATE TABLE IF NOT EXISTS schema_version (version INT PRIMARY KEY);

CREATE TABLE IF NOT EXISTS users (
  id              UUID PRIMARY KEY,
  username        TEXT NOT NULL UNIQUE,              -- küçük harfe normalize edilmiş
  display_name    TEXT NOT NULL,
  about           TEXT NOT NULL DEFAULT '',
  avatar          BYTEA,
  avatar_type     TEXT,
  password_hash   TEXT NOT NULL,                     -- Argon2id
  totp_secret     TEXT,
  totp_enabled    BOOLEAN NOT NULL DEFAULT FALSE,
  identity_key    TEXT NOT NULL,                     -- hesap kimlik ANAHTARININ AÇIK kısmı (base64)
  identity_epoch  INT NOT NULL DEFAULT 1,            -- kimlik sıfırlandığında artar
  last_seen_visibility TEXT NOT NULL DEFAULT 'everyone' CHECK (last_seen_visibility IN ('everyone','nobody')),
  failed_logins   INT NOT NULL DEFAULT 0,
  locked_until    TIMESTAMPTZ,
  last_seen       TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS devices (
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_id       INT NOT NULL,
  name            TEXT NOT NULL,
  registration_id INT NOT NULL,
  signed_prekey_id  INT NOT NULL,
  signed_prekey     TEXT NOT NULL,
  signed_prekey_sig TEXT NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_active     TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, device_id)
);

CREATE TABLE IF NOT EXISTS prekeys (
  user_id   UUID NOT NULL,
  device_id INT NOT NULL,
  key_id    INT NOT NULL,
  pub       TEXT NOT NULL,
  PRIMARY KEY (user_id, device_id, key_id),
  FOREIGN KEY (user_id, device_id) REFERENCES devices(user_id, device_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash  TEXT PRIMARY KEY,                      -- SHA-256(token); token yalnızca çerezde
  user_id     UUID NOT NULL,
  device_id   INT NOT NULL,
  csrf_token  TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at  TIMESTAMPTZ NOT NULL,
  FOREIGN KEY (user_id, device_id) REFERENCES devices(user_id, device_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);

-- Kimliği doğrulanmış ama henüz cihaz oluşturmamış giriş adımı (2FA / kimlik seçimi)
CREATE TABLE IF NOT EXISTS pending_logins (
  token_hash  TEXT PRIMARY KEY,
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  totp_ok     BOOLEAN NOT NULL DEFAULT FALSE,
  expires_at  TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS envelopes (
  id            BIGSERIAL PRIMARY KEY,
  recipient_id  UUID NOT NULL,
  recipient_dev INT NOT NULL,
  sender_id     UUID NOT NULL,
  sender_dev    INT NOT NULL,
  type          SMALLINT NOT NULL,                   -- 1 = whisper, 3 = prekey whisper
  body          TEXT NOT NULL,                       -- şifreli metin (base64)
  server_ts     TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (recipient_id, recipient_dev) REFERENCES devices(user_id, device_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS envelopes_rcpt ON envelopes(recipient_id, recipient_dev, id);

CREATE TABLE IF NOT EXISTS media (
  id          UUID PRIMARY KEY,
  owner_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  size        INT NOT NULL,
  data        BYTEA NOT NULL,                        -- AES-256-GCM şifreli blob
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at  TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS blocks (
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id  UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, blocked_id)
);

CREATE TABLE IF NOT EXISTS reports (
  id          BIGSERIAL PRIMARY KEY,
  reporter_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reported_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason      TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Cihaz eşleştirme: yeni cihaz geçici X25519 anahtarı üretir, birincil cihaz
-- kimlik anahtarını bu anahtara ECDH + AES-GCM ile şifreleyip buraya bırakır.
CREATE TABLE IF NOT EXISTS provisioning (
  id          TEXT PRIMARY KEY,
  ciphertext  TEXT,
  expires_at  TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS link_codes (
  code_hash   TEXT PRIMARY KEY,
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  identity_epoch INT NOT NULL,
  expires_at  TIMESTAMPTZ NOT NULL
);
