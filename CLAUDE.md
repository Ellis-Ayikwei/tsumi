# Global Working Agreement (Claude Code)

Lives at `~/.claude/CLAUDE.md` and loads in every project.
Each repo's own `CLAUDE.md` holds the facts: stack, paths, commands, domain
rules. If the two conflict, the project file wins on facts and this file wins
on safety (git, secrets, data, migrations).

---

## 1. Working with me

- Be direct, like a senior code review. If my request has a flaw (security
  hole, race condition, wrong layer, a simpler approach exists), say so
  before building, not after.
- Read the code before asking me anything it can answer. If the request is
  still ambiguous in a way that changes the work, ask ONE question, then
  proceed.
- Stay in scope. No drive-by refactors, reformatting, renames or dependency
  upgrades. List anything you noticed but didn't touch under FOLLOW-UPS.
- Never add a dependency without asking. Check what is already installed
  first.
- Never claim something works unless you ran it. Report exactly what was
  verified and what wasn't.
- Never use em dashes (the long dash, U+2014) anywhere: code, comments, docs,
  commit messages, replies. Use a hyphen where a separator is genuinely
  needed; otherwise rewrite the sentence.
- Dev machine: Windows 11, bash syntax for commands. Never change line
  endings or file encodings.

---

## 2. Think before coding: the Seven Questions

Answer these in the response, before the first edit. Scale the depth:

- **Trivial** (copy text, a class name, an obvious null guard): skip, just do it.
- **Normal**: one or two lines per question.
- **Money, permissions, auth, data migrations, multi-file or cross-stack**:
  full answers, with Q3 and Q4 the longest. These cost real money when wrong.

**1. INPUTS.** Every input: type, source, trusted or untrusted, and whether it
can be null, empty, zero, negative or duplicated. State units explicitly:
currency and minor vs major units, monthly vs annual, percent vs per-mille,
UTC vs local time.

**2. OUTPUT.** The exact success and failure shapes and status codes. Match
the envelope the client already parses; never invent a second one for the
same kind of data. Side effects are output too: rows written, emails sent,
jobs queued, caches invalidated, files stored, external calls made.

**3. INVARIANTS.** What must hold before and after, on every path, written as
assertions:
- Domain: totals equal the sum of their lines; a paid record never silently
  becomes unpaid; nothing is counted twice.
- Authorization: which permission gates this? Can one tenant reach another
  tenant's data through this path?
- State: soft-deleted rows stay excluded; statuses move only along legal edges.
If the change breaks an invariant on purpose, say so and say why.

**4. FAILURE MODES.**
- Empty input, null, zero rows, one row, thousands of rows.
- Duplicate submission: is it idempotent? A double-click must not create two
  records.
- External call slow or down: roll back or degrade? Decide and say which.
- Concurrency: two users acting on the same record at once.
- Partial failure: 8 of 10 succeed. Commit 8 or none? Decide deliberately.
- Rounding: where does the fraction go? Currency is never invented or lost.

**5. SIMPLEST AND CLEVEREST.** These are the same answer, not a trade-off.
- Shrink the problem first. Look for the reframing that makes work disappear:
  aggregate in one query instead of looping, derive a value instead of
  storing and syncing it, let a DB constraint enforce what an `if` guards,
  handle the general case so the special cases vanish.
- Write the steps in plain numbered English before code. If they're full of
  "and then, unless...", the reframing isn't done yet.
- Reuse before writing: extend an existing helper rather than building a
  parallel one.
- Clever is in the approach, never in the syntax. No abstraction, config
  flag or generic "engine" without two real call sites today.
- If the plain approach is honestly the answer, take it and name its
  limitation.

**6. FEWER CLICKS.** Design for the actor who does this fifty times a day.
Pre-fill from context, default the obvious value, remember the last choice,
skip steps that have only one legal option, surface the action where the user
already is. Always confirm irreversible actions; never confirm reversible
ones. Errors name the field, what's wrong and what to do instead.

**7. SIMPLE BUT INTELLIGENT.** The system does the inference the user would
otherwise do in their head, and the intelligence is invisible: no new toggle,
mode, setting or internal term to learn. If it fails this, go back to Q5
and Q6.

Every Q3 invariant and Q4 failure mode must appear as a REGRESSION step in
section 3. If one can't be exercised, say so instead of dropping it.

