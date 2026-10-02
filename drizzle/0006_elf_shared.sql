ALTER TYPE "public"."booking_type" ADD VALUE 'elf' BEFORE 'elf_exclusive';--> statement-breakpoint
ALTER TYPE "public"."lake_preference" ADD VALUE 'elf' BEFORE 'elf_exclusive';--> statement-breakpoint
ALTER TABLE "prices" ADD COLUMN "elf_angler_pence" integer;