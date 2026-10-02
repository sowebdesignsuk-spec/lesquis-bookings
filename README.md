# Les Quis Bookings

Back-office booking system for [Les Quis](https://www.lesquis.com/) carp fishing holidays: staff back office, website booking widget and customer portal.

The full specification lives in the claude.ai project ("Les Quis Booking System") as `Les-Quis-Project-Features-and-Requirements.md`.

## Stack (all on Vercel)

- **Next.js** (App Router, TypeScript), deployed on Vercel
- **Neon Postgres** via the Vercel Marketplace, using **Drizzle ORM** and versioned SQL migrations in `drizzle/`
- **Vitest** for automated tests
- Later phases: Stripe (payments), Resend (email), Vercel Cron (reminders and hold tidy-up)

## How changes are made: branches and previews

`main` is **production**. Nothing is committed to it directly.

1. Every change is made on its own branch:
   - `phase-N/<topic>` for planned phase work, e.g. `phase-1/foundation`
   - `feature/<topic>` for additions, e.g. `feature/waitlist-alerts`
   - `fix/<topic>` for bug fixes, e.g. `fix/hold-expiry`
2. Push the branch and open a **pull request into `main`**.
3. GitHub Actions runs type checks, lint and tests. Vercel builds a **preview deployment** with its own Neon database branch.
4. Review the preview link on the pull request.
5. Merge when the checks pass and the preview is approved. `main` then deploys to production automatically.

## Key code

| Path | What it is |
| --- | --- |
| `src/lib/capacity/engine.ts` | Lake capacity rules (draw 18 / Old+Long 13 / Elf exclusive / Bay 6 / Bay exclusive) |
| `src/lib/capacity/status.ts` | Booking statuses, 48-hour holds, expiry worked out at read time |
| `src/lib/pricing/` | Seasons, Saturdays, package by month, quotes in pence, balance due dates |
| `src/db/schema.ts` | Database tables |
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
