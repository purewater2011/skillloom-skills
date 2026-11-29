# QA checklist (look at qa/sheet-layout.png and the --every sheets every round; max 3 rounds)

`qa.mjs --stage layout --every 1` and `--stage final --every 1` add whole-film sheets (one frame per second,
20 per sheet): use them for entrances, holds and camera moves. Checked automatically (errors): text size, safe
area, contrast, overlapping lines (by glyph ink), every word rendered at its measured width with its spaces,
logos (contrast < 3:1 is an error, < 4.5:1 or a mark under 56 px a warning), montage images covering the frame,
every ui_shot camera hold judged like validate judges its key (one shared geometry: text lines, cards, fields, buttons,
images cut by the frame edge or flush with it; a strip of background beside a screenshot that does not fill the frame;
for targets, other sections taking 25%+ of the frame, a target lost small or off-centre — warnings), montage sides,
typed text staying in its field and the frame, badges in the frame, annotations running through letters (a circle
through any word, a strike or squiggle through a word it does not mark), the subject's composition (rebuilt UI and
cards: cut text is an error; filling under 15% of the safe area — cards under 30% of the area under their title,
list rows using under 70% of their card's width — or sitting off-centre is a warning), centred lines sitting
centred on their ink, end card decor showing 70%+ of itself and its tagline / address at 44 / 32 px or more, the
phone's camera never over the screenshot; in the MP4: duration, spec, black frames, cut precision, loudness, an end
card frozen for 4 s or more.

The sheets label every frame on a strip under it (the frame's own edges stay visible). Full-size frames of the layout
stage are kept in `qa/frames/<NN>-<shot>-<k>.png` (NN = shot index, k = 0 when the shot has settled, 1 mid-hold): open
those to judge an edge at full resolution.

- [ ] The one-sentence message is obvious from the statements alone.
- [ ] No two shots of the same type in a row (dividers excepted); the film has at least one ui_shot.
- [ ] No empty-looking shot (blank screenshot region, camera pushed into white space).
- [ ] No line wraps awkwardly or crowds the edges; nothing important under the 96px safe margin.
- [ ] Accent words are the point of each line, and visible (not on a busy plate region).
- [ ] UI shots are sharp: camera scale ≤ ~2.2× on @2x screenshots (4K needs DPR ≥ 2 sources), and frame what the
      line talks about (`scripts/rect.mjs` previews a target before you build).
- [ ] Logos show on the dark cold open and the porcelain end card (a light version for the cold open via
      `cold_open.logo` when the brand logo is dark); stat bars match their numbers.
- [ ] The accent colour is the brand's (compare with the site's fold screenshot), and the product name is right.
- [ ] Typed text (type_text on a static screenshot) does not contradict what the screenshot shows next to it, and looks
      typed there (the field's own size, inside the field).
- [ ] No screenshot shot shows a sliver of background at its sides, half a card at an edge, or much of the next
      section or the footer (the sheets show the whole frame; validate / QA name the shot).
- [ ] Every number on screen is quoted from the site (validate errors otherwise).
- [ ] Plates: offline gradient is fine; generated plates have a calm upper third for titles.
- [ ] Beat warnings: "phase may be ambiguous" → ask the user to listen to the first cuts.
- [ ] End card holds; tagline readable; decor whole stickers, not fragments of screenshots; Concept edit badge present
      for third-party products.
- [ ] qa --stage final: 0 errors (duration, spec, black frames, cut precision, loudness).
