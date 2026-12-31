# Assistant thinking token counting

Implementation and measurement notes behind the **Assistant Thinking**
estimate and preview. Measurements were taken on 26.07.2026 against pi 0.82.1,
`claude-opus-5` and `claude-fable-5`, using OAuth transport.
[UI.md](UI.md) owns the shared UI design rules.

## Summary

Opaque reasoning can occupy the context window even when only a short summary
is visible. Prefer the provider-reported `usage.reasoning` count when present.
A `thinkingSignature` or `thoughtSignature` is an authenticated envelope, not
the thinking text: never tokenize its bytes as text or copy them into extension
state, previews, or logs. Its character count supplies only a rough fallback
proxy, which is excluded
from category totals.

Pi also uses `textSignature` on assistant text blocks for provider metadata:
Gemini can store an opaque reasoning envelope there, while other providers
may store message identifiers. Omit this field from captured previews too,
without changing the provider-bound message or similarly named tool arguments.
Preview redaction does not add `textSignature` to the signature-size proxy below.

## Counting architecture

The estimator accounts for thinking once per assistant message. It computes:

```text
visibleTokens  = estimated tokens of all visible thinking text
reportedTokens = finite non-negative usage.reasoning, when present
countedTokens  = max(visibleTokens, reportedTokens ?? 0)
signatureChars = sum(thinkingSignature chars + thoughtSignature chars)
```

`countedTokens` contributes to the **Assistant Thinking** category. `max`
is used instead of addition because `usage.reasoning` describes reasoning
already represented, at least partly, by the visible text.

The preview derives one invisible-reasoning annotation per message:

```text
if reportedTokens is present:
    invisibleTokens = max(0, reportedTokens - visibleTokens)
    basis = provider-reported
else if signatureChars > 0:
    invisibleTokens = ceil(signatureChars / 4)
    basis = signature proxy
```

A positive provider-reported invisible share is already included in
`countedTokens`. A signature-only proxy is metadata for the preview and is
**not** added to category totals. The annotation records only its token count,
basis, and whether a signature was present; raw signature bytes are not copied
into the view model. It is attached once to the first thinking preview entry,
or to an empty assistant entry when the message has encoded reasoning but no
visible thinking block.

