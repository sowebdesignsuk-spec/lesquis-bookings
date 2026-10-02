# Les Quis Bookings

Back-office booking system for [Les Quis](https://www.lesquis.com/) carp fishing holidays: staff back office, website booking widget and customer portal.

The full specification lives in the claude.ai project ("Les Quis Booking System") as `Les-Quis-Project-Features-and-Requirements.md`.

## Stack (all on Vercel)

- **Next.js** (App Router, TypeScript), deployed on Vercel
- **Neon Postgres** via the Vercel Marketplace, using **Drizzle ORM** and versioned SQL migrations in `drizzle/`
- **Vitest** for automated tests
- Later phases: Stripe (payments), Resend (email), Vercel Cron (reminders and hold tidy-up)

## How changes are made

Changes are committed straight to `main` (agreed 2 October 2026). Every push to `main`:

1. Runs GitHub Actions: type checks, lint and all tests, including the database tests against a real Postgres.
2. Deploys to **production** on Vercel, applying any new database migrations first.

All tests are run locally before each push. If you need a safe place to try something risky, push a branch: Vercel builds it as a separate preview with its own database branch.

## Key code

| Path | What it is |
| --- | --- |
| `src/lib/capacity/engine.ts` | Lake capacity rules (draw 18 / Old+Long 13 / Elf exclusive / Bay 6 / Bay exclusive) |
| `src/lib/capacity/status.ts` | Booking statuses, 48-hour holds, expiry worked out at read time |
| `src/lib/pricing/` | Seasons, Saturdays, package by month, quotes in pence, balance due dates |
| `src/db/schema.ts` | Database tables |
| `src/lib/bookings/service.ts` | Every booking change (locked per week), payments recording |
| `src/lib/public/` | Website widget availability (yes/no only) and enquiries |
| `src/lib/payments/` | Stripe payment links, webhook, refunds |
| `src/lib/portal/` | Customer portal: sign-in, names, requests, trip info |
| `src/lib/jobs/daily.ts` | Daily cron: expire holds, balance reminders |
| `drizzle/` | Generated SQL migrations |

## Local development

```bash
pnpm install
vercel link                 # once: link to the Vercel project
vercel env pull .env.local  # pulls DATABASE_URL from Vercel
pnpm db:migrate             # apply migrations
pnpm dev
```

Useful scripts: `pnpm test`, `pnpm typecheck`, `pnpm lint`, `pnpm db:generate` (after editing the schema), `pnpm db:studio`.
