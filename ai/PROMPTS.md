# How I worked with AI

Spelling is as I typed it. The chat is in [sessions/claude-app-chat.md](sessions/claude-app-chat.md).

## The prompt that shaped the architecture most

> so you say we create an app but what if its server goes down? thats loop of continous issues

Until then the plan only covered the store going down. This made us face our own app going down too. The answer became comparing lists with the sender by ID, which is also how Holdfast knows what never arrived.

## A time the AI was wrong

> i made my store down - sent 10 paid orders - above notification bar just change to yellow about store s down - i turned store back to working - but no such notificatons came up - it showed old all 7 passed thing and also test updates below didnt create 10 paid orders or anything!

All its automatic tests had passed, so it said the work was done. I noticed by using it by hand like Riya would. The orders were recovered, but the screen never said so. Later I also sent a screenshot where one place said 16 recovered and another said 125. After that, one outage was counted the same way everywhere.

## A prompt that failed, and how I rewrote it

First: `try new version of design then`

I said I wanted a change, but not from what perspective. So the AI only moved the UI components to different places. It didn't rethink the whole UI. Then:

> I want you to go to web and research about such UI states and compoentns out there and what we can use instead of just AI slop

And when it was still too much text:

> still looks like monolouge - we need to use appropriate color codes for urgency priority and reading when everything is normal.

This time I said what the screen should do for Riya: show urgency, show priority, and be easy to read when everything is normal. That changed the whole UI, not just where things sit.

## A decision I made against the AI's suggestion

> ok, understood - i think reconcilation every 5 mins is not needed and costly?

The plan was to compare lists every 5 minutes. I changed it to once a day and after every outage. I also stopped it from showing form mistakes as problems, because the store's own form already catches those:

> what if server was down and events were missed? why are you taking frontend or code errors again and again?

## Rules files, skills and agents

No rules file and no separate agents for this project. My Claude account has a standing instruction to explain things and go one step at a time, because I skip parts of long answers. I explained each architecture decision back in my own words before it went into the documents, and the AI corrected me where I was wrong.

## Tools and models

- Claude app, one long chat, with Claude Opus 5.6. It wrote the code. I directed, tested and decided.
- GitHub for the code, Railway for hosting.

## Paxel

I did not use it. It reads sessions from coding tools such as Claude Code and Cursor, and this project was built in the Claude app chat.
