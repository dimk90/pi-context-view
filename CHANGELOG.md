# Changelog

## [0.11.1] - 29.12.2026

### Fixed
* `[command]` Keep emoji intact when shortening long command messages ([#27](https://github.com/dimk90/pi-context-view/pull/27) by @monlex13).


## [0.11.0] - 28.12.2026

Makes token estimates much closer to the usage reported by providers, with separate rates
for Claude, GPT, and other models, and for base64, CJK, and other kinds of text.

### New
* `[views]` Estimate tokens with separate rates for Claude, GPT, and other models.

### Fixed
* `[views]` Fix far too low token estimates for base64, CJK, and dense text ([#26](https://github.com/dimk90/pi-context-view/issues/26)).
* `[views]` Treat the Model section as Pi's own prompt text in token diffs.


## [0.10.0] - 10.12.2026

Adds Pi Web integration with both views drawn as an HTML card with clickable controls (thanks to @agegr).

### New
* `[views]` Draw both views in Pi Web as a card with the browser's own controls ([#25](https://github.com/dimk90/pi-context-view/pull/25) by @agegr).

### Changed
* `[views]` Treat Codemode and MCP Servers as Pi prompt sections in token diffs.


## [0.9.1] - 06.12.2026

### Changed
* `[usage]` Color the header usage like Pi's footer: warning above 70%, error above 90%.

### Fixed
* `[usage]` Fit content above the context window into the map and show it as Overflow.
* `[views]` Accept `q`, `j`/`k`, `/`, and `n`/`N` sent as Kitty or `modifyOtherKeys` sequences.


## [0.9.0] - 27.11.2026

Adds selectable usage map icon styles and a cleaner, more aligned look for both views,
plus faster probe fallback and more accurate thinking counts.

### New
* `[usage]` Add `iconStyle` and `iconStyles` to pick or define the usage map glyphs.
* `[usage]` Add `i` to cycle the usage map icon styles and save the selected one.

### Changed
* `[config]` Make `/context config` add missing defaults to an existing config file.
* `[views]` Drop hints for standard/obvious keys: arrows, paging, etc.
* `[views]` Pad view content on both sides, aligning descriptions and hints with titles.
* `[usage]` Rename the "Used" % scale to "Content" and name the scales in the `P` hint.
* `[views]` Swap hotkey bar colors: brighter keys, dimmer descriptions.
* `[probe]` Open the fallback within 1–2 s, not 5 s, when the probe run never starts.

### Fixed
* `[probe]` Store only new probe identities per session entry, not every known one.
* `[usage]` Count only visible thinking for OpenAI Completions, not its generated reasoning.
* `[usage]` Indent System Prompt content one level under its header, like other views.

---

<img alt="v0.9.0 icons demo" width="800" src="https://media.githubusercontent.com/media/dimk90/pi-context-view/a553932768bba22995a70a6c2f9fa4f4f50d8dee/doc/images/icon-styles.gif" />


## [0.8.4] - 10.11.2026

### Changed
* `[probe]` Probe under Pi's default idle cache warming unless a warm run may be live.

### Fixed
* `[probe]` Hide the "Operation aborted" row the probe left after `/context` since Pi 1.5.1.


## [0.8.3] - 05.11.2026

Adds a toggle that shows category percentages of used context (thanks to @khoipm06),
and opens the views in hosts like Pi Web (thanks to @agegr), plus maintenance for Pi 1.5.0.

### New
* `[usage]` Add `p` to switch category percentages between context window and used context ([#19](https://github.com/dimk90/pi-context-view/pull/19) by @khoipm06).
* `[package]` Show these release notes in Pi's "Extension Updates" after an update.

### Changed
* `[views]` Open the views in hosts that render `ctx.ui.custom()` outside TUI mode, like Pi Web ([#21](https://github.com/dimk90/pi-context-view/pull/21) by @agegr).

### Fixed
* `[injections]` Keep the list height fixed when the selected row's status bar changes size.


## [0.8.2] - 31.10.2026

Adds clipboard copy and fixes mouse and trackpad wheel scrolling.

### New
* `[views]` Add `c` to copy the highlighted row or open preview to the clipboard ([#16](https://github.com/dimk90/pi-context-view/pull/16) by @felipezan).

### Fixed
* `[views]` Fix mouse and trackpad wheel scrolling by using Pi's TUI mouse events ([#18](https://github.com/dimk90/pi-context-view/pull/18) by @danielweck).
* `[capture]` Capture requests only in TUI mode, where the views can show them.


## [0.8.1] - 26.10.2026

Maintenance release with support for Pi 1.4.0 and a few small fixes.

### Changed
* `[views]` Show a tool's rendered `Tools` and `Rules` lines in its preview at 0 tokens.

### Fixed
* `[capture]` Match Pi 1.4's Responses `additional_tools` declarations and tool notices.
* `[injections]` Keep the selected group when clearing a filter, even if labels repeat.

## [0.8.0] - 24.10.2026

Adds filtering and search feature (thanks to @ohlulu), plus a few optimizations
that reduce capture overhead.

### New
* `[ui]` Add `/` filtering & search to Injections and previews ([#13](https://github.com/dimk90/pi-context-view/pull/13) by @ohlulu).

### Changed
* `[injections]` Preview changed System Prompt parts as diffs, matching their `+N`/`-N`.
* `[injections]` Mark section edits that a forced system prompt replaced as `Forced`.
* `[views]` Match Pi's (v0.86+) section names: Tools, Rules, Docs, and Addendum.
* `[capture]` Drop the `provider_stream_event` handler, which cost an emit per streamed chunk.
* `[capture]` Detect a forced system prompt off the request's critical path.
* `[capture]` Skip equal conversation ends before normalizing message units for the guard.
* `[capture]` Copy provider payloads 3–6 times faster with plain loops.
* `[capture]` Copy only tool declarations that differ from the session, not every one.

---

<img alt="v0.8.0 filtering demo" width="800" src="https://media.githubusercontent.com/media/dimk90/pi-context-view/8bab7e944082d6aa4ab039c3b934a6855921590f/doc/images/filtering.gif" />


## [0.7.2] - 17.10.2026

Maintenance release for Pi 1.3.0, which is now required, with fixes for its removal of thinking from other models.

### Added
* `[config]` Add `autoProbing` setting to disable the silent probe (enabled by default).

### Changed
* `[package]` Require Pi 1.3.0 for its provider message adjustments.
* `[ci]` Target ES2024 and use its `Map.groupBy` and `Promise.withResolvers`.

### Fixed
* `[usage]` Leave out thinking from other models, which Pi 1.3 no longer sends.
* `[capture]` Match Pi 1.3's removal of thinking from other models.
* `[capture]` Skip GPT-6 `configuration_update` items in the message channel.
* `[probe]` Detect nested user sends during a probe; warn when one took the probe's place.
* `[ci]` Clean up dependencies and pin protobufjs 7.6.6 to fix an audit warning.
* `[capture]` Don't fail when Pi sends no `hiddenTools` ([#15](https://github.com/dimk90/pi-context-view/issues/15)).


## [0.7.1] - 13.10.2026

Support for Pi 1.2.0, which is now required, with fixes for its breaking changes.

### Fixed
* `[probe]` Stop blanking messages that extensions send while the probe run starts.
* `[probe]` Stop aborting custom-message runs that other extensions start during a probe.


## [0.7.0] - 12.10.2026

Injection capture has been redesigned for Pi 1.1. Instead of freezing the first request (Initial),
it now captures every request and compares it with the saved session. This shows request-only
injections that were invisible before: changes from later handlers, deleted or modified messages,
forced prompts, and tools Pi hides.

### New
* `[injections]` Use the latest request instead of the frozen Initial snapshot.
* `[injections]` Show payload changes and tools Pi hides.
* `[injections]` Update the injections view UI: clearer grouping, `+N`/`-N` diffs indicators, and previews.

### Changed
* `[usage]` Apply the latest request's added/modified/deleted messages instead of first-turn copies.
* `[usage]` Count the latest request's forced system prompt and mark it as Forced in the System Prompt preview.
* `[probe]` Skip probing for queued input, virtual models, and idle warming.
* `[probe]` Skip probing above the auto-compaction threshold or when settings cannot be checked.
* `[context]` Refuse both views with a warning while compaction is in progress.
* `[package]` Require Pi 1.1 and report older versions, drop the pre-0.86 prompt parser.
* `[injections]` Keep filenames visible by shortening the middle of long instruction-file paths.
* `[injections]` Group messages and payload changes into single rows with (N) counter.
* `[injections]` Keep TOTAL visible below the scrollable contribution tree.

### Fixed
* `[injections]` Fixed the issue reported in PR [#9](https://github.com/dimk90/pi-context-view/pull/9) by @Drakejiejie and adopted the PR’s tests.
* `[usage]` Leave out tools hidden from the model, such as by codemode `only` ([#11](https://github.com/dimk90/pi-context-view/issues/11)).
* `[usage]` Count request replacements once and exclude removals ([#6](https://github.com/dimk90/pi-context-view/issues/6)).
* `[capture]` Hide silent-probe setup aborts on Bun ([#10](https://github.com/dimk90/pi-context-view/pull/10) by @VinhLe1410).
* `[probe]` Preserve system-message positions when filtering and persist probe context omissions.
* `[views]` Group and label path-loaded extensions by file, not as one `cli` or `local` source.


## [0.6.0] - 20.09.2026

### New
* `[config]` Add `mapCols` and `mapRows` to size the `Context Usage` map.

### Changed
* `[context]` Measure Pi 0.86 XML prompt sections, keeping custom sections as System Prompt parts.
* `[usage]` Size the auto-compact buffer from the current model's `compaction.modelOverrides` reserve.
* `[usage]` Set the default context map to 16x16 cells.
* `[ui]` Explain `Highlighted`, `(guess)`, `Dropped`, and `Moved` as color-keyed description bullets.
* `[capture]` Report injected image sizes in previews instead of their base64 payloads.
* `[capture]` Show summary and bash content in previews instead of whole-message metadata.

### Fixed
* `[text]` Avoid quadratic scanning of unterminated terminal strings while sanitizing previews ([#8](https://github.com/dimk90/pi-context-view/pull/8) by @MDGChamomile).
* `[capture]` Strip opaque thinking and tool-call signatures from captured assistant previews ([#7](https://github.com/dimk90/pi-context-view/pull/7) by @MDGChamomile).
* `[capture]` Identify the silent probe by token so an input transform cannot trigger a real turn ([#5](https://github.com/dimk90/pi-context-view/issues/5) by @MDGChamomile).
* `[capture]` Omit text-block signatures, including Gemini reasoning envelopes, from previews.


## [0.5.2] - 08.09.2026

### Fixed
* `[injections]` Recover and mark relocated Available Tools and Guidelines blocks.


## [0.5.1] - 08.09.2026

### Changed
* `[context]` Align category ordering and naming with Pi terminology - [#2](https://github.com/dimk90/pi-context-view/issues/2).
* `[injections]` Show prompt additions as the `Extension Additions` part of `System Prompt`, counted by their owner.
* `[injections]` Align item naming with the category names in the injections view.
* `[injections]` Add sub-items for `System Prompt`: `Preamble`, `Available Tools`, `Guidelines`, etc - [#2](https://github.com/dimk90/pi-context-view/issues/2)..
* `[injections]` Show injected stuff by extensions in `System Prompt`, highlighted and marked `<- <extension>:<tool>`.
* `[injections]` Attribute system-prompt additions to the injecting extension, marked `(guess)`.
* `[injections]` Mark the prompt parts a `--system-prompt` replacement drops as `Dropped` at 0 tokens.
* `[usage]` Open single-entry categories directly as uncapped, scrollable content.

### Fixed
* `[context]` Count tokens for `Current working directory`.


## [0.5.0] - 30.08.2026

### New
* `[config]` Add an global config for `Usage` category colors, see [customization](https://github.com/dimk90/pi-context-view#customization).
* `[config]` Add `/context config` to create a defaults-populated config file.

### Changed
* `[ui]` Expand JSON runs in every preview level (tool defs, tool-calls, etc).
* `[ui]` Label tool guidelines, and definitions in `Injections` and `Usage` previews.
* `[ui]` Drop a preview line that only repeats the heading above it.

### Fixed
* `[context]` Rebuild the session baseline once, not on every LLM request ([#1](https://github.com/dimk90/pi-context-view/pull/1) by @kaushikvira).
* `[injections]` Count a guideline bullet shared by several tools once, like Pi renders it.
* `[probe]` Unblock the silent probe after a failed compaction (Pi `0.84.3` `session_compact_failed`).
* `[ui]` Collapse view descriptions on short terminals before map, legend, or list rows.


## [0.4.3] - 19.08.2026

### Changed
* `[usage]` Add a full-content view for collapsed blocks.
* `[usage]` Change category-view scrolling from line-by-line to block-by-block.
* `[ui]` Add experimental mouse-wheel scrolling support (`fullscreen` mode only).
* `[ui]` Add `Ctrl+U`/`Ctrl+D` aliases for page navigation.


## [0.4.2] - 14.08.2026

### Fixed
* `[ui]` Drop the `fullscreen` paging workaround (Pi 0.84.2 delivers `PgUp/PgDn` to the view in both TUI modes).


## [0.4.1] - 10.08.2026

### Changed
* `[usage]` Add a "Block Size" row with the tokens and map share.
* `[usage]` Move the map legend below the category legend.
* `[usage]` Explain the map glyphs on separate rows.

### Fixed
* `[ui]` Add workaround for `PgUp/PgDn` keys in `fullscreen` mode -> map to `Ctrl+U/Ctrl+D`.


## [0.4.0] - 06.08.2026

### New
* `[usage]` Zoom context map with `z`.

### Changed
* `[package]` Bump dev dependencies to Pi 0.84.

### Fixed
* `[probe]` Restore silent-probe invisibility on Pi 0.84.
* `[probe]` Skip silent probe during compaction.


## [0.3.1] - 28.07.2026

### Changed
* `[ui]` Scroll lists and previews with `↑↓` and the vim-style `j`/`k` keys.


## [0.3.0] - 26.07.2026

### New
* `[usage]` Show the auto-compaction reserve as "Auto-Compact Buffer" row (`⛝`).
* `[usage]` Use provider-reported reasoning for thinking category estimates (to include encoded-signatures).

### Changed
* `[usage]` Show the category scroll counter below the last legend row.
* `[usage]` Use full-size bullets (•) for Tool Output breakdown rows.

### Fixed
* `[usage]` Count the text pi's LLM transform adds to bash executions and compaction/branch summaries.
* `[usage]` Use an uppercase "M" for millions in compact token counts instead of "m".
* `[package]` Exclude demo images and GIFs from the npm package.


## [0.2.4] - 22.07.2026

### Fixed
* `[measure]` Fix base-prompt boundary detection for the Pi 0.81.


## [0.2.3] - 20.07.2026

### Fixed
* `[doc]` Update broken links in README.

## [0.2.2] - 20.07.2026

### Changed
* `[usage]` Skip the preview-less "Free Space" row during category navigation in the Usage view.

### Fixed
* `[context]` Persist silent-probe message identities as a session custom entry
              so probe entries stay excluded from model contexts across resume, reload, and fork.

## [0.2.1] - 13.07.2026

### Changed
* `[usage]` Compact complete attached-skill expansions into pi-themed badges in User Message previews.
* `[usage]` Refine the Usage dashboard with responsive header totals, a full/part map key, and dim dot leaders.
* `[injections]` Clarify injection hierarchy with tree connectors, nearby aligned token values, and dim dot leaders.

### Fixed
* `[usage]` Add fallback (`≈`) calculation of context usage after compaction and pi estimation is not available.
* `[ui]` Wrap dialog descriptions onto indented continuation lines instead of truncating them in narrow terminals.

## [0.2.0] - 13.07.2026

### New
* `[usage]` Add `/context` and `/context usage` fullscreen views with estimated token usage by context category.
* `[usage]` Add a proportional context map with used, compacted, and free-space visualization.
* `[usage]` Add keyboard navigation and explicit Enter previews for category content.
* `[injections]` Add `/context injections` for exploring the initial system prompt, tool definitions, skills, context files, extension prompt additions, and injected messages.
* `[injections]` Add hierarchical navigation, token estimates, and sanitized raw-content previews.
* `[context]` Add an on-demand silent probe for capturing initial context before the first real turn without making a provider request.

#### Changed
* `[context]` Replace the v0.1 `--context-inspect` print-and-exit workflow with focused interactive `/context` views.
* `[measure]` Improve prompt decomposition, tool ownership, skill measurement, and context-file attribution.

## [0.1.0] - 10.07.2026

### New
* `[context]` Add the initial `--context-inspect` CLI workflow for measuring startup prompt, tool, and extension injections.
* `[measure]` Add prompt-component and tool-definition token estimation.
* `[report]` Add a plain-text context injection report.
