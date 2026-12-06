
# Backlog

- [x] **Match view keys sent as escape sequences**:
  - The views compare raw input with plain letters: `n`/`N` in `src/ui/search.ts`, `q` in `injections-view.ts` and `usage-view.ts`, `j`/`k` in `src/ui/layout.ts`.
  - With the Kitty keyboard protocol or xterm `modifyOtherKeys`, these keys can arrive as escape sequences, so they do nothing. Shift+N (previous match) is the most likely case.
  - Pi 1.8.0 fixed the same bug in its own dialogs and `/tree` search ([#12727](https://github.com/earendil-works/pi/issues/12727)), and exports `decodePrintableKey()` from `pi-tui`.
  - Decide on the fix, for example compare with `decodePrintableKey(data) ?? data`, and add regression tests with CSI-u and `modifyOtherKeys` input.
  - Done with `matchesKey()` (`"q"`, `"j"`, `"k"`, `SEARCH_KEY`, `"n"`, `"shift+n"`), like the existing `c`, `z`, `p`, and `i` keys. Unlike `decodePrintableKey()`, it reads Shift+N without the shifted codepoint (`\x1b[110;2u`) and ignores Caps Lock and Num Lock.

- [x] Fix more than 100% context windows:
  - Discuss what to do.
  - Done: on overflow the map widens to the estimate, keeping its shape, and tints the cells past the window. An Overflow row follows Free Space. Reproduce with `scripts/demo/small-window-provider.ts`.
  - Since Pi 1.7.0, Pi's own estimate no longer counts `!!` output ([#12513](https://github.com/earendil-works/pi/issues/12513)). Usage already excluded it. Check whether the overflow still happens.

- [ ] **Collapse/Expand groups in Injection view**:
  - Show max 4 items.
  - Collapse group automatically if it contains more than 4 items.
  - When collapse still show 3 items + one '...'.
  - Show "Use <-/-> to Collapse/Expand" (accent color) in addition to ... when corresponding group (or item inside group) is selected.
  - When Search/Filter should active it should show everything expanded.
  - No need to extra hotkey in hotkey bar.

- [ ] **Measure OpenRouter reasoning replay**:
  - OpenAI Completions messages count visible thinking only, so encrypted reasoning that OpenRouter replays in `reasoning_details` is not counted. See `doc/THINKING.md`.
  - Measure first: send the same history twice, with and without `reasoning_details`, to an Anthropic keep-all model with caching off, and compare `prompt_tokens` with `usage.reasoning`.
  - Use Pi 1.8.0 or later, because older versions replayed broken details.
  - If they match, count `usage.reasoning` for messages whose details all have `format: "anthropic-claude-v1"`. Keep other formats visible-only until they are measured too.
  - Record the measurements in `doc/THINKING.md`.

- [x] **Recheck OpenRouter `reasoning_details` after Pi 1.8.0**:
  - Pi 1.8.0 no longer drops or merges Claude thinking signatures across `reasoning_details` entries over OpenRouter or Bifrost ([#9534](https://github.com/earendil-works/pi/issues/9534), [#12615](https://github.com/earendil-works/pi/issues/12615)).
  - Counting stays visible-only, so token numbers do not change.
  - Check that the `thinkingSignature` forms in `doc/THINKING.md` still match Pi 1.8.0, and update the "Checked against" version.
  - Plan the measurement in "Measure OpenRouter reasoning replay" against Pi 1.8.0 or later, because older versions replayed broken details.
  - Done: only stream merging changed. The stored forms, replay, and cross-model drop are the same as in Pi 1.7.0, so no code change.

- [ ] **Measure Copilot `reasoning_opaque` replay**:
  - Copilot Completions messages (Gemini, Kimi) count visible thinking only, so the replayed `reasoning_opaque` is not counted. See `doc/THINKING.md`.
  - Measure first: send the same history twice, with and without `reasoning_opaque`, and compare `prompt_tokens` with `usage.reasoning` and the opaque length.
  - Only the latest opaque value per message is replayed, so `usage.reasoning` may cover more reasoning than the replay holds.
  - Record the measurements in `doc/THINKING.md`.
