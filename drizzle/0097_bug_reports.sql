ALTER TYPE "public"."report_target" ADD VALUE 'bug';--> statement-breakpoint
ALTER TABLE "reports" ADD COLUMN "bug_context" jsonb;