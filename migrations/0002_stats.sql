-- 壁纸详情页统计：下载量、收藏量
ALTER TABLE photos ADD COLUMN downloads INTEGER NOT NULL DEFAULT 0;
ALTER TABLE photos ADD COLUMN favs INTEGER NOT NULL DEFAULT 0;

-- 收藏记录（按浏览器令牌去重，取消收藏时删除）
CREATE TABLE IF NOT EXISTS favorites (
  photo_id   INTEGER NOT NULL,
  buyer      TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (photo_id, buyer)
);
CREATE INDEX IF NOT EXISTS idx_favorites_buyer ON favorites(buyer, created_at DESC);
