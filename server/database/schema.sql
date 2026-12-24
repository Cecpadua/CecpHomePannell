CREATE TABLE IF NOT EXISTS "lightgroup" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "name" TEXT
);

-- 创建 lights 表
CREATE TABLE IF NOT EXISTS "lights" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "name" TEXT,
  "ip" TEXT,
  "channel" INTEGER,
  "cmdOn" TEXT,
  "cmdOff" TEXT,
  "lightgroup_id" INTEGER,
  FOREIGN KEY ("lightgroup_id") REFERENCES "lightgroup" ("id") ON DELETE CASCADE
);

-- 创建 cameras 表
CREATE TABLE IF NOT EXISTS "cameras" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "name" TEXT,
  "ip" TEXT,
  "cmdUp" TEXT,
  "cmdDown" TEXT,
  "cmdStop" TEXT
);

-- 创建 stairs 表
CREATE TABLE IF NOT EXISTS "stairs" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "name" TEXT,
  "ip" TEXT,
  "cmdUp" TEXT,
  "cmdDown" TEXT,
  "cmdStop" TEXT
);

CREATE TABLE IF NOT EXISTS scenes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  lights TEXT NOT NULL
);
