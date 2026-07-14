CREATE TYPE "public"."request_status" AS ENUM('Mentioned', 'Researching', 'Clarifying', 'BriefConfirmed', 'DraftingQuote', 'InternalReview', 'NeedsClientInfo', 'ApprovedNextStep', 'SentToClient', 'Closed');--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "client_workspaces" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"client_id" uuid NOT NULL,
	"slack_workspace_id" varchar(255) NOT NULL,
	"slack_team_name" varchar(255),
	"invited_channels" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "client_workspaces_slack_workspace_id_unique" UNIQUE("slack_workspace_id")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "clients" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(255) NOT NULL,
	"domain" varchar(255),
	"verified" boolean DEFAULT false NOT NULL,
	"needs_verification" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "request_activity" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"request_id" uuid,
	"actor" text NOT NULL,
	"action" text NOT NULL,
	"target_type" text NOT NULL,
	"target_id" text NOT NULL,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"channel_id" varchar(255) NOT NULL,
	"thread_id" varchar(255) NOT NULL,
	"status" "request_status" DEFAULT 'Mentioned' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "client_workspaces" ADD CONSTRAINT "client_workspaces_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "request_activity" ADD CONSTRAINT "request_activity_request_id_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."requests"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "requests" ADD CONSTRAINT "requests_workspace_id_client_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."client_workspaces"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "client_workspaces_client_id_idx" ON "client_workspaces" USING btree ("client_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "request_activity_request_id_idx" ON "request_activity" USING btree ("request_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "request_activity_target_idx" ON "request_activity" USING btree ("target_type","target_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "requests_thread_idx" ON "requests" USING btree ("workspace_id","channel_id","thread_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "requests_status_idx" ON "requests" USING btree ("status");