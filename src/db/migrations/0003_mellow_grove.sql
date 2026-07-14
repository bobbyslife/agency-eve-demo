ALTER TABLE "clients" ADD COLUMN "onboarding_completed" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "clients_onboarding_completed_idx" ON "clients" USING btree ("onboarding_completed");