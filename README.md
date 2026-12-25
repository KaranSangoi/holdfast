# Holdfast

Keeps every update from Stripe, Shopify and GitHub safe, and gets it to each of your apps, even when one of them (or Holdfast itself) goes down.

- **Live:** https://web-production-10d69448.up.railway.app
- **Why it's built this way:** [PRODUCT.md](PRODUCT.md) and [ARCHITECTURE.md](ARCHITECTURE.md)
- **How AI was used:** [ai/](ai/)

## Try it in two minutes

1. Open the site and go to **Try it out**.
2. Press **Run all 7**. Each test sends real signed requests through the real system, then checks what the test apps actually received.
3. Go to **Overview**. Two orders are held for you, and 40 missed updates are waiting for your OK.
4. Under **Outages**, open one that is over. **Tell a team** writes a separate note for customer support, operations, marketing and tech.

No account is needed. Each visitor gets a separate space, so two people testing at once don't affect each other. To see the same space on your phone, use the link in **Connections**.

## Run it on your computer

You need Node 22 or newer. Nothing else: it brings its own small Postgres.

```bash
npm install
npm run local
```

Then open the address it prints. On Windows you can double-click `start-windows.cmd` instead. `npm run local -- fresh` starts again with an empty database.

To work on the code with your own Postgres instead:

```bash
cp .env.example .env      # then fill in DATABASE_URL
npm run db:migrate
npm run dev               # the website, on http://localhost:3000
npm run worker:dev        # in a second terminal: sends, retries and compares
```

| Setting | Needed? | What it is |
| --- | --- | --- |
| `DATABASE_URL` | Yes | The address of your Postgres |
| `APP_URL` | Yes | Where the website can be reached, with no slash at the end |
| `DATABASE_POOL` | No | How many database connections each program may open. 10 if left out |
| `TEST_DATABASE_URL` | Only for tests | A separate, empty Postgres |

Both have to be running. Without the worker, updates are saved but not sent on.

To run the tests:

```bash
createdb holdfast_test
TEST_DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5432/holdfast_test npm test
```

The tests use a real Postgres, because most of the promises are kept by the database. They empty the test database each time.

To send a rush from outside, with the address and secret from **Connections**:

```bash
npm run rush -- https://your-site/in/<key>/stripe <secret> 100 10
```

## Put it online

Everything runs in one [Railway](https://railway.com) project, with three parts:

| Part | Start command | Settings |
| --- | --- | --- |
| `Postgres` | Railway's own Postgres | |
| `web` | `npm start` | `DATABASE_URL`, `APP_URL` |
| `worker` | `npm run worker` | `DATABASE_URL`, `APP_URL` |

1. Make a project and add Postgres.
2. Add this repository twice, once as `web` and once as `worker`, and set the start commands above. The worker needs no build, so its build command can be `echo skip`.
3. Give `web` a public address.
4. Add the same two settings to `web` and `worker`:
   - `DATABASE_URL` = `${{Postgres.DATABASE_URL}}`
   - `APP_URL` = `https://${{web.RAILWAY_PUBLIC_DOMAIN}}`, with no slash at the end
5. The worker sets up the tables when it starts. Open the site and press **Run all 7**.

Keep all three in the same region. Every save is a trip to the database.

## Connect your own app

Add it under **Connections**. Holdfast sends the sender's original message, byte for byte, with these headers:

| Header | What it is |
| --- | --- |
| `holdfast-id` | The sender's ID. It stays the same if we ever send one twice, so skip IDs you've had. |
| `holdfast-source`, `holdfast-type` | For example `stripe` and `payment_intent.succeeded` |
| `holdfast-signature` | `t=<time>,v1=<HMAC-SHA256 of "time.body" with your app's secret>` |

Answer with any 2xx within 10 seconds.

| Your app's answer | What Holdfast does |
| --- | --- |
| 2xx | Done |
| 5xx, 408, 429, 401, 403, 404, 410, a redirect, or can't connect | Tries again. After 3 in a row, stops sending, keeps everything, and tries one update every 30 seconds until it works. |
| Another 4xx | The app is fine but doesn't want this one. Two more tries, then it's held for a person. |
| No answer in 10 seconds | It may have been saved. We ask first if there's an address for that, or send again if the app skips repeats. Otherwise a paid order is held for a person. |

**Optional: "do you have this order?"** We call your address with `?id=…&order=…&email=…&amount=…` (amount in paise or cents), signed the same way over the part of the address from the `?` on. Answer with JSON:

```json
{ "match": "exact" }
{ "match": "similar", "order": "#1042", "note": "typed in by hand" }
{ "match": "none" }
```

## Where things are

```
app/          pages, the front door (app/in), the test apps (app/api/test-app), and every button (actions.ts)
engine/       deliver.ts   sending, waiting, holding
              outages.ts   pausing an app, checking on it, summing up
              compare.ts   finding what never arrived
lab/          the test sender, the switches and the seven tests
lib/          database, signatures, reading messages, what the screens show
worker/       the loop that runs all of the above
db/           the tables
tests/        engine tests against a real Postgres
```

## What it doesn't do yet

- **Missed updates are found through the test sender's list.** Reading Stripe's and GitHub's own lists isn't built. It would be another `SenderList` in `engine/compare.ts`. Until then a real gap depends on the sender trying again: Stripe does for up to 3 days, GitHub doesn't.
- **There are no logins.** The key in your cookie is the only lock on your space. That suits a demo, not a real store.
- **An update can arrive twice.** If an app saves something and its answer gets lost, we may have to send it again. That's why the ID never changes.
- **Holdfast can't tell you that it's down while it's down.** A separate checker such as UptimeRobot on `/api/health` covers that.
