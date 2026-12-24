# Tsumi-BE

Django REST API for Tsumi. Layout mirrors ScrubiMail-BE:

```
backend/        settings, urls, celery, error envelope, test_settings
apps/
  Basemodel/    abstract model: UUID id, created_at, updated_at
  User/         User (customer | agent | admin), AgentProfile (KYC), /agents/ endpoints, staff access (`access.py`), deleting accounts (`deletion.py`)
  Authentication/  register, login, refresh, logout, me, change password (JWT)
  wallet/       Wallet, LedgerEntry, Deposit (Paystack), Withdrawal (manual MoMo payout)
  errand/       Errand, ErrandEvent, EscrowHold, Rating, pricing rule, lifecycle service
  dispute/      Dispute open/resolve
  rules/        Tsumi's fee and limits, and the switch that pauses new errands
  geo/          service areas on the map, `seed_service_areas` command
  stats/        totals for the public site
  trust/        TrustBadge, UserBadge, `seed_badges` command
  notification/ in-app notifications
  chat/         messages and voice calls between a customer and their runner, and the sockets that deliver them
  admin/        staff-only API used by apps/Tsumi-Admin-FE (label custom_admin), and the record of what staff did
  ApiConnectionStatus/  `/` liveness and `/health/` readiness
```

## Run locally

```bash
cd apps/Tsumi-BE
cp .env.example .env
python -m venv .venv && source .venv/Scripts/activate   # Windows Git Bash; bin/activate elsewhere
pip install -r requirements.txt
python manage.py makemigrations User wallet errand trust dispute notification rules custom_admin
python manage.py migrate
python manage.py seed_badges
python manage.py seed_service_areas   # Ghana's regions and main cities, all switched off
python manage.py createsuperuser
python manage.py runserver
uvicorn backend.asgi:application --port 8001 --reload   # chat and calls, in a second terminal; needs Redis
```

Without Redis, run only `uvicorn backend.asgi:application --port 8000 --reload`: one process
then serves both the API and the sockets. Point `NEXT_PUBLIC_REALTIME_URL` at `ws://localhost:8000`.

Tests (SQLite in memory, no Redis or Postgres needed; migrations must exist):

```bash
python manage.py test --settings=backend.test_settings
```

## Money

Every amount is an integer number of pesewas, named `*_pesewas`. The commission
rate is in basis points (1500 = 15%) and is frozen on each errand when it is
created. Commission is floored to the pesewa and the agent gets the remainder
(`apps/errand/pricing.py`).

Owners change the fee and the limits in the admin, under Settings, Platform. Each
change adds a row to `apps/rules`, and `current_rules()` returns the newest one.
Until the first change the `TSUMI_*` environment values apply.

Balances only change in `apps/wallet/services.py`. Each change writes a ledger
line in the same transaction, so `wallet.balance_pesewas == SUM(entries.amount_pesewas)`
always holds. System wallets: `escrow`, `platform`, `payout_clearing`.

Flow: create errand (customer wallet -> escrow) -> accept -> start -> deliver ->
confirm (escrow -> agent payout + platform commission). Cancel or a dispute
refund returns the full price from escrow to the customer. A split dispute returns
a part of it; the errand's price becomes the rest, and is paid out as usual.

## API

Prefix `/tsumi/api/v1/`. Errors always use
`{"success": false, "error": {"code", "message", "details", "meta"}}`.
Codes: `validation_error`, `authentication_required`, `invalid_credentials`,
`permission_denied`, `not_found`, `conflict` (someone else acted first or an
illegal status change), `insufficient_funds` (meta has `shortfall_pesewas`),
`payment_provider_error`, `payments_not_configured`, `files_not_configured`,
`files_unavailable`, `account_being_deleted` (meta has `deletes_at` and `can_keep`),
`rate_limit_exceeded`.

Public endpoints (everything else requires a JWT):
`POST auth/register/`, `POST auth/login/`, `POST auth/refresh_token/`,
`POST wallet/paystack/webhook/` (HMAC signature), `GET /`, `GET /health/`.

