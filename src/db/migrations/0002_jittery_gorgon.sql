CREATE TYPE "public"."corpus_suggestion_status" AS ENUM('pending', 'approved', 'rejected');--> statement-breakpoint
CREATE TYPE "public"."corpus_suggestion_type" AS ENUM('service', 'past_quote');--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "briefs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"request_id" uuid NOT NULL,
	"goal" text,
	"service_category" text,
	"deliverables" text,
	"deadline" text,
	"budget_signal" text,
	"references" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"constraints" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"confirmed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "corpus_suggestions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"type" "corpus_suggestion_type" NOT NULL,
	"payload" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"suggested_by" text NOT NULL,
	"reason" text,
	"status" "corpus_suggestion_status" DEFAULT 'pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "past_quotes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"client_id" uuid,
	"service_id" uuid,
	"scope_summary" text NOT NULL,
	"final_price" text NOT NULL,
	"timeline" text NOT NULL,
	"tags" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"embedding" vector(1536),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "propaganda_admins" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" varchar(255) NOT NULL,
	"label" varchar(255),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "propaganda_admins_user_id_unique" UNIQUE("user_id")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "quotes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"request_id" uuid NOT NULL,
	"scope" text NOT NULL,
	"timeline" text NOT NULL,
	"price" text NOT NULL,
	"assumptions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"uncertainty" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"approved_at" timestamp with time zone,
	"sent_at" timestamp with time zone,
	"client_facing_message" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "review_threads" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"request_id" uuid NOT NULL,
	"channel_id" varchar(255) NOT NULL,
	"thread_id" varchar(255) NOT NULL,
	"message_id" varchar(255) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "services" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(255) NOT NULL,
	"description" text NOT NULL,
	"typical_deliverables" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"price_signal" text,
	"timeline_signal" text,
	"active" boolean DEFAULT true NOT NULL,
	"embedding" vector(1536),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "briefs" ADD CONSTRAINT "briefs_request_id_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."requests"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "past_quotes" ADD CONSTRAINT "past_quotes_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "past_quotes" ADD CONSTRAINT "past_quotes_service_id_services_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."services"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "quotes" ADD CONSTRAINT "quotes_request_id_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."requests"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "review_threads" ADD CONSTRAINT "review_threads_request_id_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."requests"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "briefs_request_id_idx" ON "briefs" USING btree ("request_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "briefs_confirmed_at_idx" ON "briefs" USING btree ("confirmed_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "corpus_suggestions_status_idx" ON "corpus_suggestions" USING btree ("status");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "past_quotes_client_id_idx" ON "past_quotes" USING btree ("client_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "past_quotes_service_id_idx" ON "past_quotes" USING btree ("service_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "past_quotes_embedding_idx" ON "past_quotes" USING hnsw ("embedding" vector_cosine_ops);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "propaganda_admins_user_id_idx" ON "propaganda_admins" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "quotes_request_id_idx" ON "quotes" USING btree ("request_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "review_threads_thread_idx" ON "review_threads" USING btree ("channel_id","thread_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "review_threads_request_id_idx" ON "review_threads" USING btree ("request_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "services_active_idx" ON "services" USING btree ("active");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "services_embedding_idx" ON "services" USING hnsw ("embedding" vector_cosine_ops);