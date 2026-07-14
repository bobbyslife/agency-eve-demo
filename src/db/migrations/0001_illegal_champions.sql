CREATE TYPE "public"."research_confidence" AS ENUM('high', 'medium', 'low');--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "client_memory" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"client_id" uuid NOT NULL,
	"content" text NOT NULL,
	"source" text NOT NULL,
	"source_url" text,
	"embedding" vector(1536),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "research_notes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"request_id" uuid NOT NULL,
	"topic" text NOT NULL,
	"finding" text NOT NULL,
	"url" text,
	"confidence" "research_confidence" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "requests" ADD COLUMN "context" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "client_memory" ADD CONSTRAINT "client_memory_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "research_notes" ADD CONSTRAINT "research_notes_request_id_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."requests"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "client_memory_client_id_idx" ON "client_memory" USING btree ("client_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "client_memory_embedding_idx" ON "client_memory" USING hnsw ("embedding" vector_cosine_ops);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "research_notes_request_id_idx" ON "research_notes" USING btree ("request_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "research_notes_topic_idx" ON "research_notes" USING btree ("topic");