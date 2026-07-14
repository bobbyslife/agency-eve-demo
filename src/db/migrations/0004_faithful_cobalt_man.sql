CREATE TABLE IF NOT EXISTS "slack_installations" (
	"team_id" varchar(255) PRIMARY KEY NOT NULL,
	"bot_token" text NOT NULL,
	"bot_user_id" varchar(255) NOT NULL,
	"scopes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"installed_at" timestamp with time zone DEFAULT now() NOT NULL
);
