CREATE TYPE "public"."swim_lake" AS ENUM('old', 'long', 'elf', 'bay');--> statement-breakpoint
CREATE TABLE "swim_assignments" (
	"passenger_id" uuid PRIMARY KEY NOT NULL,
	"arrival_date" date NOT NULL,
	"draw_position" integer,
	"swim_id" uuid,
	"updated_by" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "swims" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"lake" "swim_lake" NOT NULL,
	"name" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "swim_assignments" ADD CONSTRAINT "swim_assignments_passenger_id_passengers_id_fk" FOREIGN KEY ("passenger_id") REFERENCES "public"."passengers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "swim_assignments" ADD CONSTRAINT "swim_assignments_swim_id_swims_id_fk" FOREIGN KEY ("swim_id") REFERENCES "public"."swims"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "swim_assignments_week_idx" ON "swim_assignments" USING btree ("arrival_date");--> statement-breakpoint
CREATE UNIQUE INDEX "swim_assignments_swim_unique" ON "swim_assignments" USING btree ("arrival_date","swim_id") WHERE "swim_assignments"."swim_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "swim_assignments_position_unique" ON "swim_assignments" USING btree ("arrival_date","draw_position") WHERE "swim_assignments"."draw_position" is not null;--> statement-breakpoint
CREATE INDEX "swims_lake_idx" ON "swims" USING btree ("lake");