# Story grammar (read before writing storyboard.json)

## Shape of the film

```
cold_open (dark, logo + name; ends on the first beat ≥ 1.6 s — never set its beats)
→ [optional] 1–2 hook statements: the problem, in the source's own words
→ intro_line "Introducing <Product>" (3 beats)
→ hero_word "Meet" → "Meet <what it is>" (4–6 beats)
→ 3–5 chapters, each: divider "<lead> <word>" (lead "New" by default, any short word such as "Your";
     3–4 beats) + 2–4 shots, evidence first:
     ui_shot / plate_cards / montage / device_on_plate / icon_statement / plate_title / broll_caption,
     then a statement to land the point
→ [optional] omt (4–8) → divider of the is_surprise chapter → pill_burst / proof shots
→ closing statement(s) (may carry annotations)
→ end_card (12–48 beats; with music the build nudges it −3…+7 beats onto an 8-beat phrase, never below 12,
  and prints the change; without music it plays exactly as written)
```

14–26 shots. Default length 80 s; `--production` accepts 45–90 s, and up to 120 s only when the user explicitly
asked for a longer film (`meta.long_form: true`; validate the MP4 with `--max-seconds 120` then).
At 120 BPM one beat = 0.5 s; at 112 BPM ≈ 0.54 s; at 128 BPM ≈ 0.47 s. Worked example: `examples/ordinly/storyboard.json`.

| Shot | Beats |
|---|---|
| divider | 3–4 |
| statement | 4–8 |
| hero_word | 4–6 |
| omt | 4–8 |
| plate_title | 4 |
| plate_cards | 8–13 |
| broll_caption | 8–10 (≤ clip length) |
| ui_shot | 8–36 (13–33 typical) |
| pill_burst | 8 |
| device_on_plate | 8–10 |
| montage | items 1–6 each, sum = shot beats |
| end_card | 12–48 (with music: −3…+7 onto a phrase, see above) |

## Choosing what to say

- Pillars come only from the site (or the written brief): hero / h2 headlines, feature sections, pricing or platform facts.
  Pick 3–5 that a viewer can see proven on screen (a UI shot, a card, a screenshot montage).
- The surprise chapter (`is_surprise: true`, last) is real but not covered earlier: a free tier,
  a mobile app, an integration, a new platform. No surprise on the site → no omt.
- Write one sentence first: "This film shows that <product> <does X> for <who>." Every chapter serves it.
- `divider_list`: the order of words shown in the rolling list — usually the site's nav or feature
  order; every chapter word must be in it (≤ 12 latin chars / 2–4 CJK chars).

## Writing lines

- 2–7 words (Chinese 4–14 characters), concrete nouns, active verbs, no adjective piles.
- Prefer the source's own phrasing; shorten, don't paraphrase into new claims.
- statement lines ≤ 32 latin chars (CJK counts 2); captions ≤ 18. Split long ideas over 2–3 lines.
- `accent`: the 1–3 words that carry the point; must be an exact substring of the line — exactly those characters are
  coloured (in CJK too: 「图片工作台」 colours 图片工作台, never the 与 the line's word split put in front of it).
- Annotations (strike / circle / squiggle / superscript) at most 2–3 per film, mostly in the closing.

## Provenance (validate enforces it)

- Every on-screen text carrier needs `source_ids` (copy:N / el:N / img:N / page:N), including
  rebuilt UI data (`ui_shot.source.source_ids`), typed text (`overlays[].source_ids`) and cards.
- Purely illustrative UI chrome (a window title, an input placeholder) may use `concept: true`
  instead — and then must not contain a single digit.
- Numbers must appear verbatim in the copy you cite ("40,000" ≠ "40k"). Missing → error.
- Style phrases need no source but must match the whitelist exactly: Introducing, Meet, New,
  One More Thing, Introducing {product}, 全新, 认识, 隆重介绍, 还有一件事 (`style_word: true`).
- Not the user's own product → `meta.concept_edit: true`.

## Evidence shots

- `ui_shot` with `source.kind: "screenshot"`: use research screens (`research:screens/...`). Frame with
  `camera: [{ "at_beat": 0, "target": "el:N" }]` (also `copy:N`, `sec:N`, or a list framed together) instead of
  measuring pixels; `node scripts/rect.mjs <film> --text "..."` prints the key and a framing preview. Hand-written
  `rect`s are in that screenshot's device px: x_px = (rect_css.x − offset_css.x) × dpr (desktop @2x = 2880 wide;
  section crops start at their offset_css). A rect is shown at S = min(1600/w, 900/h), centred: the frame shows
  1920/S × 1080/S px around the rect's centre (1.2 × a 16:9 rect). Its edges must fall between lines of text and
  between boxes (cards, fields, buttons, images), and the screenshot fills the frame or floats whole in it (no strip
  of background beside it): targets are framed that way automatically, a hand-written rect that breaks a rule is a
  validate error with a rect that does not — QA judges the rendered frames with the same rules. For a wide shot of a
  section, frame the page's full screenshot with `target: "sec:N"` when the section is about 16:9 or taller; a wide,
  short section shows its neighbours there (validate warns) — use its own crop `p0-sec<N>@2x.png` with
  `frame: "none"`. Cursor, highlight and type_text `target`s resolve the same way.
- Typing on a static screenshot (`type_text`) must not contradict the picture: a search typed into a results page
  that still shows the old count ("319 results") reads as a bug. If the screenshot cannot match what is typed, do
  not type — or mark the overlay `concept: true` and keep it clearly illustrative.
- The site's own showcase images (product shots, sample outputs) may be used in montage and pill_burst; images that
  carry another company's logo or brand may not. End card `decor` is for transparent stickers and illustrations
  (mascots, cut-outs): an opaque screenshot or photo there is laid flat in a corner and validate warns.
- `source.kind: "rebuilt"` (the only option when the source is a brief): a clean brand-tinted re-creation (chat, checklist, task_card, dashboard,
  agent_list, prompt_box) in 1920×1080 canvas px; component anchors in scene-catalog.md.
- `montage`: 2–4 section crops (`research:screens/p0-sec<N>@2x.png`) or site images (`research:images/imgN.jpg`)
  cut on the beat. Any aspect ratio works: every image covers the frame for its whole move. Pans are capped at
  150 px/s (a tall page shows a window of itself); text-heavy images read best with push_in.
- `plate_cards` `stat`: label, big value, text; bars only for values in one unit (from `bars` or a
  "Sales 12 · Talent 9" text), drawn in proportion. Never decorative.
