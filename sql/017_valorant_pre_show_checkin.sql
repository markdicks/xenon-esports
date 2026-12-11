-- Selection notifications and check-in for the December 2026 Valorant 1v1 pre-show.
CREATE TABLE IF NOT EXISTS valorant_pre_show_players (
  reference_code VARCHAR(20) NOT NULL,
  selection_revision CHAR(36) NOT NULL,
  discord_id VARCHAR(20) NULL,
  check_in_position TINYINT UNSIGNED NULL,
  checked_in_ms BIGINT UNSIGNED NULL,
  delivery_status ENUM('pending','sent','account-not-found','duplicate-account','dms-closed','retrying') NOT NULL DEFAULT 'pending',
  delivery_attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
  next_attempt_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  lease_token CHAR(36) NULL,
  leased_until TIMESTAMP NULL,
  PRIMARY KEY (reference_code, selection_revision),
  KEY pre_show_discord (discord_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
