-- Run after 011 and 015. Rerunning preserves the bracket and signup status.
CREATE TABLE IF NOT EXISTS valorant_team_intake (
  event_id VARCHAR(40) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci PRIMARY KEY,
  signup_open TINYINT(1) NOT NULL DEFAULT 1,
  bracket_id CHAR(24) UNIQUE,
  CONSTRAINT valorant_intake_bracket FOREIGN KEY (bracket_id) REFERENCES event_brackets(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS valorant_teams (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  bracket_id CHAR(24) NOT NULL,
  reference_code VARCHAR(22) NOT NULL UNIQUE,
  request_id CHAR(36) NOT NULL UNIQUE,
  submitter_hash CHAR(64) NOT NULL,
  payload_hash CHAR(64) NOT NULL,
  team_name VARCHAR(80) NOT NULL,
  team_key CHAR(64) NOT NULL,
  roster JSON NOT NULL,
  captain_index TINYINT UNSIGNED NOT NULL,
  captain_id VARCHAR(20) NOT NULL,
  captain_username VARCHAR(32) NOT NULL,
  logo MEDIUMBLOB,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY valorant_team_name (bracket_id, team_key),
  UNIQUE KEY valorant_team_captain (bracket_id, captain_id),
  KEY valorant_team_list (bracket_id, id),
  CONSTRAINT valorant_team_bracket FOREIGN KEY (bracket_id) REFERENCES event_brackets(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS valorant_team_players (
  bracket_id CHAR(24) NOT NULL,
  player_key CHAR(64) NOT NULL,
  PRIMARY KEY (bracket_id, player_key),
  CONSTRAINT valorant_player_bracket FOREIGN KEY (bracket_id) REFERENCES event_brackets(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT IGNORE INTO valorant_team_intake (event_id, signup_open)
VALUES ('valorant-december-2026', 1);
