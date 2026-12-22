# Media assets — AB Lab

Already captured and used in README: `docs/assets/ab-lab-overview-dark.png` (real OpenCode Desktop 2.6.6, dark theme; Overview tab).
Social banner captured: `docs/assets/ab-lab-social.png` (1280×640 PNG; text overlay on generated background; upload in GitHub Settings → Social preview).

These assets are for GitHub README, npm page and social previews. Screenshots/demo GIFs must be captured from the real plugin in OpenCode Desktop 2.6.6; do not generate fake UI screenshots with AI. Remove personal paths, project names, session titles, prompts, API keys and private data.

## Needed files

| File | Size / format | What to show |
|---|---|---|
| `docs/assets/ab-lab-overview-light.png` | 1280×800 PNG, light theme | Overview tab: next arm A/B, collection status, block progress, key Summary numbers, warnings, rating buttons. Use `ab-trial-v2` or another clean demo project; hide personal path/chat. |
| `docs/assets/ab-lab-result.png` | 1280×800 PNG | Result tab of the real lab smoke run: A=1/B=1 table, delta, models and warnings; shows honest «insufficient data» / quality-not-rated notes. |
| `docs/assets/ab-lab-settings.png` | optional 1280×800 PNG | Settings tab: tested plugin B, block tokens/tasks, start arm, managed config note. |
| `docs/assets/ab-lab-social.png` | 1280×640 PNG | Text-only banner: title «AB Lab», subtitle «A/B test OpenCode optimization plugins on your real projects», MIT / local-first. AI-generated typography/abstract background is fine; no fake UI. |
| `docs/assets/ab-lab-demo.gif` | 800 px wide, ≤ 6 MB, 12–18 s | Real capture: open panel → Overview → switch arm A↔B → show Result/delta/report button → show a small-sample warning. Use ScreenToGif/ShareX/OBS; no audio needed. |

## 45–60 s video script

1. 0–5 s — hook: «Does that context-pruning plugin actually save tokens on your work? Stop guessing.»
2. 5–15 s — open AB Lab in OpenCode Desktop: arm A (standard work) vs arm B (with tested plugin), block progress.
3. 15–30 s — show `opencode-dcp@2.0.6` active only in B (`activeTested`), and the report covering tokens, fresh tokens, steps, latency and cache hit.
4. 30–45 s — show honest limits: one task is only a smoke test; need 3–10 tasks per arm, quality ratings, warnings, no fake proof.
5. 45–60 s — install commands: `opencode plugin add opencode-ab-lab@0.3.5` and `npm install -g opencode-ab-lab@0.3.5`; MIT/unofficial; repo link.

Record 16:9 1080p/30 fps for GitHub/YouTube with English captions; for a vertical short re-record/reframe at 1080×1920 keeping the same 5 beats. For a README GIF silence audio and show the real panel; do not simulate results in motion graphics.