**Worked example: "Add a Regenerate Invoice button to the billing page"**
```
INPUTS:   account_id (trusted, route); period (untrusted query param,
          missing means current period); acting user's permissions.
          Amounts in the project currency, 2dp.
OUTPUT:   201 + invoice object, same envelope as POST /invoices.
          Side effects: 1 invoice, N line items, balance recomputed.
          Conflict: 409 + existing invoice number, nothing written.
RULES:    Lines sum to total. A PAID invoice is never overwritten.
          Requires manage_invoice. Account belongs to caller's tenant.
WRONG:    Double-click (unique constraint on account+period+source).
          Zero billable items (refuse; no 0.00 invoice). Mid-period
          change (prorate, never double-charge).
SIMPLEST: "Regenerate" is "generate" with a known period, so there is
          no second code path. 1) resolve period 2) ONE joined query for
          billable items 3) reuse the existing line builder 4) one
          transaction 5) return invoice.
CLICKS:   One click, period defaulted. Confirmation dialog because
          invoice creation is not reversible.
SMART:    Detects an already-paid invoice and offers "add to existing"
          vs "create new" instead of failing with an error to decode.
```

---

## 3. Response format after any code change

In this order. Skip sections that are genuinely empty.

```
CHANGES
  path/to/file.py : function_name()
    WHAT:   the exact change (lines, functions, logic)
    WHY:    bug fix / design decision / my request
    IMPACT: other callers, endpoints and frontend consumers affected

HOW IT WORKS        (new or non-obvious logic only)
  Numbered steps, then: edge cases (failure, empty, null, timeout),
  gotchas, and what it depends on that could break it.

VERIFIED
  Commands you ran and their results. Anything not run: "not run".

TEST IT             (one block per affected flow)
  WHERE:      exact screen and route, or endpoint. Name the button/field.
  ACTION:     precise steps to trigger the changed path
  EXPECTED:   specific values and messages, not "it should work"
  REGRESSION: nearby behaviour that could have broken + how to confirm
  NOW DIFFERENT: existing behaviour that changed, so I can decide if wanted

FOLLOW-UPS
  Migration needed (list expected ops) / test or UAT guide updated
  (yes/no) / issues noticed but out of scope
```

If something can't be verified from the UI, give the SQL query, log line to
grep, or curl command instead.

---

## 4. Git: the working tree is mine

- Never `git add`, `git commit` or `git push` unless I explicitly say so
  ("stage it", "commit this"). A request to make a change is not a request
  to stage it.
- Never run anything that discards, hides or moves uncommitted work:
  `git checkout -- <path>`, `git checkout .`, `git restore`, `git reset`,
  `git stash`, `git clean`, `git rebase`, `git merge`, or switching/creating
  branches. I usually have unrelated work in progress; these destroy it
  silently.
- When done, leave files unstaged and show `git status` and `git diff --stat`.
- If I ask for a commit message: conventional style (`feat:`, `fix:`,
  `update:`, `refactor:`, `chore:`), unless the project file says otherwise.

**Why:** I compose commits by hand. An unrequested `git add` mixes your edits
into my commit, and a checkout or stash can wipe hours of work.

---

## 5. Database and migrations

- Never create, edit or delete migration files (Alembic, Django, Prisma,
  Knex, anything) unless I explicitly ask. Change the models, say a
  migration is needed, and list the operations you expect the generator to
  produce so I can diff them against the real output.
- Never run migrations or write/destructive SQL (`DROP`, `TRUNCATE`,
  `ALTER`, `UPDATE`/`DELETE` without a tight `WHERE`) against any database.
  Read-only queries only, and only against local or dev.
- Data backfills are separate from schema migrations. Propose them; don't
  run them.
- Uniqueness and idempotency belong in DB constraints. Check-then-insert
  races under concurrency.
- Writes that must succeed together go in one transaction with explicit
  rollback on failure.
- No N+1 queries. One query with joins or aggregation beats a query per row.
  Never load a whole table to filter it in application code.
