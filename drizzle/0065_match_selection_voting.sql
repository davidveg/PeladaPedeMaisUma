ALTER TABLE career_configuration ADD COLUMN voting_mode TEXT NOT NULL DEFAULT 'CLASSIC';
ALTER TABLE career_configuration ADD COLUMN match_selection_bonus REAL NOT NULL DEFAULT 0.1;

CREATE TABLE IF NOT EXISTS career_selection_votes (
  id TEXT PRIMARY KEY,
  career_match_id TEXT NOT NULL,
  voter_player_id TEXT NOT NULL,
  voter_account_type TEXT NOT NULL,
  voter_account_id TEXT NOT NULL,
  selection_picks TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE(career_match_id, voter_player_id),
  UNIQUE(career_match_id, voter_account_type, voter_account_id)
);

CREATE INDEX IF NOT EXISTS career_selection_votes_player_idx ON career_selection_votes(voter_player_id);

CREATE VIEW IF NOT EXISTS career_ballots AS
SELECT id, career_match_id, voter_player_id, voter_account_type, voter_account_id,
       motm_third_id, motm_second_id, motm_first_id, dotm_third_id, dotm_second_id, dotm_first_id,
       partner_id, fair_play_id, defense_id, NULL AS selection_picks, created_at
FROM career_votes
UNION ALL
SELECT id, career_match_id, voter_player_id, voter_account_type, voter_account_id,
       NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, selection_picks, created_at
FROM career_selection_votes;
