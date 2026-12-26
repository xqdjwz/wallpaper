-- 星河壁纸 / 站点设置
CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- 管理员
CREATE TABLE IF NOT EXISTS admins (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  username   TEXT NOT NULL UNIQUE,
  pass_hash  TEXT NOT NULL,
  salt       TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

-- 壁纸类目：手机壁纸（mobile，竖屏）/ 电脑壁纸（desktop，横屏）
CREATE TABLE IF NOT EXISTS albums (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  slug           TEXT NOT NULL UNIQUE,
  title          TEXT NOT NULL,
  description    TEXT NOT NULL DEFAULT '',
  cover_photo_id INTEGER,
  kind           TEXT NOT NULL DEFAULT 'image',  -- image | video | mixed
  category       TEXT NOT NULL DEFAULT 'mobile', -- mobile 手机壁纸 | desktop 电脑壁纸
  price          INTEGER NOT NULL DEFAULT 0,      -- 单位：分，0 = 免费
  views          INTEGER NOT NULL DEFAULT 0,
  sort           INTEGER NOT NULL DEFAULT 0,
  visible        INTEGER NOT NULL DEFAULT 1,
  created_at     INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_albums_sort ON albums(sort, id);
CREATE INDEX IF NOT EXISTS idx_albums_category ON albums(category, visible);

-- 壁纸（沿用 photos 表）
CREATE TABLE IF NOT EXISTS photos (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  album_id    INTEGER NOT NULL,
  hash        TEXT,                               -- 原图 sha256，用于去重
  sig         TEXT NOT NULL DEFAULT '',           -- 视觉指纹（16x16 灰度平均值哈希）
  w           INTEGER NOT NULL DEFAULT 0,
  h           INTEGER NOT NULL DEFAULT 0,
  size        INTEGER NOT NULL DEFAULT 0,
  orig_key    TEXT,                               -- R2 原图 key
  disp_key    TEXT,                               -- R2 展示图 key（压缩 / 水印后）
  poster_key  TEXT NOT NULL DEFAULT '',           -- 视频封面帧
  mime        TEXT NOT NULL DEFAULT 'image/jpeg',
  title       TEXT NOT NULL DEFAULT '',           -- 自定义名称
  media       TEXT NOT NULL DEFAULT 'image',      -- image | video
  duration    INTEGER NOT NULL DEFAULT 0,         -- 视频时长（秒）
  orientation TEXT NOT NULL DEFAULT '',           -- mobile 竖屏手机壁纸 | desktop 横屏电脑壁纸
  source      TEXT NOT NULL DEFAULT 'upload',     -- upload | link | telegram | scrape
  ext_url     TEXT,                               -- 外链地址
  tg_chat     TEXT,
  tg_msg      INTEGER,
  tg_file     TEXT,
  views       INTEGER NOT NULL DEFAULT 0,
  sort        INTEGER NOT NULL DEFAULT 0,
  seq         INTEGER NOT NULL DEFAULT 0,         -- 类目内编号：01、02、03…
  visible     INTEGER NOT NULL DEFAULT 1,
  created_at  INTEGER NOT NULL,
  FOREIGN KEY (album_id) REFERENCES albums(id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_photos_hash ON photos(hash) WHERE hash IS NOT NULL AND hash <> '';
CREATE INDEX IF NOT EXISTS idx_photos_album ON photos(album_id, sort, id);
CREATE INDEX IF NOT EXISTS idx_photos_media ON photos(album_id, media);
CREATE INDEX IF NOT EXISTS idx_photos_seq ON photos(album_id, seq);
CREATE INDEX IF NOT EXISTS idx_photos_tg ON photos(tg_msg);

-- 订单
CREATE TABLE IF NOT EXISTS orders (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  out_trade_no TEXT NOT NULL UNIQUE,
  album_id     INTEGER,
  channel      TEXT NOT NULL,                 -- alipay | epay | hashpay
  subject      TEXT NOT NULL DEFAULT '',
  amount       INTEGER NOT NULL,              -- 单位：分
  currency     TEXT NOT NULL DEFAULT 'CNY',
  status       TEXT NOT NULL DEFAULT 'pending', -- pending | paid | closed | failed
  buyer        TEXT,                          -- 浏览器解锁令牌
  txn_id       TEXT,
  raw          TEXT,
  ip           TEXT NOT NULL DEFAULT '',
  created_at   INTEGER NOT NULL,
  paid_at      INTEGER
);
CREATE INDEX IF NOT EXISTS idx_orders_created ON orders(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_buyer ON orders(buyer, album_id);

-- 每日浏览量（后台统计用）
CREATE TABLE IF NOT EXISTS views_daily (
  day      TEXT NOT NULL,
  album_id INTEGER NOT NULL,
  count    INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, album_id)
);

-- 收藏记录（按浏览器令牌去重，取消收藏时删除）
CREATE TABLE IF NOT EXISTS favorites (
  photo_id   INTEGER NOT NULL,
  buyer      TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (photo_id, buyer)
);
CREATE INDEX IF NOT EXISTS idx_favorites_buyer ON favorites(buyer, created_at DESC);
