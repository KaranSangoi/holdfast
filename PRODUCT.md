# Product

## Who it's for

Riya is one of 3 engineers at a company with an online store. Her worst moment is when the store's server goes down and events are missed. Customers start complaining that they paid but no order was received. Then the nightmare starts: she has to go through the logs of every connected app to find which events are missing and what to reconcile.

## What she sees first

The biggest, boldest thing on the screen is whatever needs her attention. It is red and tells her what action to take. When she opens it, she gets the details: what went wrong and why it needs her.

While the store is still down but nothing is lost, the screen is amber. She can see what is down, so she can decide on the spot and let the decision makers know.

If nothing needs her but the store was down, she sees what was affected, when, and that everything is recovered. She can still click on it to check the details.

## What it fixes by itself, and what it asks about

Say a customer paid on Stripe while the store was down. Holdfast keeps that update and sends it when the store is back, so the order gets created without anyone clicking. If Holdfast itself was down for a short time, it also gets the missed updates back by itself. How long counts as "short" can be changed.

But it should never go ahead when there may be a duplicate, or when the store refuses an update. It holds those and notifies Riya instead.

## The extra: an outage report for each team

In a big company, customer support, marketing, ops and tech all need to know what happened after an outage, and each one needs something different. So the report has a version for each team. They can get on with their own work or messages without going back and forth, and nobody has to bug anyone else for updates.

## Where my time went

Most of my time went into understanding the problem. I have worked on many apps, WordPress and Shopify sites and ecommerce, but I had never really thought about companies that get orders 24/7. This was an eye opener: things get messy very quickly if events aren't logged and fully recovered. After that, it was brainstorming with AI and understanding the plan and architecture.

## What I left out, and why

- **Logins, team members and company accounts.** Each visitor gets a separate space, but there is no sign-in and no way to invite a team.
- **Billing and subscriptions.**
- **Real Stripe, Shopify and GitHub accounts.** Everything was tested with a test sender that signs messages the way they do. When Holdfast was down, it recovered missed updates from the test sender's list, not from Stripe's real one.
- **More event types and scenarios.** I tried orders, refunds, stock changes, address changes and code pushes, across the 7 failures I thought mattered most.

I wanted to prove the base idea with dummy data first. If it works, real accounts can be connected later. If it needs changes after discussion, we can make them without being tied to live APIs.

## What I'd do next

1. **Connect a staging store.** Use a staging version of the store with the real APIs in test mode, and run the same failures again.
2. **Act on feedback.** Anything that comes back from the review gets handled before I add new features.
3. **Ask Riya about the UI.** I'd ask what is missing, what she never uses, and whether it should stay this minimal.
