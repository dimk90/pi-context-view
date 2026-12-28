
# Backlog

- [ ] **Improve token estimates with character classes and model families** ([issue #26](https://github.com/dimk90/pi-context-view/issues/26)):
  - Problem: chars/4 is far too low for base64 and CJK text, and for all text on current Claude models. In the session from the issue, 86k tokens were reported and 33.2k estimated. In 42 Claude sessions, the estimate was about 38% too low.
  - Implement the character classes and model families from [estimation.md](architecture/estimation.md), which owns the rates, detection rules, measurements, and limits. Remove its "planned" status when done.
  - Pi's `estimateTokens()` cannot stay the base for message text, because the Other rate also changes. Count message text with the new rates and keep Pi's fixed size for images.
  - Pass the model family to both views: the next request's model for Usage, the captured request's model for Injections. Use Generic when the model is unknown.
  - Put the constants and one linear scan in a new `src/token-estimate.ts`. Use it in Usage and Injections, and remove the duplicate `textTokens()` from `src/usage.ts` and `src/measure.ts`.
  - `src/token-diff.ts` turns changed character counts into tokens. Give each word the rate of its class in the full text, and sum these instead of characters. Keep base + added - removed = request.
  - Two places split one estimate by character count: thinking blocks in `src/usage.ts` and extension shares in `src/system-prompt-rows.ts`. Make them use the same rates.
  - Update the chars/4 wording in `doc/THINKING.md` and `doc/architecture/measurement.md`, and "provider-independent" in `doc/architecture/views.md`, together with the code.
  - Test with generated text only, never with the user's session. Cover mixed text, run length limits, wrapped base64, long paths and path lists, separators, every model family, and equal totals in both views for the same model.
  - Before release, repeat the comparison with reported usage using the real code. Include more OpenAI sessions: only two were available.
  - Not included: Free Space still uses the estimate, not reported usage. Decide on that after this change.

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
