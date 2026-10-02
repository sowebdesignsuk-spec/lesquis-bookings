ALTER TYPE "public"."enquiry_source" ADD VALUE 'returning';--> statement-breakpoint
CREATE TABLE "rebook_offers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"booking_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"arrival_date" date NOT NULL,
	"enquiry_id" uuid,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "enquiries" ADD COLUMN "rebook_of_booking_id" uuid;--> statement-breakpoint
ALTER TABLE "rebook_offers" ADD CONSTRAINT "rebook_offers_booking_id_bookings_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."bookings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rebook_offers" ADD CONSTRAINT "rebook_offers_enquiry_id_enquiries_id_fk" FOREIGN KEY ("enquiry_id") REFERENCES "public"."enquiries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "rebook_offers_token_unique" ON "rebook_offers" USING btree ("token_hash");--> statement-breakpoint
CREATE UNIQUE INDEX "rebook_offers_booking_unique" ON "rebook_offers" USING btree ("booking_id");