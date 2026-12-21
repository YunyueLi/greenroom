-- greenroom cloud worker — 简历只读分享（Cloudflare D1 / SQLite）
-- 建表：npx wrangler d1 execute greenroom-share --remote --file=share-schema.sql
-- 可重复执行（IF NOT EXISTS）。
--
-- ---------------------------------------------------------------------------
-- 为什么单开一个库，而不是塞进 DB
-- ---------------------------------------------------------------------------
-- · DB（greenroom-meter）是额度账本：余额和流水一条都不能丢。分享存的是几百 KB
--   一份的稿子、七天就作废、到期要成批抹掉——把一堆定期批量删除的大行放进账本
--   所在的那个文件里，等于让「清理分享」和「保住余额」共用一次误操作的后果。
-- · 单开一个库，最坏情况是链接失效——这件事本来每七天就会发生一次，代价可承受。
--   分享与额度账本的可靠性要求不同，所以它们使用两个独立的库。
-- ---------------------------------------------------------------------------

-- 一条分享 = 一份冻好的稿子 + 一个短码。
--
-- html 存的是**渲染好的整页快照**，不是主档的引用：他明天改简历，别人手里那个
-- 链接看到的还该是当时发出去的那一份。存引用就意味着投出去的东西会在背后被改。
CREATE TABLE IF NOT EXISTS gr_shares (
  -- 随机短码，不是自增。自增等于把「有多少人用过」和「别人的那一条在哪」一起写在
  -- 地址里，隔壁那个号一试就中。
  code       TEXT PRIMARY KEY,
  user_id    TEXT    NOT NULL,
  -- 能独立打开的完整 HTML 文档（含用到的那部分 CSS 与 @font-face）。
  -- 撤回和到期都会把这一列清空——稿子本身就没了，不是只加一个标记。
  html       TEXT    NOT NULL,
  -- 只读页的标题和语言。放在行上而不是从 html 里再解析一遍。
  title      TEXT,
  lang       TEXT,
  -- 这份稿子用到的字体分片 id，JSON 数组。建链接时用它确认字体都在，
  -- 免得发出去一个打开是方框的链接。
  fonts      TEXT,
  bytes      INTEGER NOT NULL DEFAULT 0,
  -- ISO 8601 UTC。过了这个点只读页回 410。
  expires_at TEXT    NOT NULL,
  created_at TEXT    NOT NULL,
  -- 「立刻失效」按下的时刻。非空即已撤回。
  revoked_at TEXT
);
-- 数一个人手上还有几条有效链接（有上限），以及将来要给他列出来。
CREATE INDEX IF NOT EXISTS shares_by_user ON gr_shares (user_id, created_at DESC);
-- 定时清理按到期时间扫。
CREATE INDEX IF NOT EXISTS shares_by_expiry ON gr_shares (expires_at);

-- Share lifecycle quotas are updated by triggers in the same transaction as the
-- row mutation. Read-then-insert checks in application code are not concurrency
-- controls; this row is the authoritative per-account counter.
CREATE TABLE IF NOT EXISTS gr_share_quota (
  user_id     TEXT PRIMARY KEY,
  live_count  INTEGER NOT NULL DEFAULT 0 CHECK (live_count >= 0),
  row_count   INTEGER NOT NULL DEFAULT 0 CHECK (row_count >= 0),
  bytes       INTEGER NOT NULL DEFAULT 0 CHECK (bytes >= 0),
  day         TEXT    NOT NULL,
  day_creates INTEGER NOT NULL DEFAULT 0 CHECK (day_creates >= 0)
);

CREATE TRIGGER IF NOT EXISTS share_quota_before_insert
BEFORE INSERT ON gr_shares
BEGIN
  INSERT OR IGNORE INTO gr_share_quota (user_id,live_count,row_count,bytes,day,day_creates)
  VALUES (NEW.user_id,0,0,0,substr(NEW.created_at,1,10),0);
  UPDATE gr_share_quota SET day=substr(NEW.created_at,1,10),day_creates=0
   WHERE user_id=NEW.user_id AND day<>substr(NEW.created_at,1,10);
  SELECT RAISE(ABORT,'share live quota')
   WHERE (SELECT live_count FROM gr_share_quota WHERE user_id=NEW.user_id) >= 20;
  SELECT RAISE(ABORT,'share row quota')
   WHERE (SELECT row_count FROM gr_share_quota WHERE user_id=NEW.user_id) >= 100;
  SELECT RAISE(ABORT,'share daily quota')
   WHERE (SELECT day_creates FROM gr_share_quota WHERE user_id=NEW.user_id) >= 50;
  SELECT RAISE(ABORT,'share byte quota')
   WHERE (SELECT bytes FROM gr_share_quota WHERE user_id=NEW.user_id) + NEW.bytes > 20000000;
