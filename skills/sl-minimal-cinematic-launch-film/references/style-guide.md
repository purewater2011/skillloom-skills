# Style guide (summary; numbers in spec/tokens.default.json)

- Canvas: porcelain #F5F5F5 (warm #F4F1E9) with a 2px/24px 5% dot grid; dark radial #131319 → #080A0C
  for cold open and dividers.
- Type: Inter (CJK: Noto Sans SC at 0.92×). Statement 90px / 1.2, intro 120px, hero 480px,
  divider 148px on a 200px pitch, OMT 440 → 144px, plate title 146px, captions 104px at x=153.
- Colour: ink #242424; words appear grey #BDBDBD then go ink; accent words go grey → accent directly.
  Accent on porcelain is darkened in OKLCH only if large text would fall below 3:1; on dark it is
  lifted to OKLCH L ≥ 0.70. Divider list d0..d2: #FCFCFC / #747474 / #3C3C44; rows three or more away
  from the focus would cross the frame edge, so they stay transparent (#2C2C2C at zero alpha).
- Motion: words every 0.125 s (opacity, 12px rise, 6px blur, colour, 0.3 s) while the line stays
  centred; hero punch 1.15→1 in 0.15 s, shrink 0.35 s expo.inOut; divider roll 0.25 s/row (≤ 0.5 s)
  power3.out; plates drift 1.00→1.06 linear; cards rise 40px + unblur 0.4 s, 0.15 s apart;
  camera moves in (cx, cy, log S); cursor clicks shrink to 0.86 with a ring.
- Glass cards: white 72% + backdrop blur 24px, radius 28, soft shadow, text #1C1C24.
- Determinism: one paused GSAP timeline, fromTo only, no callbacks, no clocks, seeded randomness,
  local subset fonts, layout fixed at build time.
