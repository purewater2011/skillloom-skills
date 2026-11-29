# Third-party notices

This skill bundles a few third-party files and installs its runtime dependencies from npm. Each keeps its own
license; the full texts of everything that ships inside this folder are in `references/licenses/`.

## Bundled in this folder

| What | Where | License | Full text |
|---|---|---|---|
| Inter (Latin subset of the variable font), © The Inter Project Authors | `engine/fonts/Inter-Latin.woff2` | SIL Open Font License 1.1 | `references/licenses/Inter-OFL-1.1.txt` (also `engine/fonts/OFL-Inter.txt`) |
| Noto Sans SC (GB2312 subset), © Adobe, Reserved Font Name "Source" | `engine/fonts/NotoSansSC-GB2312.woff2` | SIL Open Font License 1.1 | `references/licenses/NotoSansSC-OFL-1.1.txt` (also `engine/fonts/OFL-NotoSansSC.txt`) |
| Lucide icons inlined in the preview page, © Lucide Contributors, portions © Cole Bemis (Feather) | `preview/demo.html` | ISC (portions MIT) | `references/licenses/Lucide-ISC.txt` |
| Placeholder media for the example galleries (gradient plate, gradient clip, wireframe screenshots, mascots, logo) | `engine/builtin/placeholder/`, `examples/scene-gallery/research/`, `examples/scene-gallery-zh/research/` | Drawn for this skill from flat colours and gradients; no third-party material | none needed |

The fonts are subsets of the original fonts, distributed under the same license and under their original family
names; they may be used, embedded and redistributed with your films and projects, but not sold on their own.
Builds copy these fonts (or a smaller subset of them) into each film project, so the project folders you share
keep working offline.

## Installed from npm by `npm ci` (not redistributed here)

| Package | Version | License | Used for |
|---|---|---|---|
| hyperframes | 0.8.164 | Apache-2.0 | rendering the HTML composition to MP4 |
| gsap | 3.15.0 | GSAP Standard "No Charge" License (https://gsap.com/standard-license) | the animation timeline inside each film |
| playwright-core | 1.64.1 | Apache-2.0 | site research, text measurement, layout QA |
| ajv, ajv-formats | 8.20.0, 3.0.1 | MIT | storyboard and research schema validation |
| roughjs | 4.6.6 | MIT | hand-drawn annotation strokes |
| lucide-static | 0.460.0 | ISC | `builtin:icon/<name>` icons |

Their dependencies (listed in `package-lock.json`) carry their own licenses, which npm installs alongside them.
Rendered films contain pixels drawn with these fonts and icons, not the files themselves.
