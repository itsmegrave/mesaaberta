CREATE TABLE "badge_rules" (
	"badge_id" text PRIMARY KEY NOT NULL,
	"rule" jsonb,
	"paused" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	CONSTRAINT "badge_rules_badge_id_format" CHECK ("badge_rules"."badge_id" ~ '^[a-z0-9]+(-[a-z0-9]+)*$')
);
--> statement-breakpoint
ALTER TABLE "badge_rules" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "user_badges" ADD COLUMN "earned_by" jsonb;--> statement-breakpoint
ALTER TABLE "badge_rules" ADD CONSTRAINT "badge_rules_updated_by_profiles_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "badge_rules_updated_by_idx" ON "badge_rules" USING btree ("updated_by");