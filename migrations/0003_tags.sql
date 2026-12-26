-- 壁纸 / 类目标签（逗号分隔，如：风景,星空,4K），用于前台搜索
ALTER TABLE photos ADD COLUMN tags TEXT NOT NULL DEFAULT '';
ALTER TABLE albums ADD COLUMN tags TEXT NOT NULL DEFAULT '';
