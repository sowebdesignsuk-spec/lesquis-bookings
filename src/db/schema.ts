/**
 * Database schema (Neon Postgres via Drizzle ORM).
 * Money is stored as integer pence. Calendar dates (arrival Saturdays) are `date`;
 * moments in time are `timestamptz`.
 */
import { sql } from "drizzle-orm";
import {
  boolean,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const id = () => uuid("id").primaryKey().defaultRandom();
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () =>
  timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

/* ---------- Enums ---------- */

export const packageType = pgEnum("package_type", ["full_package", "self_drive"]);
export const bookingType = pgEnum("booking_type", ["draw", "bay", "elf", "elf_exclusive", "bay_exclusive"]);
export const lakePreference = pgEnum("lake_preference", [
  "draw",
  "bay",
  "elf",
  "elf_exclusive",
  "bay_exclusive",
  "no_preference",
]);
export const bookingStatus = pgEnum("booking_status", [
  "provisional",
  "confirmed",
  "paid_in_full",
  "completed",
  "cancelled",
  "expired",
]);
export const enquiryStatus = pgEnum("enquiry_status", [
  "new",
  "contacted",
  "waiting_for_customer",
  "waitlist",
  "converted",
  "closed",
]);
export const enquirySource = pgEnum("enquiry_source", ["website", "phone", "email", "staff", "returning"]);
export const passengerRole = pgEnum("passenger_role", ["angler", "non_angler"]);
export const userRole = pgEnum("user_role", ["admin", "staff", "bailiff", "customer"]);
export const paymentKind = pgEnum("payment_kind", ["deposit", "balance", "adjustment", "refund"]);
export const paymentMethod = pgEnum("payment_method", ["stripe", "bank_transfer", "cash", "other"]);
export const paymentStatus = pgEnum("payment_status", ["requested", "succeeded", "failed", "expired", "refunded"]);

/* ---------- People & access ---------- */

export const users = pgTable(
  "users",
  {
    id: id(),
    email: text("email").notNull(),
    name: text("name"),
    role: userRole("role").notNull(),
    active: boolean("active").notNull().default(true),
    lastSignInAt: timestamp("last_sign_in_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("users_email_unique").on(sql`lower(${t.email})`)],
);

export const sessions = pgTable("sessions", {
  id: text("id").primaryKey(), // hashed session token
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: createdAt(),
});

export const linkPurpose = pgEnum("link_purpose", ["staff", "customer"]);

export const magicLinks = pgTable("magic_links", {
  tokenHash: text("token_hash").primaryKey(),
  email: text("email").notNull(),
  purpose: linkPurpose("purpose").notNull().default("staff"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
  createdAt: createdAt(),
});

export const customers = pgTable(
  "customers",
  {
    id: id(),
    firstName: text("first_name").notNull(),
    lastName: text("last_name").notNull(),
    email: text("email").notNull(),
    phone: text("phone"),
    notes: text("notes"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("customers_email_unique").on(sql`lower(${t.email})`)],
);

/* ---------- Seasons, weeks, capacity & prices ---------- */

export const seasons = pgTable("seasons", {
  year: integer("year").primaryKey(),
  firstSaturday: date("first_saturday").notNull(),
  lastSaturday: date("last_saturday").notNull(),
  // Capacity values (see src/lib/capacity/engine.ts) — editable per season.
  drawPool: integer("draw_pool").notNull().default(18),
  oldLongSwims: integer("old_long_swims").notNull().default(13),
  elfSwims: integer("elf_swims").notNull().default(5),
  elfExclusiveMin: integer("elf_exclusive_min").notNull().default(1),
  bay: integer("bay").notNull().default(6),
  bayExclusiveMin: integer("bay_exclusive_min").notNull().default(6),
  bayExclusiveMax: integer("bay_exclusive_max").notNull().default(6),
  depositPerAnglerPence: integer("deposit_per_angler_pence").notNull().default(25_000),
  depositPerNonAnglerPence: integer("deposit_per_non_angler_pence").notNull().default(0),
  balanceWeeksBefore: integer("balance_weeks_before").notNull().default(8),
  holdHours: integer("hold_hours").notNull().default(48),
  publicBookingOpen: boolean("public_booking_open").notNull().default(false),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** One row per arrival Saturday. Booking writes lock this row to prevent overbooking. */
export const tripWeeks = pgTable(
  "trip_weeks",
  {
    arrivalDate: date("arrival_date").primaryKey(),
    seasonYear: integer("season_year")
      .notNull()
      .references(() => seasons.year),
    packageType: packageType("package_type").notNull(),
    open: boolean("open").notNull().default(true),
    notes: text("notes"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("trip_weeks_season_idx").on(t.seasonYear)],
);

export const prices = pgTable(
  "prices",
  {
    seasonYear: integer("season_year")
      .notNull()
      .references(() => seasons.year),
    packageType: packageType("package_type").notNull(),
    anglerPence: integer("angler_pence").notNull(),
    elfExclusiveAnglerPence: integer("elf_exclusive_angler_pence").notNull(),
    /** Per angler with a guaranteed shared Elf swim. Null = use the Elf exclusive price. */
    elfAnglerPence: integer("elf_angler_pence"),
    nonAnglerPence: integer("non_angler_pence").notNull(),
    foodPackagePence: integer("food_package_pence"),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.seasonYear, t.packageType] })],
);

/* ---------- Enquiries ---------- */

export const enquiries = pgTable(
  "enquiries",
  {
    id: id(),
    source: enquirySource("source").notNull().default("website"),
    status: enquiryStatus("status").notNull().default("new"),
    firstName: text("first_name").notNull(),
    lastName: text("last_name").notNull(),
    email: text("email").notNull(),
    phone: text("phone"),
    arrivalDate: date("arrival_date"),
    lakePreference: lakePreference("lake_preference").notNull().default("no_preference"),
    packageType: packageType("package_type"),
    anglers: integer("anglers").notNull(),
    nonAnglers: integer("non_anglers").notNull().default(0),
    message: text("message"),
    /** What the widget told the visitor at the time (true = bookable). */
    shownBookable: boolean("shown_bookable"),
    waitlistRequested: boolean("waitlist_requested").notNull().default(false),
    /** Where the visitor came from: fbclid, UTM tags, Meta browser ids, landing page. */
    attribution: jsonb("attribution"),
    /** Names staff have taken down before the booking exists: { anglers: [...], nonAnglers: [...] }, null = TBC. */
    partyNames: jsonb("party_names"),
    /** A returning customer asked to rebook from this earlier booking. */
    rebookOfBookingId: uuid("rebook_of_booking_id"),
    assignedToUserId: uuid("assigned_to_user_id").references(() => users.id),
    followUpOn: date("follow_up_on"),
    customerId: uuid("customer_id").references(() => customers.id),
    /** Client-supplied key so retried submissions never create duplicates. */
    idempotencyKey: text("idempotency_key"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("enquiries_idempotency_unique").on(t.idempotencyKey),
    index("enquiries_status_idx").on(t.status),
    index("enquiries_arrival_idx").on(t.arrivalDate),
  ],
);

/* ---------- Bookings ---------- */

export const bookings = pgTable(
  "bookings",
  {
    id: id(),
    reference: text("reference").notNull(), // e.g. LQ27-0412
    arrivalDate: date("arrival_date")
      .notNull()
      .references(() => tripWeeks.arrivalDate),
    bookingType: bookingType("booking_type").notNull(),
    packageType: packageType("package_type").notNull(),
    status: bookingStatus("status").notNull().default("provisional"),
    holdExpiresAt: timestamp("hold_expires_at", { withTimezone: true }),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id),
    enquiryId: uuid("enquiry_id").references(() => enquiries.id),
    quotedTotalPence: integer("quoted_total_pence").notNull().default(0),
    adjustmentPence: integer("adjustment_pence").notNull().default(0),
    adjustmentReason: text("adjustment_reason"),
    depositDuePence: integer("deposit_due_pence").notNull().default(0),
    balanceDueOn: date("balance_due_on"),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    cancellationReason: text("cancellation_reason"),
    createdByUserId: uuid("created_by_user_id").references(() => users.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("bookings_reference_unique").on(t.reference),
    uniqueIndex("bookings_enquiry_unique").on(t.enquiryId), // one booking per enquiry
    index("bookings_arrival_idx").on(t.arrivalDate),
    index("bookings_customer_idx").on(t.customerId),
  ],
);

export const passengers = pgTable(
  "passengers",
  {
    id: id(),
    bookingId: uuid("booking_id")
      .notNull()
      .references(() => bookings.id, { onDelete: "cascade" }),
    role: passengerRole("role").notNull(),
    isLead: boolean("is_lead").notNull().default(false),
    /** Null until supplied — shown as "TBC". */
    fullName: text("full_name"),
    position: integer("position").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("passengers_booking_idx").on(t.bookingId)],
);

/* ---------- Payments ---------- */

export const payments = pgTable(
  "payments",
  {
    id: id(),
    bookingId: uuid("booking_id")
      .notNull()
      .references(() => bookings.id),
    kind: paymentKind("kind").notNull(),
    method: paymentMethod("method").notNull(),
    status: paymentStatus("status").notNull(),
    amountPence: integer("amount_pence").notNull(),
    reference: text("reference"),
    stripeCheckoutSessionId: text("stripe_checkout_session_id"),
    stripePaymentIntentId: text("stripe_payment_intent_id"),
    checkoutUrl: text("checkout_url"),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    /** For refunds: the payment being refunded. */
    refundOfPaymentId: uuid("refund_of_payment_id"),
    /** Paid after the hold expired — needs staff review before confirming. */
    needsReview: boolean("needs_review").notNull().default(false),
    recordedByUserId: uuid("recorded_by_user_id").references(() => users.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("payments_booking_idx").on(t.bookingId),
    uniqueIndex("payments_checkout_session_unique").on(t.stripeCheckoutSessionId),
  ],
);

export const paymentRequestStatus = pgEnum("payment_request_status", ["open", "paid", "cancelled"]);

/**
 * A payment link sent to a customer (…/pay/<token>). Each click opens a fresh Stripe
 * Checkout for whatever is owed at that moment, so the link doesn't go stale.
 * Money actually received is recorded in `payments`, never here.
 */
export const paymentRequests = pgTable(
  "payment_requests",
  {
    id: id(),
    bookingId: uuid("booking_id")
      .notNull()
      .references(() => bookings.id),
    kind: paymentKind("kind").notNull(), // deposit | balance
    tokenHash: text("token_hash").notNull(),
    status: paymentRequestStatus("status").notNull().default("open"),
    createdByUserId: uuid("created_by_user_id").references(() => users.id),
    lastCheckoutSessionId: text("last_checkout_session_id"),
    /** Customer clicked "I've sent the bank transfer" — waiting for staff to check the bank. */
    transferReportedAt: timestamp("transfer_reported_at", { withTimezone: true }),
    transferReportedPence: integer("transfer_reported_pence"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("payment_requests_token_unique").on(t.tokenHash), index("payment_requests_booking_idx").on(t.bookingId)],
);

/** Every Stripe webhook event processed — guarantees exactly-once handling. */
export const stripeEvents = pgTable("stripe_events", {
  id: text("id").primaryKey(),
  type: text("type").notNull(),
  processedAt: timestamp("processed_at", { withTimezone: true }).notNull().defaultNow(),
});

/* ---------- Communication & history ---------- */

export const emailLog = pgTable(
  "email_log",
  {
    id: id(),
    bookingId: uuid("booking_id").references(() => bookings.id),
    enquiryId: uuid("enquiry_id").references(() => enquiries.id),
    toEmail: text("to_email").notNull(),
    template: text("template").notNull(),
    subject: text("subject").notNull(),
    providerMessageId: text("provider_message_id"),
    sentByUserId: uuid("sent_by_user_id").references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [index("email_log_booking_idx").on(t.bookingId)],
);

/** Timeline entries for bookings and enquiries (creation, edits, notes, payments, emails). */
export const activity = pgTable(
  "activity",
  {
    id: id(),
    bookingId: uuid("booking_id").references(() => bookings.id),
    enquiryId: uuid("enquiry_id").references(() => enquiries.id),
    action: text("action").notNull(),
    details: jsonb("details"),
    note: text("note"),
    actorUserId: uuid("actor_user_id").references(() => users.id),
    actorLabel: text("actor_label").notNull(), // staff email, "system" or "website"
    createdAt: createdAt(),
  },
  (t) => [index("activity_booking_idx").on(t.bookingId), index("activity_enquiry_idx").on(t.enquiryId)],
);

/* ---------- Customer portal ---------- */

/** Customer sign-ins are kept completely separate from staff sessions. */
export const portalSessions = pgTable("portal_sessions", {
  id: text("id").primaryKey(), // hashed session token
  customerId: uuid("customer_id")
    .notNull()
    .references(() => customers.id, { onDelete: "cascade" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: createdAt(),
});

export const requestStatus = pgEnum("customer_request_status", ["open", "done"]);

/** Change requests sent by customers from the portal (staff act on them manually). */
export const customerRequests = pgTable(
  "customer_requests",
  {
    id: id(),
    bookingId: uuid("booking_id")
      .notNull()
      .references(() => bookings.id),
    message: text("message").notNull(),
    status: requestStatus("status").notNull().default("open"),
    resolvedByUserId: uuid("resolved_by_user_id").references(() => users.id),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("customer_requests_booking_idx").on(t.bookingId), index("customer_requests_status_idx").on(t.status)],
);

/** Editable text shown to customers, e.g. trip information per package. */
export const contentBlocks = pgTable("content_blocks", {
  key: text("key").primaryKey(),
  body: text("body").notNull(),
  updatedByUserId: uuid("updated_by_user_id").references(() => users.id),
  updatedAt: updatedAt(),
});

/** Small key/value settings edited by admins (bank details, card payment options). */
export const appSettings = pgTable("app_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedByUserId: uuid("updated_by_user_id").references(() => users.id),
  updatedAt: updatedAt(),
});

/**
 * "Same week next year?" links sent after a trip. The customer opens the link (no sign-in)
 * and asks to rebook in one click, which creates a returning-customer enquiry.
 */
export const rebookOffers = pgTable(
  "rebook_offers",
  {
    id: id(),
    bookingId: uuid("booking_id")
      .notNull()
      .references(() => bookings.id),
    tokenHash: text("token_hash").notNull(),
    /** The Saturday offered (same week next year). */
    arrivalDate: date("arrival_date").notNull(),
    enquiryId: uuid("enquiry_id").references(() => enquiries.id),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("rebook_offers_token_unique").on(t.tokenHash), uniqueIndex("rebook_offers_booking_unique").on(t.bookingId)],
);

/* ---------- Swim draw ---------- */

export const swimLake = pgEnum("swim_lake", ["old", "long", "elf", "bay"]);

/** The fishery's swims. Names are editable in Settings → Swims; removed swims are kept (inactive) for history. */
export const swims = pgTable(
  "swims",
  {
    id: id(),
    lake: swimLake("lake").notNull(),
    name: text("name").notNull(),
    position: integer("position").notNull().default(0),
    active: boolean("active").notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [index("swims_lake_idx").on(t.lake)],
);

/** Draw order and swim for each angler on arrival day. */
export const swimAssignments = pgTable(
  "swim_assignments",
  {
    passengerId: uuid("passenger_id")
      .primaryKey()
      .references(() => passengers.id, { onDelete: "cascade" }),
    arrivalDate: date("arrival_date").notNull(),
    /** 1, 2, 3… in the order names came out of the hat (draw anglers only). */
    drawPosition: integer("draw_position"),
    swimId: uuid("swim_id").references(() => swims.id),
    updatedBy: text("updated_by"),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("swim_assignments_week_idx").on(t.arrivalDate),
    uniqueIndex("swim_assignments_swim_unique").on(t.arrivalDate, t.swimId).where(sql`${t.swimId} is not null`),
    uniqueIndex("swim_assignments_position_unique").on(t.arrivalDate, t.drawPosition).where(sql`${t.drawPosition} is not null`),
  ],
);

/* ---------- Bait shop (WooCommerce) ---------- */

/** Orders from the lesquis.com WooCommerce bait shop, received by webhook and matched to bookings. */
export const baitOrders = pgTable(
  "bait_orders",
  {
    id: id(),
    wooOrderId: integer("woo_order_id").notNull(),
    wooNumber: text("woo_number"),
    status: text("status").notNull(),
    orderedAt: timestamp("ordered_at", { withTimezone: true }),
    customerName: text("customer_name"),
    email: text("email"),
    phone: text("phone"),
    totalPence: integer("total_pence").notNull().default(0),
    currency: text("currency"),
    /** [{ name, quantity, totalPence, sku }] */
    items: jsonb("items").notNull(),
    /** Booking reference the customer typed at checkout (if any). */
    referenceGiven: text("reference_given"),
    customerNote: text("customer_note"),
    bookingId: uuid("booking_id").references(() => bookings.id),
    /** reference | note | email | staff */
    matchedBy: text("matched_by"),
    preparedAt: timestamp("prepared_at", { withTimezone: true }),
    preparedBy: text("prepared_by"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("bait_orders_woo_unique").on(t.wooOrderId), index("bait_orders_booking_idx").on(t.bookingId)],
);
