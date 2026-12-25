# Architecture

## An event's path

```mermaid
flowchart LR
  S["Stripe, Shopify, GitHub"] -->|"1. signed message"| F["Front door<br/>checks the signature"]
  F -->|"2. save"| D[("Postgres")]
  F -.->|"3. OK, only after saving"| S
  D -->|"4. one slip per app"| W["Worker"]
  W -->|"5. send"| A["Store"]
  W -->|"5. send"| E["Email app"]
  W -->|"6. what came back"| D
```

A customer pays, and Stripe sends a message to the front door, which is a web address. The front door checks that it is really from Stripe, saves it, and only then says OK.

Saying OK earlier is risky: if Holdfast crashed before saving, the order would be gone and Stripe would never send it again. Waiting until the store has it is too slow, because Stripe would give up and the store might be down. If the database is down, Holdfast never says OK, so Stripe keeps its copy and tries again.

## Data model

| Table | One row is |
| --- | --- |
| `workspaces` | A visitor's separate space |
| `sources`, `apps` | A sender and its secret. An app we deliver to, and whether it is up |
| `events` | One message, exactly as it came. `unique (workspace_id, source, external_id)` makes a repeat harmless |
| `deliveries` | One slip: this event, for this app. Also the waiting list |
| `attempts` | One try, with what the app answered |
| `outages` | One time an app, or Holdfast, was down |

The waiting list is in the same database as the orders, not in a separate queue tool. One source of truth is easier to manage than two that have to match. The cost is that everything depends on that one database.

## If Holdfast crashes in the middle of a delivery

A worker only borrows a slip, for 45 seconds. If it crashes, the slip becomes free and is picked up again. It is marked "unclear", because the store may already have the order.

If all of Holdfast was down, it compares its list with the sender's by ID when it is back, and gets what it missed. Today this works with the test sender's list. Stripe's real list is not built yet.

## Can an app get the same event twice?

Yes. If the store saves an order but its answer gets lost, nobody can know. So before sending again, Holdfast asks the store if it already has that order. If the store can't answer that, a paid order is held for Riya, unless the store skips repeats. It may send twice, but it never silently loses one.

**What the app's developer should do:** save the `holdfast-id` header with each order and skip any ID they have already had. It never changes.

## One slow or broken app can't delay the others

Each app has its own slips and its own limit of 5 sends at a time, and a send is cut off after 10 seconds. A slow app only fills its own 5 places. If email is down, the store's slip is marked done and the email's slip waits.

After 3 failures in a row, Holdfast stops sending to that app and tries one waiting order every 30 seconds. When it goes through, the rest follow 3 at a time, paid orders first, so an app that just came back isn't hit with everything.

## At 100 times the traffic

Measured: 100 orders in 10 seconds on the live site, and 1,000 in 10 seconds on a test machine with the worker killed halfway. None were lost and none were sent twice. These were short bursts, not a full day.

The database would slow down first. I would change, in this order:

1. **Move old, finished orders out**, so it stays small.
2. **Speed up step by step after an outage**, 1, 2, 4, 8 at a time, instead of a fixed limit.
3. **Run more workers.** They already share the list safely, but the limit per app has to go up first.
4. **Add a separate queue**, last. It is one more thing for a small team to run.
