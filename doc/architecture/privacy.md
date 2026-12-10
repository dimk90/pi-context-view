# Privacy and Configuration

Part of the [architecture](../ARCHITECTURE.md). What this extension may keep,
show, and persist, and how it loads and writes its configuration.

## Privacy

### Raw Text and Message Previews

Keep captured raw content in this process only, and sanitize it before it
reaches the terminal or the clipboard. This covers request copies, payload
copies, guard findings, and snapshots alike.

Expose raw content only on an explicit user action: Enter opens a preview, and
`c` copies through pi's clipboard support. Nothing exposes it automatically:
never log it, include it in notifications, save it with the session, or inject
it into a later model request. What happens to copied text after that is
outside this extension.

The Injections content filter reads the same text to choose visible rows. Its
copy lives only as long as the view, and rows never show the matching text.

Pi Web's card follows the same rule. Its props carry raw content only for
what the person opened in it, as Enter opens a preview: the overview levels
carry labels, estimates, markers, and status, never entry or item text. Props
are rebuilt on each render from the open view's state and go to Pi Web's page
in this process, which keeps them in memory only to draw the open card.

Capture message content, not the whole message object:

- System previews contain plain `content` followed by non-deleted section text,
  even when `content` is empty. Omit text-block signatures. Deleted sections
  have no preview text or text-token contribution.
- Branch and compaction previews contain only `summary`.
- Bash previews use Pi's `convertToLlm` text, including failure/cancellation
  notices and truncated-output file references.
- A bash message excluded from context has no preview text.
- Fields such as `timestamp`, `fromId`, and `tokensBefore` are not preview
  content.

This extraction does not change source messages, baseline matching, or token
estimates.

### Images and Provider Signatures

Never retain or render captured image payloads. Before serializing a preview,
replace an image block's base64 `data` with its captured size. Keep the rest of
the block, including `mimeType`, as captured. The size measures the base64
text, not the decoded image; token estimates still use Pi's image proxy.

Treat `textSignature`, `thinkingSignature`, and `thoughtSignature` as opaque
provider metadata. Gemini can also store reasoning data in `textSignature` on
text blocks. For accounting, inspect signature bytes only for length. The
payload guard also checks absence, emptiness, and whitespace-only content to
follow Pi's thinking-to-text rules; it keeps only those states, never the
bytes. Never tokenize, render, preview, or log the bytes themselves.

Strip those fields from assistant text, thinking, and tool-call blocks,
respectively, before serializing injected-message previews. This includes
request-only replacements. Do not change the provider-bound message or tool
arguments, even if an argument has the same name as a signature field.

Request snapshots redact the messages they retain before publication, so no
consumer receives these bytes: image `data` becomes the same `<size omitted>`
marker, `textSignature` is removed, and `thinkingSignature` and
`thoughtSignature` become filler of the same length. Only that length remains,
for the [signature-size proxy](../THINKING.md#counting-architecture). Token
estimates do not change: Pi counts images by a fixed proxy and never counts
signatures.

The short-lived request copy used for the diff is raw and released after
building and payload pairing or settlement. It holds only the replayed system
state, historical declarations, positioned system text, and messages that
differ from the baseline. Payload copies duplicate arrays and objects, sharing
string values (including image and signature strings) until parsing. The tool
parser keeps only declared names and descriptions. The message parser excludes
image data and opaque signatures; findings keep only changed model-facing text
lines. The guard's converted transcript strips image data and replaces
signature bytes with presence and emptiness states before waiting for a
virtual dispatch. All comparison inputs are released after comparison or
settlement.

### Persisted Records

The silent probe persists only role-and-timestamp identities in
`pi-context-view:probe-identities` custom entries, plus `context_edit`
omissions with target entry IDs and `null` replacements
([probe messages](probe.md#keeping-probe-messages-out-of-real-context)).
Neither record stores content. The probe token stays in this process and is
never persisted, rendered, or logged.

## Configuration

### Defaults and Loading

Defaults live in code. The global file at
`getAgentDir()/extensions/pi-context-view.json` holds overrides, so omitted
keys follow later default changes.

Never auto-create the file or write missing defaults into it on your own.
Only an [explicit write](#explicit-writes) creates or changes it.
Load it only when a view opens, before the snapshot is resolved, because
`autoProbing` decides whether that view may start the silent probe. Never load
it in the extension factory: the factory also runs in commands that never start
a session. Cache per runtime and reload when the file's modification time
changes.

- An absent file or omitted key silently uses the default.
- An unreadable or unparseable file, unknown key, invalid color, or
  out-of-range value falls back to the applicable default. Warn once per file
  revision, never fail the view.
- `iconStyles` replaces the pre-defined list instead of merging into it. Invalid
  styles are dropped; a list without one valid style keeps the pre-defined
  list. An omitted or unknown `iconStyle` selects the built-in style, or the
  first listed style when the list no longer has it.
- A renamed key keeps its old name as a silently accepted alias. If both names
  are present, the current name wins.

### Explicit Writes

`/context config` writes the defaults. Without a file, it writes every default
with one atomic `O_EXCL` create. With a file, it adds only the missing keys:

- Append them after the last entry, in the order a created file lists them,
  and keep the file's layout.
- Never change a present value, even an invalid one, and never merge into
  `iconStyles`.
- Count an old name of a renamed key as present, so the added default never
  overrides the value the alias sets. Leave aliases as they are.
- Leave a complete or unparseable file untouched and report the outcome.

Added keys no longer follow later default changes.
The command works in every run mode on a
[supported Pi](pi-requests.md#supported-pi-versions). Only the views require
a UI that calls the `ctx.ui.custom()` factory.

The `i` key of the Usage view saves the selected icon style as the `iconStyle`
override. Without a file it creates one holding only that key, so every other
setting still follows the defaults.

- Write once, when the view closes or the session shuts down, however many
  styles the user cycled through. Skip the write when the selection ends on the
  style the view opened with.
- Merge the key over a fresh read and keep the file's layout, preserving
  concurrent edits and unknown keys.
- Leave an unparseable file untouched and report the failure as a notification
  after the view closes.

Any later action that updates the file must follow the same rules.

Configuration stores preferences only, never captured prompts or messages.
See [CONFIG.md](../CONFIG.md) for the settings,
[UI.md](../UI.md#color-and-casing) for colors, and
[ui/usage.md](../ui/usage.md#context-map) for map geometry.