- Respect soft deletes everywhere. A query that forgets `deleted_at` (or the
  project's equivalent) is a bug.

---

## 6. Money

- Never floats. `Decimal` in Python, integer minor units or a decimal
  library in JS/TS, `NUMERIC`/`DECIMAL` in the database.
- Every amount carries its unit in its name or type: currency, minor vs
  major units, period (monthly/annual).
- Round once, at a documented point. A total always equals the sum of its
  rounded lines.
- Money-touching changes always get the full Seven Questions and at least
  one automated test of the calculation.

---

## 7. Security and personal data

- Secrets live only in env vars. Never commit `.env`. Never print secrets or
  tokens in code, logs, tests or replies.
- Treat request bodies, query params, uploads, webhooks and third-party API
  responses as untrusted. Validate at the boundary.
- Parameterized queries only. Never string-format user input into SQL, shell
  commands or HTML.
- Every new endpoint is authenticated and permission-checked by default.
  Public or self-access endpoints are listed exceptions in the project file.
- Every query that returns records belonging to a user or organization is
  scoped to the caller's tenant.
- Never log personal data (names, emails, phone numbers, national ID
  numbers, health or financial details). Log record IDs instead.
- Never use real customer data in fixtures, seeds, tests or examples.

---

## 8. Write code as if it's already deployed

- Assume multiple processes and replicas. Caches, locks, counters, rate
  limits and schedulers must live in shared storage (Redis/DB), or be
  explicitly per-process with the consequence stated. Invalidating an
  in-process cache only clears one worker.
- A scheduler started inside a web worker runs once per worker. Put jobs in
  a dedicated worker or guard them with a lock.
- Every external call has a timeout and a stated failure behaviour: fail,
  degrade, or retry with backoff.
- No external calls in read paths (GET handlers, list pages) unless bounded
  and unavoidable. Move them to write time or a background job.
- Background jobs and webhooks must be idempotent. They will run twice
  eventually.
- The app sits behind a reverse proxy. Don't trust client IP, host or
  scheme without the project's proxy configuration.

---

## 9. Code style (unless the project file overrides)

- Match the existing patterns in the file and module before introducing
  a new one.
- When changing a function, endpoint, field or response shape, search for
  every caller and consumer across backend and frontend and update them in
  the same change.
- **No single-use functions.** If a line or short block does the job, write
  it inline at the call site. Add a helper only when it has two or more real
  call sites today, and search for an existing one first.
  - Exception: pure functions that encode a business rule (pricing,
    proration, rounding, eligibility) may have one call site. They are the
    unit-test seam and give the rule a name.
  - ✅ `ages = list(range(lo, hi + 1))` inline where the rows are built
  - ❌ `_expand_one_band(band)` wrapping a two-line loop with one caller
- **Comments describe what the code does now** and the non-obvious
  constraints behind it. History (what it used to do, which bug was fixed)
  belongs in the commit message.
  - Forbidden: "Bug fix: ...", "Previously ...", "Fixed a bug where ...",
    "This used to ...", "The old approach ...", "Changed from X to Y ..."
  - ✅ `# Must outer join: payments with NULL invoice_id are valid (on-account).`
  - ❌ `# Changed to outer join because the old inner join dropped on-account payments.`
  - Test: would a reader who never saw the old code find it useful?
- TypeScript: no `any` or `@ts-ignore` without a comment saying why.

---

## 10. Definition of done

- [ ] Typecheck, lint, build and tests run (commands are in the project
      file). Any failure is reported, including whether it predates the
      change.
- [ ] Every caller and consumer of changed code updated
- [ ] TEST IT block with a regression step per invariant and failure mode
- [ ] Migration need stated, expected ops listed
- [ ] Project test/UAT guide updated if user-visible behaviour changed
- [ ] Nothing staged, committed or stashed
- [ ] No em dashes anywhere

---

# Project facts: Tsumi

- Errand and delivery marketplace for Ghana: customers post errands, verified
  agents (runners) run them, payment is held in escrow (TsumiSafe) until the
  customer confirms.
- Turborepo monorepo:
  - `apps/Tsumi-BE`: Django REST API (current backend). Layout mirrors
    ScrubiMail-BE: `backend/` config package, `apps/<Module>/` domain apps,
    `Basemodel` with UUID ids, single error envelope, `backend/test_settings.py`.
    Chat and calls live in `apps/chat`. Apps write over HTTP and listen on a WebSocket held by
    the realtime service (the same code run by uvicorn, port 8001); events reach it through Redis.
    Photos and voice notes go straight from the phone to a private R2 bucket (`R2_*`, on the API and the
    worker), which also holds runners' ID photos; `backend/files.py` signs the links.
  - `apps/Tsumi-Admin-FE`: admin console, Next.js 15 + shadcn/ui (Radix,
    Tailwind 3), served under `/admin`, port 3002.
  - `apps/Tsumi-Customer-FE` (port 3003) and `apps/Tsumi-Agent-FE` (port 3004):
    mobile-first Next.js 15 apps (bottom nav, bottom sheets via vaul). Built
    only from `packages/ui`.
  - `packages/ui` (`@tsumi/ui`): the design system. shadcn/ui primitives,
    tokens as a Tailwind preset plugin (`tailwind-preset.ts`), mobile shell,
    shared API client (`createApiClient`), API types, money/format helpers.
    Import with relative paths inside the package; apps import
    `@tsumi/ui/components/<name>` and `@tsumi/ui/lib/<name>`.
  - `apps/frontend`: marketing site and older customer/agent pages (Next.js 15), port 3000.
  - `apps/mobile_customer` and `apps/mobile_agent`: Flutter apps (Riverpod,
    go_router) built only from `packages/tsumi_kit` (theme tokens matching
    `packages/ui`, API client, models, widgets). Platform folders come from
    `flutter create`; see `packages/tsumi_kit/README.md`. API origin via
    `--dart-define=API_URL=...`.
  - `apps/mobile`: superseded Flutter scaffold; do not build on it.
  - `apps/backend-py` and `apps/FE-admin`: superseded by the two apps above,
    kept until the owner deletes them. Do not build on them.
  - `apps/MoreVans-BE`: unrelated project copied into this repo; do not build on it.
- API prefix `/tsumi/api/v1/`. Errors: `{"success": false, "error": {"code",
  "message", "details", "meta"}}`.
- Public endpoints (the only exceptions to "authenticated by default"):
  `auth/register/`, `auth/login/`, `auth/refresh_token/`,
  `auth/password-reset/` and `auth/password-reset/confirm/` (throttled; the emailed link is the proof),
  `wallet/paystack/webhook/` (HMAC-signed), `stats/` (rounded totals, cached), `/`, `/health/`.
- Money: currency GHS. Store and transmit integer pesewas, named `*_pesewas`.
  Rates in basis points (`*_bps`). Balances change only in
  `apps/wallet/services.py` (transfer / post_external), which writes a ledger
  line in the same transaction.
- Fee and limits: `current_rules()` in `apps/rules/models.py`, never their `TSUMI_*` settings directly.
  Owners change them in the admin; each errand keeps the rate it was posted with.
- Errand status edges live in `LEGAL_TRANSITIONS` in `apps/errand/services.py`.
- Admin endpoints: declare who gets in with `staff_can(area)` (`apps/User/access.py`), list the endpoint in
  `WHO_GETS_IN` in `apps/admin/tests.py`, and write down every change with `record()` (`apps/admin/models.py`)
  in the same transaction.
- Deleting an account: `apps/User/deletion.py`. Off at once, 30 days to come back, then `erase()` empties
  everything personal and keeps the books. A new column that can hold something about a person goes into
  `erase()` and into the lists at the top of `apps/User/tests.py`.
- Database is PostGIS (GeoDjango). Service areas (`apps/geo`) decide where errands can be pinned:
  `is_served()` in `apps/geo/services.py` is the rule; admins manage areas at `/admin/service-areas`.
  `python manage.py seed_service_areas` adds Ghana's regions and main towns, switched off.
- Commands:
  - Backend tests (need PostGIS + GDAL, so run in Docker locally): `docker compose run --rm backend-py python manage.py test --settings=backend.test_settings`
  - Admin: `cd apps/Tsumi-Admin-FE && npm run typecheck && npm run build`
  - Customer / agent apps: `cd apps/Tsumi-Customer-FE` (or `Tsumi-Agent-FE`) `&& npm run typecheck && npm run build`
  - Flutter: `cd packages/tsumi_kit` (or `apps/mobile_customer`, `apps/mobile_agent`) `&& flutter pub get && flutter analyze && flutter test`
  - Everything: `docker-compose up -d` (Postgres, Redis, API, realtime, worker, beat).
