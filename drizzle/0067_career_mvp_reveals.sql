CREATE TABLE IF NOT EXISTS career_mvp_reveals (
  season_number INTEGER PRIMARY KEY,
  revealed_from_place INTEGER NOT NULL DEFAULT 4 CHECK (revealed_from_place BETWEEN 1 AND 4)
);
