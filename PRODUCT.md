# Product

## Riya's real problem

Riya is one of 3 engineers at a company with an online store. When the store's server goes down, events are missed, and she hears about it from customers who paid but got no order. Then the nightmare starts: she has to go through the logs of every connected app to find what is missing and what to reconcile.

**The most important thing she needs to do** is find out if anything needs her, and act on it. So the biggest, boldest thing on the screen is whatever needs her attention, in red, with the action to take. If nothing needs her but the store was down, she sees what was affected, when, and that everything is recovered.

## How people solve this today, and what I do differently

| Today | Good at | What Riya still doesn't get |
| --- | --- | --- |
| Stripe's own retries | Tries again for up to 3 days | Shopify stops after 4 hours and GitHub doesn't retry at all, so she has three different places to check |
| Hookdeck, Svix, Convoy | Saving, retrying, sending again | They talk about events and endpoints, not customers and orders. They mostly know only what reached them |
| A home-made queue and a nightly check | Cheap, full control | She has to build it and look after it |

I read their public pages. I have not used them in a live store. What I do differently:

- **It speaks in customers and orders.** "Ananya Menon, paid order #98671", not an event code.
- **It also finds what never arrived**, by comparing lists by ID.
- **It fixes what is certain and asks about what isn't.** Updates kept while the store was down are sent by themselves. A possible double payment, or an order someone may have typed in by hand, is held for Riya.

## The extra: an outage report for each team

After an outage, customer support, marketing, ops and tech all ask Riya what happened, and each one needs something different. So the report has a version for each team. They can get on with their work without going back and forth, and nobody has to bug anyone for updates.

## Ideas I rejected

- **An AI-led product.** This was my first idea. But whether a paid order exists must be exactly right every time, so the core is a strong rule-based check, with no AI. If AI agents run the store one day, this matters even more: an agent only knows what it is told, so what tells it must not guess.
- **Comparing lists every 5 minutes.** Not needed, and costly. Once a day and after every outage is enough.
- **Showing form mistakes** like a wrong pincode. The store's own form already catches those. They are not missing events.
- **Charts and graphics.** They looked nice and told Riya nothing.

## The look

I wanted it calm on a normal day and very clear on a bad one. Each colour has one meaning: red needs a person, amber is kept safe, blue is being sent, green is done.

The AI's first versions looked like any AI dashboard: chart-like graphics, then long text without structure. I removed them all and started again from research on how real products show these states. Then I kept pushing on one question: where exactly is the problem? That is why the screen shows sender → Holdfast → app, and which link is broken.

## What I left out

Logins, teams, billing, and real Stripe, Shopify and GitHub accounts. Everything was tested with a test sender that signs messages the way they do. I had never really thought about stores that get orders 24/7, so most of my time went into understanding the problem. I wanted to prove the base idea with made-up data before connecting anything live.

## What I'd build next

1. **A staging store with the real APIs** in test mode, running the same failures again. This includes reading Stripe's real list.
2. **An assistant for Riya.** It reads the same facts, explains them in plain words and suggests what to do first. It can press the same buttons, but only after she says yes.
3. **Watch Riya use it**, then ask what is missing and what she never touches.

**I'd know it worked if:**

- she hears about an outage from Holdfast, not from a customer
- she doesn't open a log to find a missing order
- no paid order is lost, and none is created twice
