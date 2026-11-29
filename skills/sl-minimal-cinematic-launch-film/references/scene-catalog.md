# Scene catalog (15 types)

Common shot fields: `id`, `type`, `beats` (not for cold_open), `chapter`, `transition_in`
(`cut` default · `crossfade` 6-frame dissolve · `continue` keep the porcelain background), `notes`.
`at_beat` values are shot-relative and may be fractional; they follow the actual beat positions.
Text objects: `{ text, accent?: [substr], source_ids | style_word }`. `accent` colours exactly that substring (its first
occurrence), also when it starts or ends inside a word the line is split into. Centred lines are centred on what they
draw: a full-width 「，」「。」 at a line's end (「 （ at its start) keeps half its box empty and does not count.

| type | required fields | notes |
|---|---|---|
| cold_open | — (`name`, `logo` optional) | dark; logo flips in, name grey→white |
| intro_line | `line` | 120px, word reveal; logo token before the product name (`with_logo`) |
| hero_word | `word`, `then` | `then.text` must start with `word`; 480px punch then shrink into the sentence |
| statement | `lines` (1–3) | 90px (`size: "large"` 144px); `inline_image` + `inline_image_after`; `annotations` (strike / circle / squiggle / superscript; a `circle` target needs a space or the line's edge on both sides — circle whole words; CJK lines have no spaces: use squiggle) |
| divider | `chapter` | `lead` default "New" (中文用「全新」), at most 8 characters; list from `divider_list` |
| ui_shot | `source` | see below; `background`: porcelain / brand_gradient / dark |
| plate_title | `plate`, `title` | 146px white title over a drifting plate |
| plate_cards | `plate`, `title`, `layout`, `cards` | layouts: pair_flow (2 cards, `swaps` ≤ 3 at `at_beat`), list (≤ 6 rows), stat (label / value / text / bars, see below), checklist (ticks one per beat); the cards scale to fill the area under the title (see below) |
| broll_caption | `clip`, `lines` (1–2) | line 2 in accent (its lightness set to read at 3:1 over the clip), +1 beat |
| icon_statement | `icons`, `line` | `builtin:icon/<lucide-name>` or images (see Asset references); the focus (raised white tile) follows the line: with one phrase per icon ("IDE plugins. CLI tools. Scripts." with 3 icons — phrases end at `. , ; : ! ? ·`) the phrases reveal one beat apart and the focus moves with them, otherwise it steps along the row; `focus_index: n` pins it, `focus_index: [i, j, …]` names the icon per phrase |
| device_on_plate | `plate`, `screen`, `lines` | a generic phone (a small punch-hole camera in a status bar, no notch) with a mobile screenshot (`research:screens/p0-mobile-fold@3x.png`); the screenshot starts under the status bar, so the page's own header and product name are never covered; `scroll` (default `true`) scrolls it slowly up inside the screen, `false` holds its top |
| montage | `items` [{image, beats, camera}] | any image (screens, section crops, `research:images/imgN.*`); camera: push_in / pan_down / pan_right / still; every image covers the whole frame for its whole move, whatever its aspect ratio. Pans never run faster than 150 px/s, so a tall page shows a window of itself (validate says how much); pan_right keeps a research screenshot's text in frame and travels at most 96 px over other images (text near their edge stays in) — with no room it becomes a slow push; for text-heavy images prefer push_in |
| pill_burst | `steps` (1–3), `burst` (3–24 images), `source_ids` | steps change every beat; burst uses research images (transparent illustrations/avatars), each resting with at least 70% of itself in the frame |
| omt | — | `words` = ["One","More Thing"] (or ["还有","一件事"]); directly before the surprise divider |
| end_card | `beats` 12–48 | `decor`: transparent stickers or illustrations (research `images/` marked transparent or illustration, mascots, your own cut-outs) float near the corners, each with at least 70% of itself inside the frame; an opaque picture (a screenshot, a photo) is laid flat and whole in a corner and validate warns — show those in montage or pill_burst instead; wordmark (120 px) + tagline (52 px, never below 44) from `brand` (the tagline's `accent` in the brand colour) + `url` (36 px, never below 32; default: the domain of `meta.source_url`; any domain or URL — a fact, needs no source; `false` hides it); after it lands the card keeps a slow push-in to the cut; with music the build may nudge it −3…+7 beats onto a phrase (printed) |

## How much text fits

Every line is measured with the bundled fonts at `validate --stage plan` already, exactly as the build sets it. A line
a little too wide shrinks (its whole group — all lines of a statement, all cards of a plate — at once) down to the
smallest size below; validate prints `set at …px instead of …`. Wider than that is an error that names the shot and
says roughly how many characters fit. Typical English text / Chinese (CJK characters) that fits:

| text | normal size | fits (normal → smallest size) |
|---|---|---|
| statement line (≤ 32 units is the style rule) | 90 px | 43 → 54 · CJK 20 → 26 |
| statement line, `size: "large"` | 144 px | 27 → 34 · CJK 13 → 16 |
| hero_word `then` | 90 px | 42 → 59 · CJK 20 → 28 |
| intro_line | 120 px | 32 → 43 · CJK 15 → 20 |
| icon_statement line | 56 px | 68 → 86 · CJK 33 → 41 |
| plate_title title (one line, or two) | 146 px | 51 → 68 on two lines · CJK 25 → 33 |
| plate_cards title (one line, or two) | 96 px | 78 → 104 on two lines · CJK 38 → 50 |
| pair_flow card text (up to two lines) | 44 px | 43 → 54 · CJK 21 → 27 |
| list row / checklist row | 44 px | 30 → 38 / 34 → 43 · CJK 15 → 19 / 17 → 21 |
| stat label | 34 px | 49 → 61 · CJK 24 → 30 |
| broll_caption line / device_on_plate line | 104 px | 35 → 44 / 16 → 20 · CJK 17 → 21 / 8 → 9 |
| pill_burst step | 96 px | 36 → 48 · CJK 18 → 24 |
| end card wordmark / tagline / address | 120 / 52 / 36 px | 29 → 49 / 78 → 92 · CJK 36 → 39 / 96 → 108 |
| cold_open name | 64 px | 58 → 77 |

Wide letters (W, M, capitals) fit fewer; validate's measurement is what counts.

## ui_shot

```json
"source": { "kind": "screenshot", "image": "research:screens/p0-desktop-fold@2x.png", "frame": "window|browser|none" }
                         // window (default): a rounded app window with a 30 px title bar and three dots; browser: a
                         // 44 px bar with the dots and the site's address in a field; none: the bare screenshot with
                         // rounded corners and a soft shadow (best for section crops) — px are CSS px × the screenshot's dpr
"source": { "kind": "rebuilt", "component": "chat", "data": {...}, "source_ids": ["copy:12"] }
"camera": [ { "at_beat": 0, "rect": [x,y,w,h] }, { "at_beat": 4, "rect": [...], "duration_beats": 2, "ease": "sine.inOut" } ]
"cursor": [ { "at_beat": 5, "target": "el:3" | "rect:x,y,w,h", "click": true } ]
"overlays": [ { "kind": "type_text", "at_beat": 6, "target": "el:0" | "rect": [...], "text": "...", "source_ids": [...], "cover": "#FFFFFF" },
              { "kind": "highlight", "at_beat": 8, "target": "el:2" },
              { "kind": "badge", "at_beat": 9, "rect": [...], "text": "...", "source_ids": [...] } ]
```

- Camera keys: `{ at_beat, rect }` or `{ at_beat, target, pad? }`; `at_beat` = when the move **starts**,
  `duration_beats` (default 2) how long it takes.
- What a key shows: the rect is drawn at scale S = min(1600/w, 900/h), centred, so the frame covers the source
  region of **1920/S × 1080/S** around the rect's centre — for a 16:9 rect that is **1.2 × the rect** (a 10% margin on
  every side); a narrower or taller rect shows more along its long axis. Size rects by what the frame will show.
- Every key is a frame the camera rests on, and validate judges it exactly as QA judges the rendered frame (same
  function, same tolerances — a rect validate suggests passes QA):
  - its edges fall **between** lines of text and between boxes: no text line, and no card, field, button, image or
    the page's header / footer bar, cut in half or ending flush with the edge (a box larger than the frame — a panel
    the camera looks into — is fine; so is the screenshot's own edge, where the page simply continues);
  - the screenshot **fills** the frame, or its window **floats whole** in it with at least 32 px around: a strip of
    background beside a screenshot that runs past the frame (a region a little wider than the screenshot) is an error;
  - for a `target` key: other parts of the page (another section, the page footer) under 25% of the frame, and the
    target not lost small (< 15% of the safe area) or pushed off-centre — warnings.
  `target` keys are fitted automatically (moved, grown up to 3× or zoomed to fill), and validate prints a rect for a
  hand-written one that breaks a rule.
- Wide shots of a page section: a section about as tall as 16:9 of its width, or taller, frames well on the page's
  full screenshot (`p0-desktop-full-0@2x.png`) with `target: "sec:N"`; a wide, short section framed there shows its
  neighbours (the section above, a dark footer) — validate warns and names the section's own crop
  (`research:screens/p0-sec<N>@2x.png`, best with `frame: "none"`), which floats whole on the background.
- Screenshot coordinates are the screenshot's own pixels: x_px = (rect_css.x − offset_css.x) × dpr, same for y
  (rect_css and offset_css from research.json; section crops and full-page segments start at their offset).
  Rebuilt coordinates are the 1920×1080 canvas.
- `target` (screenshot sources): `el:N`, `copy:N`, `sec:N` or a list of them on the screenshot's page; the build
  converts them, adds `pad` CSS px (default 24), never zooms past S = 2 and keeps the rect inside the screenshot.
  `node scripts/rect.mjs <film> --id el:N | --text "…" | --selector "…"` prints the rect, the key and a framing
  preview (`qa/frame-<id>.png`: the screenshot with target / camera rect / framed region, and the camera view).
- `type_text` types into its field as the page would: at the field's own font size (research `font_px` of the target
  `el:N`), at most 1.25× it, starting at the field's padding — the top line of a multi-line field (a textarea), the
  middle of a one-line one; without research's size, at 0.42 × one line of the field. The line must fit the field's
  width: a little too long shrinks (to 0.8×), longer is a validate error (shorten it). QA checks that typed text stays
  in its field and badges in the frame.
