# Les Quis Bookings

Back-office booking system for [Les Quis](https://www.lesquis.com/) carp fishing holidays: staff back office, website booking widget and customer portal.

The full specification lives in the claude.ai project ("Les Quis Booking System") as `Les-Quis-Project-Features-and-Requirements.md`.

## Stack (all on Vercel)

- **Next.js** (App Router, TypeScript), deployed on Vercel
- **Neon Postgres** via the Vercel Marketplace, using **Drizzle ORM** and versioned SQL migrations in `drizzle/`
- **Vitest** for automated tests
- Later phases: Stripe (payments), Resend (email), Vercel Cron (reminders and hold tidy-up)

## How changes are made

Changes go to **staging** first, then **live** once approved (from 2 October 2026):

1. Work is committed to the `staging` branch. GitHub Actions runs type checks, lint and all tests.
2. Vercel deploys it as the **staging copy** (`lesquis-bookings-git-staging-…vercel.app`) with its **own database branch**, a copy of the live data, so migrations and changes are tried there first.
3. On staging, emails all go to the admin (`STAGING_EMAIL_TO`, else the first `ADMIN_EMAILS` address) with the real recipient in the subject, ad conversions are never sent, and an orange "STAGING COPY" banner shows on every page. Scheduled jobs only run on live.
4. Once approved, `staging` is merged into `main`, which deploys to **live** and applies any migrations to the live database.

Urgent fixes can still go straight to `main`; `staging` is then brought up to date from `main`.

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
