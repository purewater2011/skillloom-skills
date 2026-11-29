# Media prompt templates (put jobs in storyboard.media; plan-media prices them)

Plate (one per chapter, mood-matched; 16:9; 2560×1440, 3840×2160 for 4K). Plates sit behind white titles and
glass cards, so ask for calm images with an empty centre and no busy detail:
```
Photorealistic wide landscape photograph, {scene}, {time_of_day} natural light, calm and spacious,
soft atmospheric haze, natural colors with a subtle {accent_name} undertone, large clean area in the
upper third for a title, no people, no text, no logos, no watermark, 16:9, ultra detailed, high dynamic range.
```
Scenes: salt flats with a single bare tree (calm) · turquoise river through white salt crust (flow) ·
glacier lagoon (reliability) · white sand beach (anywhere) · limestone sea cliffs (teams) ·
waterfall canyon (scale) · desert night with a lone tree (24/7).

B-roll (5 s):
```
5-second cinematic shot, {subject} {action}, {setting}, shallow depth of field, slow push-in camera,
soft practical lighting, photorealistic, natural skin tones, no readable text on screens, no logos, 16:9.
```

Characters (only if research has no usable illustrations):
```
A set of {n} cute 3D clay-style mascot characters, rounded blob shapes with simple dot eyes,
colors from this palette: {palette}, soft studio lighting, consistent style, each on a transparent background.
```

Music (`music.source: "generated"`, length = estimate × 1.1 + 6 s, set by plan-media). Providers that take a length and
a tempo (ElevenLabs, FAL):
```
Instrumental modern product-launch music, {mood}, warm synth pads, a soft piano motif, light electronic
percussion, steady 4/4 at {bpm} BPM with a clear kick on every beat, a gentle build every 8 bars,
no vocals, no drops, ending on a resolved chord at {seconds} seconds.
```

Never ask for real people's likeness, brand logos or readable text.
