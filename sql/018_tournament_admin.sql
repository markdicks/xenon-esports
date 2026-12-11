-- Tournament permissions and vetoes stay in the website's existing database.
CREATE TABLE IF NOT EXISTS event_tournament_admin (
  bracket_id CHAR(24) PRIMARY KEY,
  settings JSON NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