- Overlay and cursor `target`s take the same ids (or `rect:x,y,w,h`). `highlight` leaves a little air by default —
  about 8 px of the 1080p frame at the camera scale of that moment, less on any side where research knows a
  neighbouring line or element — so the outline neither bites the target's first and last letters nor runs over the
  next line; `expand: <px>` (rect units) sets the gap on every side, `expand: 0` hugs the target.
- Rebuilt component data and anchors (canvas px; window at 160,90,1600,900):
  - chat `{title, sidebar:[{name,preview,color}], messages:[{from:"user"|"agent", name?, text, status?}], input_placeholder}` — input box (620,880,1120,80)
  - checklist `{title?, items:[{text, done_at_beat}]}` — a block centred in the window, scaled to its row count;
    validate prints its rects (`checklist rects (canvas px): block […], title […], row 0 […]`) for camera / cursor
    / highlight
  - task_card `{title, subtitle, status_label, image?}`
  - dashboard `{title, bars:number[], rows:string[]}` — run button (1380,300,160,48)
  - agent_list `{title?, agents:[{name, icon}]}` — `icon`: `builtin:icon/<lucide-name>` (e.g. `builtin:icon/bot`)
    or an image ref (`research:images/img3.png`, `research:brand/logo0.svg`, `user:/abs/path.png`); like checklist a
    centred block, rects printed by validate. To push in on the list, frame its block rect (×1.2 is what shows).
  - prompt_box `{label, text}` — input box (420,520,1080,80)

