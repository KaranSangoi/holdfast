# Architecture

## The path of one order

**Stripe → front door → database → worker → store**

A customer pays, and Stripe sends a message to Holdfast's front door, which is a web address. The front door checks that the message is really from Stripe, then saves it in the database. Only then does it say OK to Stripe.

Saying OK earlier is risky: if Holdfast crashed before saving, the order would be gone and Stripe would never send it again. Waiting until the store has the order is too slow, because Stripe would give up and the store might be down. If the database itself is down, Holdfast never says OK, so Stripe keeps its copy and tries again later.

After that, the worker picks the order up from the database and sends it to the store.

## When something breaks

**The store is down.** After 3 failures in a row, Holdfast stops sending, so it doesn't hammer a store that is already struggling. Every 30 seconds it tries one waiting order. When that one goes through, the store is back. It then sends the rest a few at a time, paid orders first, so the store isn't hit with everything at once.

**The store's answer gets lost.** If the store doesn't answer in 10 seconds, Holdfast can't know whether the order was saved. So before sending again, it asks the store if it already has that order. If yes, it doesn't send it. If the store can't answer that, a paid order is held for Riya instead of guessed. The ID never changes, so a store can also skip repeats by itself. It may send twice, but it never silently loses one.

**The worker stops halfway.** The order is still in the database. After 45 seconds it is free for a worker to pick up again.

**Holdfast itself is down.** When it is back, it compares its list with the sender's list by ID and gets what it missed. It also compares once a day. Because each ID can be saved only once, automatic and manual recovery can't create a duplicate. Today this works with the test sender's list. Reading Stripe's real list is not built yet.

## The big choices, and what they cost

**One database for everything.** The orders and the list of what still has to be sent are in the same Postgres database, not in a separate queue tool. When something goes wrong, one source of truth is easier to manage than two that have to match. The cost is that everything depends on that one database, so it will be the first thing to slow down at a much bigger size.

**One slip per app.** When an order comes in, each app gets its own slip. If the email app is down, the store's slip is marked done and the email's slip waits. One app's failure never blocks another. The cost is more rows to store.

## What I measured

- **Live site:** 100 paid orders in 10 seconds, sent from outside. All were saved, and both test apps got every one. Half the replies came in under 65 ms, 95% in under 95 ms.
- **Test machine:** 1,000 in 10 seconds, with the worker killed halfway. None lost, none sent twice.

These were short bursts, not a full day of traffic.

## If the store became 100 times bigger

In this order:

1. **Move old, finished orders out**, so the database stays small. It is the first thing that would slow down.
2. **Speed up step by step after an outage**: 1, 2, 4, 8 at a time, for as long as the store keeps up. Today the limit is fixed at 3 while catching up and 5 normally.
3. **Run more workers.** They can already share the same list safely, but the limit per app has to go up first, or they would have nothing extra to do.
4. **Add a separate queue**, last. It is one more thing for a small team to run and fix, so I would only add it when one database really can't cope.