END;

CREATE TRIGGER IF NOT EXISTS share_quota_after_insert
AFTER INSERT ON gr_shares
BEGIN
  UPDATE gr_share_quota
     SET live_count=live_count+1,row_count=row_count+1,bytes=bytes+NEW.bytes,day_creates=day_creates+1
   WHERE user_id=NEW.user_id;
END;

CREATE TRIGGER IF NOT EXISTS share_quota_after_empty
AFTER UPDATE OF html ON gr_shares
WHEN OLD.html<>'' AND NEW.html=''
BEGIN
  UPDATE gr_share_quota
     SET live_count=MAX(0,live_count-1),bytes=MAX(0,bytes-OLD.bytes)
   WHERE user_id=OLD.user_id;
  DELETE FROM gr_share_font_ref WHERE code=OLD.code;
END;

CREATE TRIGGER IF NOT EXISTS share_quota_after_delete
AFTER DELETE ON gr_shares
BEGIN
  UPDATE gr_share_quota
     SET live_count=MAX(0,live_count-CASE WHEN OLD.html<>'' THEN 1 ELSE 0 END),
         row_count=MAX(0,row_count-1),
         bytes=MAX(0,bytes-CASE WHEN OLD.html<>'' THEN OLD.bytes ELSE 0 END)
   WHERE user_id=OLD.user_id;
  DELETE FROM gr_share_font_ref WHERE code=OLD.code;
END;

-- 字体分片，按内容寻址，全站共用。
--
-- 思源宋体被切成 101 片，一份中文简历真正用到十几片。存在分享行里的话，同一片会
-- 随每条分享存一遍；按内容哈希存在这里，一片只存一次，地址（/s/f/<id>.woff2）
-- 只跟字节有关，所以老链接永远指着它当时那几片，不会因为站点发版而变。
--
-- 不随分享到期删除：它们是公开字体的字节，不含任何个人信息，而且下一条分享大概
-- 还要用同样那几片。
CREATE TABLE IF NOT EXISTS gr_share_fonts (
  -- sha-256 前 24 位十六进制。服务端自己算，不认客户端报上来的那个（见 index.js
  -- 里 handleShareFonts 的注释）。
  id         TEXT PRIMARY KEY,
  -- base64 的 woff2 字节。存 base64 而不是 BLOB：D1 各版本回读 BLOB 的形状不统一
  -- （有时 ArrayBuffer、有时数字数组），而这一列每次请求都要读，不值得赌。
  b64        TEXT    NOT NULL,
  size       INTEGER NOT NULL,
  created_at TEXT    NOT NULL
);

-- A global content-addressed font still has accountable owners. Each account can
-- stage at most 160 objects / 16 MB; references bind staged objects to live shares.
CREATE TABLE IF NOT EXISTS gr_share_font_owner (
  user_id    TEXT NOT NULL,
  id         TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_used  TEXT NOT NULL,
  PRIMARY KEY (user_id,id)
);
CREATE INDEX IF NOT EXISTS font_owner_by_age ON gr_share_font_owner (last_used);

CREATE TRIGGER IF NOT EXISTS font_owner_quota_before_insert
BEFORE INSERT ON gr_share_font_owner
WHEN NOT EXISTS (SELECT 1 FROM gr_share_font_owner WHERE user_id=NEW.user_id AND id=NEW.id)
BEGIN
  SELECT RAISE(ABORT,'font object quota')
   WHERE (SELECT COUNT(*) FROM gr_share_font_owner WHERE user_id=NEW.user_id) >= 160;
  SELECT RAISE(ABORT,'font byte quota')
   WHERE COALESCE((SELECT SUM(f.size) FROM gr_share_font_owner o
                    JOIN gr_share_fonts f ON f.id=o.id WHERE o.user_id=NEW.user_id),0)
         + COALESCE((SELECT size FROM gr_share_fonts WHERE id=NEW.id),0) > 16000000;
END;

CREATE TABLE IF NOT EXISTS gr_share_font_ref (
  code       TEXT NOT NULL,
  font_id    TEXT NOT NULL,
  user_id    TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (code,font_id)
);
CREATE INDEX IF NOT EXISTS font_ref_by_font ON gr_share_font_ref (font_id);