## plate_cards: cards

Each layout draws these card fields (anything else that is set is reported by validate as "set but not used"):

| layout | per card |
|---|---|
| pair_flow | left card: `icon` + `text`; right card: `dot` + `text`; two cards per set, `swaps` change both |
| list | `icon` (else a `dot`) + `text`, one line per row |
| checklist | check + `icon`? + `text`, one line per row |
| stat | `cards[0]` only: `icon`? + `label`, `value`, `text`, `bars` |

```json
"layout": "pair_flow",
"cards": [{ "text": "Brief", "icon": "builtin:icon/file-text", "source_ids": ["copy:3"] },
          { "text": "Plan", "dot": "#0E7C66", "source_ids": ["copy:3"] }],
"swaps": [{ "at_beat": 3, "cards": [{ "text": "Review", "icon": "builtin:icon/eye", "source_ids": ["copy:3"] },
                                     { "text": "Ship", "source_ids": ["copy:3"] }] }]
```

The cards are laid out at a base size and then scaled to fill the area between the title and the bottom of the safe
area (up to 1.2× for pair_flow, 1.3× stat, 1.6× list and checklist; smaller when six rows would not fit): a short
list never floats in the middle of an empty plate. A list or checklist card is as wide as its longest row (plus its
padding), so short rows never leave half of a wide card empty (QA warns when rows use under 70% of a card's width).

## plate_cards: stat

```json
"layout": "stat",
"cards": [{ "label": "Teammates", "value": "40", "text": "Sales 12 · Talent 9 · Bugs 4 · Staff 15", "source_ids": ["copy:12", "copy:40"] }]
```

`label` (small, above), `value` (150px, in the brand hue at the lightness that reads at 3:1 on the glass card over its
plate — QA warns where the rendered frame still does not), `text` (one or two lines). Bars are drawn only when they mean
something: from `bars: [{ "label": "Sales", "value": "12" }, …]` (2–6, numbers quoted from `source_ids`) or, without
`bars`, from a `text` that is a list of "<label> <number>" items (then the labelled bars replace the text line).
All values must be numbers in one unit (`103`, `45%`, `$12`, `1.2k`); lengths are proportional to them. Anything
else draws no bars, and the build says so.

## Asset references

| Prefix | Where the file is | Examples | Used by |
|---|---|---|---|
| `research:` | `<film>/research/` — as listed in research.json | `research:screens/p0-desktop-fold@2x.png`, `research:screens/p0-sec3@2x.png`, `research:images/img12.jpg`, `research:brand/logo0.svg` | logos, screenshots, montage, device screens, icons, burst, decor, inline images |
| `media:` | `<film>/media/` — generated or user-provided media, the `out` of a `media[]` job | `media:plates/board.png`, `media:broll/night.mp4`, `media:music.flac` | plates, b-roll, music |
| `builtin:icon/` | the bundled Lucide icon set (lower-case names from lucide.dev/icons) | `builtin:icon/bot`, `builtin:icon/calendar` | `icons`, `cards[].icon`, agent_list `icon` |
| `builtin:placeholder/` | engine placeholders | `builtin:placeholder/plate.png`, `builtin:placeholder/broll.mp4` | plates, b-roll |
| `user:` | the user's own file, absolute path | `user:/path/to/screen.png` | any |

Research folders: `screens/` (page screenshots `p<N>-desktop-fold@2x.png`, `p<N>-desktop-full-<k>@2x.png`,
`p<N>-mobile-fold@3x.png`, section crops `p<N>-sec<M>@2x.png`), `images/` (site images `img<N>.png|jpg|webp|svg`;
there is no `img/` folder), `brand/` (logo candidates `logo<N>.*`, best first in research.summary.md). Montage and
pill_burst take site images directly (`research:images/imgN.*`). Icons are `builtin:icon/<name>` or any image ref.
