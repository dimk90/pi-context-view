
# Backlog

- [ ] **Check the OpenAI token rates on more sessions**:
  - Only two sessions were available when the [rates](architecture/estimation.md#rates) were fitted.
  - Compare the estimate with reported usage, and adjust the Dense rate if needed.

- [ ] **Collapse/Expand groups in Injection view**:
  - Show max 4 items.
  - Collapse group automatically if it contains more than 4 items.
  - When collapse still show 3 items + one '...'.
  - Show "Use <-/-> to Collapse/Expand" (accent color) in addition to ... when corresponding group (or item inside group) is selected.
  - When Search/Filter should active it should show everything expanded.
  - No need to extra hotkey in hotkey bar.

- [ ] **Cache Pi Web card props**:
  - `props()` in `src/ui/web-card.ts` runs on every render without its own cache.
  - `UsageWebCard.stream()` wraps each entry's full content with `entryLines()` and then keeps only 10 lines. The `cachedLines` cache holds one entry only.
  - `pageStart()` repeats `stream()` from the first page on every Back from an entry.
  - A category with many large tool outputs can make the card slow. Cache the stream page per `(row, start)`, or cache the first lines of each entry.

- [ ] **Fix the Pi Web card privacy wording**:
  - `doc/architecture/privacy.md` says the props "go to Pi Web's page in this process". They reach the browser over HTTP, possibly on another machine (for example, through an SSH tunnel).
  - Describe it as it is: the exposure is the same as Pi Web's panel of TUI lines, so it is not a new risk.

- [ ] **Move the Pi Web claim out of `src/index.ts`**:
  - `index.ts` now has the `claimWebCard` closure and the `showInjections` wrapper, which is more than wiring.
  - Add a helper in `src/ui/web-card.ts` (for example `webCardOpener(pi)`) that returns the `onOpen` hook for each view, so `index.ts` only passes it on.

- [ ] **Measure OpenRouter reasoning replay**:
  - OpenAI Completions messages count visible thinking only, so encrypted reasoning that OpenRouter replays in `reasoning_details` is not counted. See `doc/THINKING.md`.
  - Measure first: send the same history twice, with and without `reasoning_details`, to an Anthropic keep-all model with caching off, and compare `prompt_tokens` with `usage.reasoning`.
  - Use Pi 1.8.0 or later, because older versions replayed broken details.
  - If they match, count `usage.reasoning` for messages whose details all have `format: "anthropic-claude-v1"`. Keep other formats visible-only until they are measured too.
  - Record the measurements in `doc/THINKING.md`.

- [ ] **Measure Copilot `reasoning_opaque` replay**:
  - Copilot Completions messages (Gemini, Kimi) count visible thinking only, so the replayed `reasoning_opaque` is not counted. See `doc/THINKING.md`.
  - Measure first: send the same history twice, with and without `reasoning_opaque`, and compare `prompt_tokens` with `usage.reasoning` and the opaque length.
  - Only the latest opaque value per message is replayed, so `usage.reasoning` may cover more reasoning than the replay holds.
  - Record the measurements in `doc/THINKING.md`.
