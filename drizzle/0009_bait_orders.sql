CREATE TABLE "bait_orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"woo_order_id" integer NOT NULL,
	"woo_number" text,
	"status" text NOT NULL,
	"ordered_at" timestamp with time zone,
	"customer_name" text,
	"email" text,
	"phone" text,
	"total_pence" integer DEFAULT 0 NOT NULL,
	"currency" text,
	"items" jsonb NOT NULL,
	"reference_given" text,
	"customer_note" text,
	"booking_id" uuid,
	"matched_by" text,
	"prepared_at" timestamp with time zone,
	"prepared_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "bait_orders" ADD CONSTRAINT "bait_orders_booking_id_bookings_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."bookings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "bait_orders_woo_unique" ON "bait_orders" USING btree ("woo_order_id");--> statement-breakpoint
CREATE INDEX "bait_orders_booking_idx" ON "bait_orders" USING btree ("booking_id");