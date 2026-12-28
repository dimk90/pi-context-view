# Token Estimation

Part of the [architecture](../ARCHITECTURE.md). How both views turn text into
estimated tokens.

Estimates are approximate and need not match Pi or provider totals. Usage
reported by Pi is never changed: the header shows our estimate, marked `≈`,
only when Pi reports no token count.

## Rates

The cost of a character depends on the model's tokenizer and on the kind of
text. Each model family has its own rates, in **tokens per character**:

| Class     | Characters                                          | Anthropic | OpenAI | Generic |
| --------- | --------------------------------------------------- | --------- | ------ | ------- |
| Encoded   | Long runs of base64, base64url, or hex              | 0.95      | 0.68   | 0.72    |
| CJK       | Chinese, Japanese, and Korean, with punctuation     | 1.10      | 0.80   | 0.65    |
| Dense     | ASCII digits and punctuation                        | 1.10      | 0.70   | 0.95    |
| Cyrillic  | Russian, Ukrainian, Bulgarian, and similar          | 0.36      | 0.28   | 0.30    |
| Non-Latin | Greek, Arabic, Hebrew, Hindi, Thai, and similar     | 0.75      | 0.36   | 0.42    |
| Other     | Latin letters, spaces, line breaks, everything else | 0.30      | 0.17   | 0.16    |

One text can mix classes, so characters are counted per class:

```text
tokens = ceil(sum of characters in each class * rate of the class)
```

Code has no class of its own. Its mix of letters and punctuation already gives
the right cost.

## Model Families

The model ID selects the family, because one provider can host models of
several families:

| Family    | Model ID                   |
| --------- | -------------------------- |
| Anthropic | Contains `claude`          |
| OpenAI    | Contains `gpt`             |
| Generic   | Any other or unknown model |

Usage uses the model of the next request. Injections uses the model the captured
request went to, or the next request's model when that is unknown, as for a
probe. Without a model, both use Generic. A model switch therefore changes the
estimates.

Rates fit current models only. Older models of a family use the same rates.

## Detection

Each character gets the first class that matches, in the order of the table
above.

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

### Dense

ASCII digits and punctuation outside encoded runs. Tokenizers rarely merge them
into long tokens, so numbers, JSON, and tables cost more than prose.

### CJK, Cyrillic, and Non-Latin

The UTF-16 code unit of the character selects the class:

| Class     | Range                    | Content                              |
| --------- | ------------------------ | ------------------------------------ |
| CJK       | `3000-30FF`              | CJK punctuation, Japanese kana       |
| CJK       | `3400-9FFF`, `F900-FAFF` | Han characters                       |
| CJK       | `AC00-D7AF`              | Korean Hangul                        |
| CJK       | `FF00-FFEF`              | Full-width and half-width characters |
| Cyrillic  | `0400-052F`              | Cyrillic letters                     |
| Non-Latin | `0370-1CFF`, the rest    | Other non-Latin alphabets            |

Cyrillic is separate because it costs Anthropic models half as much as other
non-Latin alphabets.

## Splitting Estimates

`src/token-estimate.ts` weighs text in hundredths of a token, so sums are exact
and only a final estimate rounds up. Section shares, thinking blocks, extension
shares, and token diffs split these weights. A part keeps the class its
characters have in the whole text, so an edit inside a base64 run still counts
as Encoded.

## What Counts

- Text uses the rates above. The same text counts as in Pi's `estimateTokens()`,
  and images keep its fixed size, 1,200 tokens each.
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

Each text is scanned by code unit with lookup tables, in linear time. Regular
expressions check only runs long enough to be Encoded. The model family changes
only the rates, not the scan. It takes 5-7 ms per 1M characters on a laptop, so
it needs no cache or lazy stages.

## Accuracy

Checked in December 2026. The error is the average difference
from the real token count.

| Check                                       | chars/4 error | New error |
| ------------------------------------------- | ------------- | --------- |
| Anthropic: 48 whole sessions                | 39%           | 3%        |
| Anthropic: new content of each request      | 42%           | 6%        |
| OpenAI: 2 whole sessions                    | 4%            | 3%        |
| OpenAI: same content, public tokenizer      | 12%           | 9%        |
| Generic: same content, 2 public tokenizers  | 16%           | 7%        |

The rates were fitted to the same content, so other sessions can be less
accurate.

### Measured rates

Tokens per character of sample texts. Anthropic and OpenAI values come from
usage reported by the API, Generic values from public tokenizers.

| Content          | Anthropic | OpenAI | Qwen3.5 | DeepSeek V3 |
| ---------------- | --------- | ------ | ------- | ----------- |
| Base64           | 0.95      | 0.68   | 0.72    | 0.69        |
| Hex              | 0.65      | 0.57   | 0.88    | 0.58        |
| Chinese          | 1.12      | 0.84   | 0.70    | 0.68        |
| Japanese         | 0.75      | 0.60   | 0.45    | 0.52        |
| Korean           | 1.01      | 0.57   | 0.49    | 0.63        |
| Russian          | 0.37      | 0.26   | 0.27    | 0.28        |
| Ukrainian        | 0.43      | 0.35   | 0.36    | 0.44        |
| Greek            | 0.64      | 0.34   | 0.36    | 0.44        |
| Arabic           | 0.65      | 0.30   | 0.29    | 0.35        |
| Hebrew           | 0.72      | 0.43   | 0.54    | 0.49        |
| Hindi            | 0.70      | 0.30   | 0.42    | 0.55        |
| Thai             | 0.86      | 0.40   | 0.25    | 0.38        |
| German           | 0.49      | 0.23   | 0.25    | 0.27        |
| Finnish          | 0.54      | 0.30   | 0.34    | 0.35        |
| Number table     | 0.51      | 0.51   | 1.00    | 0.51        |
| YAML lock file   | 0.68      | 0.48   | 0.53    | 0.50        |
| JSON             | 0.49      | 0.33   | 0.39    | 0.36        |
| TypeScript       | 0.42      | 0.23   | 0.26    | 0.25        |
| Python           | 0.37      | 0.24   | 0.25    | 0.25        |
| English          | 0.32      | 0.20   | 0.21    | 0.20        |

- **Anthropic:** Haiku 5.5, Sonnet 5.6, and Opus 5.6 gave identical counts.
- **OpenAI:** GPT-6.1 Terra, GPT-6.2 Sol, and GPT-6.3 Astra gave identical
  counts, equal to the public GPT-4o tokenizer.

Check the rates again when a new model generation changes its tokenizer.

## Known Limits

- Tables of long numbers are overestimated for Anthropic and OpenAI, up to about
  2 times. Their tokenizers merge up to three digits.
- Lock files and `ls -la` output are underestimated by about 15-35%.
- Latin-script languages other than English are underestimated by about 15-55%.
  They use mostly the same letters as English, so a character class cannot
  detect them.
- One Non-Latin rate covers many alphabets. For Generic models, Thai can be 70%
  too high, and Georgian 45% too low.
- Hex uses the base64 rate, which is 20-45% too high for most models.
- Encoded data shorter than 256 characters, such as a single hash, does not
  count as Encoded.
- A list of long paths with equal length can rarely match as wrapped base64.
- OpenAI tool definitions are overestimated. OpenAI counts fewer tokens than
  their JSON text has.
- Rare Han characters outside the listed ranges count as Other.
