ALTER TABLE "sessions" ADD COLUMN "fixed_pairs" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "game_limit" jsonb;