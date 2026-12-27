# Token Estimation

Part of the [architecture](../ARCHITECTURE.md). How both views turn text into
estimated tokens.

> **Status:** planned, see [PLAN.md](../PLAN.md). The code still uses chars/4
> for all text.

Estimates are approximate and need not match Pi or provider totals. Usage
reported by Pi is never changed: the header shows our estimate, marked `≈`,
only when Pi reports no token count.

## Character Classes

Most text costs about one token per 4 characters. Base64 and CJK text cost much
more, so they have their own rates:

| Class   | Characters                                       | Rate                |
| ------- | ------------------------------------------------ | ------------------- |
| Encoded | Long runs of base64, base64url, or hex           | 1.4 chars per token |
| CJK     | Chinese, Japanese, and Korean, with punctuation  | 0.7 tokens per char |
| Other   | Everything else, including code                  | 4 chars per token   |

One text can mix classes, so characters are counted per class:

```text
tokens = ceil(encodedChars / 1.4 + cjkChars * 0.7 + otherChars / 4)
```

Code has no class of its own because chars/4 already fits it.

## Detection

### Encoded

A run is encoded when it has:

- at least 256 characters from `A-Z a-z 0-9 + / = _ -`, because shorter runs are
  often paths, URLs, or identifiers
- both a letter and a digit, which excludes separators such as `=====`

Base64 is often wrapped at 64 or 76 characters. Consecutive lines count as one
run when they:

- contain only encoded characters, without `_` or `-`, which are common in lists
  of file paths
- have the same length, at least 60 characters (the last line may be shorter)

Line breaks (`LF` or `CRLF`) count as Other.

### CJK

A character is CJK when its UTF-16 code unit is in one of these ranges:

| Range                    | Content                              |
| ------------------------ | ------------------------------------ |
| `3000-30FF`              | CJK punctuation, Japanese kana       |
| `3400-9FFF`, `F900-FAFF` | Han characters                       |
| `AC00-D7AF`              | Korean Hangul                        |
| `FF00-FFEF`              | Full-width and half-width characters |

## What Counts

- Pi's `estimateTokens()` is the base for messages, including images. The
  classes only add the tokens that chars/4 misses.
- Compaction summaries, branch summaries, and context-visible bash messages are
  estimated after `convertToLlm()`, which adds wrapper text the provider
  receives. Messages it drops do not count.
- Message roles, content-block framing, and protocol metadata, such as
  `ToolCall.id`, `ToolResultMessage.toolCallId`, and
  `ToolResultMessage.toolName`, do not count.
- Reasoning follows [THINKING.md](../THINKING.md). Signatures are not text, so
  they are never scanned, and their size proxy stays at chars/4.

## Overhead

Estimates are made only when a view opens, never in request handlers, so
requests get no extra delay.

Each text is scanned once by code unit, with a lookup table and no regular
expressions. A prototype took 2-7 ms per 1M characters (about 250k tokens at
chars/4) on a laptop. This needs no cache or lazy stages.

## Measurements

Chars per token with public tokenizers, December 2026:

| Content          | Qwen3.5 | DeepSeek V3 | GPT-4o | Claude (old) |
| ---------------- | ------- | ----------- | ------ | ------------ |
| Base64           | 1.36    | 1.43        | 1.47   | 1.42         |
| Hex              | 1.13    | 1.74        | 1.77   | 1.72         |
| Chinese          | 1.81    | 1.77        | 1.36   | 1.12         |
| Japanese         | 2.00    | 1.39        | 1.28   | 0.93         |
| Korean           | 1.72    | 1.55        | 1.61   | 1.00         |
| TypeScript       | 3.82    | 3.90        | 4.18   | 3.50         |
| Python           | 4.58    | 4.60        | 4.94   | 4.58         |
| English Markdown | 4.73    | 4.67        | 4.84   | 4.54         |

The CJK rate of 0.7 tokens per char equals about 1.43 chars per token. Current
Claude tokenizers are not public, so newer models may differ.

We do not run a real tokenizer: each model needs its own large vocabulary.

## Known Limits

- Rates are averages, so the error depends on the model, mostly for CJK text.
- Encoded data shorter than 256 characters, such as a single hash, counts as
  Other.
- A list of long paths with equal length can rarely match as wrapped base64.
- Dense JSON, lock files, and number tables are underestimated: they cost about
  2-2.6 chars per token.
- Rare Han characters outside the listed ranges count as Other.
