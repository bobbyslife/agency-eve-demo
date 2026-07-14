CREATE TABLE IF NOT EXISTS "thread_turn_locks" (
	"slack_team_id" varchar(255) NOT NULL,
	"channel_id" varchar(255) NOT NULL,
	"thread_id" varchar(255) NOT NULL,
	"locked_until" timestamp with time zone NOT NULL,
	CONSTRAINT "thread_turn_locks_pk" PRIMARY KEY("slack_team_id","channel_id","thread_id")
);
