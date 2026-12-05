-- One-off data change (2026-12-05): remove smoke-test data, add Tomás's regulars.
-- Sessions that used any Smoke* player (smoke tests + a throwaway tennis test). Games and attendance cascade.
DELETE FROM "sessions"
WHERE "id" IN (
  SELECT sp."session_id" FROM "session_players" sp
  JOIN "players" p ON p."id" = sp."player_id"
  WHERE p."name" LIKE 'Smoke%'
);--> statement-breakpoint
DELETE FROM "players" WHERE "name" LIKE 'Smoke%';--> statement-breakpoint
-- Regulars, newest first in the list order given.
INSERT INTO "players" ("name", "name_key", "last_seen_at") VALUES
  ('Tomas', 'tomas', now()),
  ('Clara', 'clara', now() - interval '1 second'),
  ('Salvatore', 'salvatore', now() - interval '2 seconds'),
  ('Silvana', 'silvana', now() - interval '3 seconds'),
  ('Shuixi', 'shuixi', now() - interval '4 seconds'),
  ('Steph', 'steph', now() - interval '5 seconds'),
  ('Ketty', 'ketty', now() - interval '6 seconds'),
  ('Daniela', 'daniela', now() - interval '7 seconds'),
  ('Tammy', 'tammy', now() - interval '8 seconds')
ON CONFLICT ("name_key") DO NOTHING;