Visible text uses the [character class rates](architecture/estimation.md#rates).
For messages with multiple visible thinking blocks, rounding is pooled
across the message and then allocated back to the individual preview entries.

## OpenAI Completions counts visible thinking only

For `openai-completions` messages, the estimator ignores both
`usage.reasoning` and signatures, so `countedTokens = visibleTokens` and no
invisible-reasoning annotation is shown. Checked against Pi 1.8.0:

- `thinkingSignature` holds replay data, not an envelope that Pi tokenizes.
  It has one of three forms: a field name (`reasoning_content`, `reasoning`,
  or `reasoning_text`), a JSON array of OpenRouter `reasoning_details`, or a
  GitHub Copilot JSON object `{ field, reasoning_opaque }`. Its length is not
  a reasoning proxy.
- Pi replays the visible thinking text in the named field. The two JSON forms
  can also send hidden reasoning back, see below.
- `usage.reasoning` comes from `completion_tokens_details.reasoning_tokens`
  or top-level `reasoning_tokens`. It counts the reasoning the model
  generated, not its later context cost. Since Pi 1.6.0, GitHub Copilot Gemini
  and Kimi models report it, often well above the visible summary.
- Pi sets the field to `0` when the provider reports nothing, so it never
  signals an absent count.

Two replay paths can carry hidden reasoning. Their cost is unmeasured, so
these messages also stay visible-only:

- OpenRouter `reasoning_details` can carry encrypted reasoning. Since Pi 1.8.0,
  entries with different `index` values stay separate and keep their Claude
  `signature` ([#9534](https://github.com/earendil-works/pi/issues/9534),
  [#12615](https://github.com/earendil-works/pi/issues/12615)).
- Since Pi 1.7.0, GitHub Copilot Completions models (Gemini and Kimi) replay
  `reasoning_opaque`
  ([#12418](https://github.com/earendil-works/pi/issues/12418)). Copilot
  streams one opaque value per reasoning segment, and Pi replays only the
  latest one with the joined visible text. It sends the value even when the
  thinking text is empty.

## Reported reasoning requires remaining replayable content

A context edit or history projection can remove an assistant message's
thinking blocks and tool calls while its historical `usage.reasoning`
remains. When no visible thinking text or reasoning signature
(`thinkingSignature`, `thoughtSignature`, or an opaque `textSignature`)
remains, the next request has nothing to replay for that reasoning and the
estimator ignores the historical count instead of showing an empty
provider-reported entry. A JSON v1 `textSignature` encoding only a message
`id` is metadata rather than reasoning material. This is keyed on the
remaining message content, not on an API name: custom APIs that share a known
transcript conversion must behave the same as its built-in name. Messages that
still carry visible thinking text or a reasoning signature keep using
`usage.reasoning`, as do OpenAI Responses messages that retain their signed
thinking block.

Since Pi 1.3.0, a request drops the thinking blocks of assistant messages from
another provider, API, or model, and their tool calls' `thoughtSignature`.
The estimator skips such messages entirely: no counted tokens, no signature
proxy, no preview, and no marker. The next request's model is `ctx.model` for
a physical selection; for a virtual one, it is the model of the latest reply
that is not an error or aborted on the branch, without the latest request's
changes, as Pi's routed-model lookup does. Without a
selection, or for a virtual one without such a reply, all thinking counts.
`src/model-identity.ts` holds the same-model check that the payload guard also
uses.

## Retention is model-dependent

Current Anthropic documentation ([Context
windows](https://docs.claude.com/en/docs/build-with-claude/context-windows),
"The context window with thinking") splits behavior by model:

- Opus 4.5 and later Opus, Sonnet 4.6 and later Sonnet, Fable 5, Mythos 5,
  and Mythos Preview keep previous thinking blocks by default, and they count
  toward the context window like any other input tokens;
- earlier Opus and Sonnet models and all Haiku models strip previous thinking
  from the history automatically when it is passed back.

Thinking tokens are billed as output when generated. On keep-all models the
retained blocks are then billed again as ordinary input on later requests. The
older "thinking blocks from previous turns are ignored" rule still exists but
is no longer universal, so a retention claim is only meaningful per model.

## The signature is an envelope, not the content

Measured on one real 15,656-character `thinkingSignature` from a
`claude-fable-5` turn, using the free `count_tokens` endpoint:

- assistant text only, no thinking — 16 tokens;
- the same signature as a signed `thinking` block — 4,127 tokens;
- the same signature bytes as a `text` block — 14,860 tokens.

The block form costs about 3.6× less than the identical bytes as text: the
server replaces the envelope with the reconstructed thinking rather than
tokenizing base64. The envelope is also authenticated — corrupting a span
while preserving length, or truncating it by half, both fail with HTTP 400
`Invalid \`signature\` in \`thinking\` block`. It therefore cannot be decoded,
re-tokenized, or length-adjusted client-side.

Two consequences for estimation:

- never count signature characters as text tokens;
- `ceil(signatureChars / 4)` is **not** an upper bound. On the Fable session
  97,916 signature characters give 24,479 by chars/4, while the measured
  context cost is 25,936. Describe it as a proxy, never with `≤`.

## Calibration

Marginal `count_tokens` cost of including each message's signed thinking
blocks, against the same history with those blocks removed:

- session `019f9aeb`, `claude-fable-5`, 10 messages: 97,916 signature chars,
  25,936 context delta, 3.78 chars per token;
- session `019f9902`, `claude-opus-5`, 22 messages: 58,532 signature chars,
  13,313 context delta, 4.40 chars per token.

The ratio is model-dependent and not 4, and it drifts with block size (small
blocks reach 5–8 chars/token because envelope overhead dominates), so a single
shared constant is not defensible.

`usage.reasoning` avoids the constant entirely. Across nine stock-pi assistant
turns where the field is populated — six `claude-fable-5` and three
`claude-opus-5`, signatures from 340 to 968 characters — the provider-reported
value matched the measured context delta **exactly in every case** (29/29,
11/11, 56/56, 261/261, 50/50, 183/183, and 50/50 three times).

The same nine turns show why the visible thinking text cannot stand in for it:
chars/4 over the visible summary misses the true cost by −9 to +219 tokens,
because a short summary can front an arbitrarily long encoded reasoning trace.

Prefer `usage.reasoning`; fall back to the signature proxy only when it is
absent, and present the fallback as approximate. These measurements cover
Anthropic only. OpenAI Completions hidden-reasoning replay is unmeasured, see
[above](#openai-completions-counts-visible-thinking-only).

## Preview presentation

[ui/usage.md](ui/usage.md#thinking-notation) owns the presentation decisions.
Notation communicates the accounting basis, not a fixed header layout:

- `≈` identifies a provider-reported invisible share already included in the
  category total.
- `~` identifies the rough signature-size proxy, excluded from category totals
  and never an upper bound.
- `Encoded` means a captured signature is present; `Reasoning` describes an
  invisible share without one. Neither label exposes signature bytes.

Keep the visible estimate, invisible share, and combined message estimate
distinguishable. Omit zero-size shares and explain which basis an annotation
uses while the user inspects thinking.

## Reading provider counters

Cache and input counters describe what was billed for the payload actually
sent. They cannot prove what a correct payload would cost, and they cannot
prove that the server stripped anything. Separating the two questions requires
either a captured wire payload or a `count_tokens` comparison of the same
history with and without the blocks. Whole-session arithmetic over
`cacheRead`/`cacheWrite` deltas conflates them and will confirm whichever
client behavior is present.
