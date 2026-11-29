# Tandem — copy list

Every copy fragment, complete and in page order. Cite the ids in `source_ids`; numbers must be quoted verbatim.
This file is long: search it rather than reading it whole, e.g. `grep -n "words" research/copy.md` (one fragment per line: id, [kind], full text).
Elements (el:N) and sections (sec:N) follow the copy: rect_css is document CSS px; use them as camera `target`,
cursor or highlight targets (`node scripts/rect.mjs <film> --id el:N` prints the rect and a framing preview).

## page:0 https://tandem.example/ — Tandem — AI teammates that finish the work

- copy:0 [title] Tandem — AI teammates that finish the work
- copy:1 [h1] Meet your AI crew
- copy:2 [p] Hand it a task like you would a colleague. It returns with the work done.
- copy:3 [h2] Real results, not drafts
- copy:4 [h2] It works inside your tools
- copy:5 [p] Tandem signs in to the apps you already use and works around the clock.
- copy:6 [h2] Next time, it runs by itself
- copy:7 [p] Set it on a schedule: every night at 2:00 AM, when a new ticket lands, every Friday at 4:00 PM.
- copy:8 [li] Every night at 2:00 AM — triage the inbox and draft replies in my voice.
- copy:9 [li] When a new ticket lands in the help desk — work the support queue.
- copy:10 [li] Every Friday at 4:00 PM — file the expense report.
- copy:11 [h2] Give each teammate a job
- copy:12 [li] Sales Outbound · Talent Scout · Expense Manager · Bug Triage · Chief of Staff
- copy:13 [h2] Tandem for mobile
- copy:14 [p] Your crew, in your pocket. Sign off from anywhere.
- copy:15 [nav] Crew · Desktop · Routines · Team · App
- copy:16 [meta] AI teammates that finish the work while you do yours.
- copy:17 [ui_text] Inbox sorted · 52 threads · 36 drafts queued · 0 sent
- copy:18 [ui_text] Morning brief is ready · Drafted 36 replies · 4 profiles shortlisted
- copy:19 [ui_text] Report filed · 3 issues reproduced · Agenda drafted · Weekly report: inbox triaged, tickets closed, reports filed
- copy:20 [h3] 5 teammates ready to work
- copy:21 [p] Keep your crew free of busywork.
- copy:22 [p] You decide what matters. Tandem gives your team focus.
- copy:23 [p] Mail. Calendar. Money. Health. All in one place.
- copy:24 [h2] Three steps. Done.
- copy:25 [li] Pick a teammate · Connect your tools · Set the schedule
- copy:26 [h2] Hand-picked teammates for every job
- copy:27 [p] Ask your agent to install Tandem and connect your inbox.
- copy:28 [ui_text] Same thread as last quarter. I already had the context, so I answered without waiting on you.

## Elements

- el:0 page:0 input "Message your crew" · rect_css [520, 765, 620, 48] · form textarea
- el:1 page:0 button "Send" · rect_css [1105, 774, 30, 30] · form button[type=submit]
- el:2 page:0 card "Desktop: Sign in to the help desk" · rect_css [550, 210, 640, 380] · .task-card

## Images

Each image with the copy next to it on the page (the card or caption it sits in), so a shot can pair them.

- img:0 page:0 research:assets/mascot-a.png 512×512 illustration (transparent) · alt "crew mascot" · near none recorded
- img:1 page:0 research:assets/mascot-b.png 512×512 illustration (transparent) · alt "crew mascot" · near none recorded
- img:2 page:0 research:assets/mascot-c.png 512×512 illustration (transparent) · alt "crew mascot" · near none recorded

## Brand files

Logo candidates, best first (path · source · size · visible · contrast on light / dark):
- research:brand/logo.svg · header > a > svg