| Area | Endpoints |
|---|---|
| Auth | `auth/register/`, `auth/login/`, `auth/refresh_token/`, `auth/logout/`, `auth/user/` (GET/PATCH), `auth/change-password/`, `auth/delete-account/` (GET, POST) |
| Agents | `agents/me/` (GET/PATCH availability, vehicle), `agents/me/kyc/` (POST multipart) |
| Errands | `errands/` (GET, POST), `errands/<id>/`, `errands/<id>/accept|release|start|deliver|confirm|cancel|rate/` |
| Wallet | `wallet/`, `wallet/ledger/`, `wallet/deposits/`, `wallet/deposits/<reference>/`, `wallet/withdrawals/` |
| Chat | `chat/<errand_id>/messages/` (GET, POST), `chat/<errand_id>/upload/`, `chat/<errand_id>/read/`, `chat/<errand_id>/call/`, `chat/calls/<call_id>/accept|end|signal/` |
| Disputes | `disputes/` (GET, POST) |
| Notifications | `notifications/`, `notifications/<id>/read/`, `notifications/read-all/` |
| Trust | `trust/badges/`, `trust/users/<id>/badges/` |
| Admin (staff) | `admin/me/`, `admin/stats/`, `admin/search/`, `admin/report/`, `admin/activity/`, `admin/users/...`, `admin/runners/`, `admin/reviews/...`, `admin/errands/...`, `admin/disputes/...`, `admin/deposits/...`, `admin/withdrawals/...`, `admin/ledger/...`, `admin/badges/`, `admin/service-areas/...`, `admin/announcements/`, `admin/staff/...`, `admin/settings/` |

Staff: an owner (superuser) can do everything. Anyone else has the areas an owner
gave them, each to see or to manage (`AREAS` in `apps/User/access.py`, kept as
Django permissions). Admin views declare theirs with `staff_can("errands")`, and
every change a staff member makes is written down with `record()` from
`apps/admin/models.py`, in the same transaction. The lists of users, runners,
errands, deposits, withdrawals, ledger lines and reviews also come as a
spreadsheet with `?download=1`, at most 50,000 rows.

Chat and calls: apps write through the endpoints above and hear about changes on a
WebSocket (any path on the realtime service). The first frame signs in:
`{"type": "auth", "token": "<access token>"}`. The events are listed in
`packages/ui/src/lib/realtime.ts`. Run the service as

```bash
uvicorn backend.asgi:application --host 0.0.0.0 --port $PORT --lifespan off \
  --ws-max-size 4096 --ws-per-message-deflate false --timeout-graceful-shutdown 10
```

Calls go straight between the two browsers, or through Cloudflare's relay when they
cannot reach each other (`CLOUDFLARE_TURN_KEY_ID`). The server never carries the sound.

Photos and voice notes: the app asks `upload/` for a link, sends the file straight to a
private Cloudflare R2 bucket with it, and then posts the message under the same id. Each
message comes with a link to its file that works for one to two hours (`backend/files.py`).
Runners' ID photos go through the API into the same bucket, and only staff can open them.
The API and the worker need `R2_ENDPOINT_URL`, `R2_BUCKET`, and the key and secret of an R2
API token with Object Read & Write on that bucket only. Until then ID photos are kept in
`media/`, which the worker has to share with the API. The bucket needs this CORS policy,
with the addresses of the customer and runner apps:

```json
[{
  "AllowedOrigins": ["https://app.example.com", "https://runner.example.com"],
  "AllowedMethods": ["PUT"],
  "AllowedHeaders": ["content-type", "cache-control", "if-none-match"],
  "MaxAgeSeconds": 3600
}]
```

Deleting an account (`apps/User/deletion.py`): `auth/delete-account/` switches it off at
once, signs it out everywhere and pays out the wallet. For 30 days, signing in with
`"restore": true` brings it back; without it, `auth/login/` answers `account_being_deleted`.
After that a job empties everything personal, in the database and in the bucket. Amounts,
dates and payment references stay, without a name. It waits, and tells staff, while money of
the person is still unsettled or the files can't be reached. When you add a column that can
hold something about a person, empty it in `erase()` and list it in `apps/User/tests.py`.

Background: `celery -A backend worker` and one `celery -A backend beat` (every 10 minutes it
looks for Paystack deposits whose webhook never arrived, and every hour for accounts to erase).
