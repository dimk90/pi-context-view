/**
 * Token estimates from text (doc/architecture/estimation.md): every character
 * belongs to a class, and each model family has a rate per class. Weights are
 * whole hundredths of a token, so their sums are exact and only a final
 * estimate rounds. Pure; no pi API access.
 */
import type { RequestMessage } from "./snapshot.ts";
import { systemMessageText } from "./transcript.ts";

/** Models whose tokenizers cost about the same per character class. */
export type ModelFamily = "anthropic" | "openai" | "generic";

/** Hundredths of a token per character of each class. */
interface CharacterRates {
	/** Long runs of base64, base64url, or hex. */
	readonly encoded: number;
	/** Chinese, Japanese, and Korean, with punctuation. */
	readonly cjk: number;
	/** ASCII digits and punctuation outside encoded runs. */
	readonly dense: number;
	readonly cyrillic: number;
	/** Non-Latin alphabets other than Cyrillic. */
	readonly nonLatin: number;
	/** Latin letters, white space, and everything else. */
	readonly other: number;
}

/** Fitted rates; estimation.md holds the measurements. Each must fit a byte. */
const FAMILY_RATES: Readonly<Record<ModelFamily, CharacterRates>> = {
	anthropic: { encoded: 95, cjk: 110, dense: 110, cyrillic: 36, nonLatin: 75, other: 30 },
	openai: { encoded: 68, cjk: 80, dense: 70, cyrillic: 28, nonLatin: 36, other: 17 },
	generic: { encoded: 72, cjk: 65, dense: 95, cyrillic: 30, nonLatin: 42, other: 16 },
};

/** Weight units in one token. */
const TOKEN_WEIGHT = 100;

/** Fixed size of an image in Pi's `estimateTokens()`, which does not export it. */
const IMAGE_TOKENS = 1_200;

/** Shorter encoded runs are often paths, URLs, or identifiers. */
const MIN_ENCODED_CHARS = 256;

/** Shortest line that can belong to line-wrapped encoded data; base64 wraps at 64 or 76. */
const MIN_WRAPPED_LINE_CHARS = 60;

/** Characters of base64, base64url, and hex, by ASCII code. */
const ENCODED_CODES = asciiTable(/[A-Za-z0-9+/=_-]/);

/** ASCII digits and punctuation, by ASCII code. */
const DENSE_CODES = asciiTable(/[^A-Za-z\s\p{Cc}]/u);

const LINE_FEED = 10;
const CARRIAGE_RETURN = 13;

/** Half-open range of one encoded run or line. */
interface CharacterSpan {
	readonly start: number;
	readonly end: number;
}

/** Family of a model by its ID, because one provider can host several families. */
export function modelFamily(modelId: string | undefined): ModelFamily {
	const id = modelId?.toLowerCase() ?? "";
	if (id.includes("claude"))
		return "anthropic";

	return id.includes("gpt") ? "openai" : "generic";
}

/** Estimated tokens of a text. */
export function textTokens(text: string, family: ModelFamily): number {
	return weightTokens(textWeight(text, family));
}

/** Whole tokens of a weight, rounded up. */
export function weightTokens(weight: number): number {
	return Math.ceil(weight / TOKEN_WEIGHT);
}

/**
 * Split pooled tokens of several weights: together they round up once, and
 * the largest fractions receive the rounded-up tokens.
 */
export function allocateWeightTokens(weights: readonly number[]): number[] {
	const allocations = weights.map((weight) => Math.floor(weight / TOKEN_WEIGHT));
	const target = weightTokens(weights.reduce((sum, weight) => sum + weight, 0));
	const remainder = target - allocations.reduce((sum, tokens) => sum + tokens, 0);
	const rankedIndexes = weights
		.map((weight, index) => ({ index, fraction: weight % TOKEN_WEIGHT }))
		.sort((a, b) => b.fraction - a.fraction || a.index - b.index);
	for (const { index } of rankedIndexes.slice(0, remainder))
		allocations[index] = (allocations[index] ?? 0) + 1;

	return allocations;
}

/** Weight of a whole text. */
export function textWeight(text: string, family: ModelFamily): number {
	return sumWeights(characterWeights(text, family));
}

/** Total weight of a half-open character range, by default all of it. */
export function sumWeights(weights: Uint8Array, start = 0, end = weights.length): number {
	let sum = 0;
	for (let index = start; index < end; index++)
		sum += weights[index];

	return sum;
}

/**
 * Weight of every UTF-16 code unit, for splitting one estimate over parts of
 * the text: a part keeps the class its characters have in the whole text.
 */
export function characterWeights(text: string, family: ModelFamily): Uint8Array {
	const rates = FAMILY_RATES[family];
	const weights = new Uint8Array(text.length);
	let runStart = 0;
	for (let index = 0; index < text.length; index++) {
		const code = text.charCodeAt(index);
		weights[index] = characterRate(code, rates);
		if (code < 128 && ENCODED_CODES[code] === 1)
			continue;
		// The run before this character is weighed as encoded only once its whole extent is known
		if (index - runStart >= MIN_WRAPPED_LINE_CHARS)
			index = weighEncodedRun(text, { start: runStart, end: index }, weights, rates);
		runStart = index + 1;
	}
	if (text.length - runStart >= MIN_ENCODED_CHARS)
		weighEncodedRun(text, { start: runStart, end: text.length }, weights, rates);

	return weights;
}

/**
 * Estimated tokens of one message: its text by character class, and images at
 * Pi's fixed size. Counts the same content as Pi's `estimateTokens()`.
 */
export function messageTokens(message: RequestMessage, family: ModelFamily): number {
	return weightTokens(messageWeight(message, family));
}

/** Weight of one message's text and images; signatures and IDs do not count. */
function messageWeight(message: RequestMessage, family: ModelFamily): number {
	switch (message.role) {
		case "system":
			return textWeight(systemMessageText(message), family);
		case "user":
		case "custom":
		case "toolResult":
			return contentWeight(message.content, family);
		case "assistant":
			return message.content.reduce((sum, block) => {
				switch (block.type) {
					case "text":
						return sum + textWeight(block.text, family);
					case "thinking":
						return sum + textWeight(block.thinking, family);
					case "toolCall":
						return sum + textWeight(block.name + JSON.stringify(block.arguments), family);
				}
			}, 0);
		case "bashExecution":
			// Pi leaves `!!` executions out of the context
			return message.excludeFromContext === true ? 0 : textWeight(message.command + message.output, family);
		case "branchSummary":
		case "compactionSummary":
			return textWeight(message.summary, family);
	}
}

/** Weight of string-or-block content with text and images. */
function contentWeight(
	content: string | ReadonlyArray<{ readonly type: string; readonly text?: string }>,
	family: ModelFamily,
): number {
	if (typeof content === "string")
		return textWeight(content, family);

	return content.reduce((sum, block) => {
		if (block.type === "image")
			return sum + IMAGE_TOKENS * TOKEN_WEIGHT;

		return sum + textWeight(block.text ?? "", family);
	}, 0);
}

/** Rate of one code unit outside encoded runs. */
function characterRate(code: number, rates: CharacterRates): number {
	if (code < 128)
		return DENSE_CODES[code] === 1 ? rates.dense : rates.other;
	if (code >= 0x400 && code <= 0x52f)
		return rates.cyrillic;
	if (code >= 0x370 && code <= 0x1cff)
		return rates.nonLatin;

	return isCjk(code) ? rates.cjk : rates.other;
}

/** Whether a code unit is CJK punctuation, kana, Han, Hangul, or a full-width form. */
function isCjk(code: number): boolean {
	return (code >= 0x3000 && code <= 0x30ff) ||
		(code >= 0x3400 && code <= 0x9fff) ||
		(code >= 0xac00 && code <= 0xd7af) ||
		(code >= 0xf900 && code <= 0xfaff) ||
		(code >= 0xff00 && code <= 0xffef);
}

/**
 * Weigh the wrapped lines that continue a run and the character after them,
 * then give all lines the encoded rate when together they qualify. Returns the
 * index of that character, so a caller never visits the lines again.
 */
function weighEncodedRun(text: string, first: CharacterSpan, weights: Uint8Array, rates: CharacterRates): number {
	const lines = [first, ...continuationLines(text, first)];
	const end = lines[lines.length - 1].end;
	for (let index = first.end; index <= end && index < text.length; index++)
		weights[index] = characterRate(text.charCodeAt(index), rates);

	const chars = lines.reduce((sum, line) => sum + line.end - line.start, 0);
	const encoded = chars >= MIN_ENCODED_CHARS &&
		lines.some((line) => hasMatch(text, line, /[0-9]/)) && lines.some((line) => hasMatch(text, line, /[A-Za-z]/));
	if (encoded) {
		for (const line of lines)
			weights.fill(rates.encoded, line.start, line.end);
	}

	return end;
}

/**
 * Following lines of line-wrapped data: whole lines of encoded characters as
 * long as the first, then at most one shorter last line. Empty when `first`
 * is no whole line. `_` and `-` rule out lists of file paths.
 */
function continuationLines(text: string, first: CharacterSpan): CharacterSpan[] {
	const lines: CharacterSpan[] = [];
	if ((first.start > 0 && text.charCodeAt(first.start - 1) !== LINE_FEED) || hasMatch(text, first, /[_-]/))
		return lines;

	const width = first.end - first.start;
	let previous = first;
	while (previous.end - previous.start === width) {
		const start = nextLineStart(text, previous.end);
		if (start === undefined)
			break;

		let end = start;
		while (end < text.length && end - start <= width && ENCODED_CODES[text.charCodeAt(end)] === 1)
			end++;
		const line = { start, end };
		const whole = end === text.length || nextLineStart(text, end) !== undefined;
		if (end === start || end - start > width || !whole || hasMatch(text, line, /[_-]/))
			break;
		lines.push(line);
		previous = line;
	}

	return lines;
}

/** Start of the next line when `end` is at an `LF` or `CRLF` line break. */
function nextLineStart(text: string, end: number): number | undefined {
	const feed = text.charCodeAt(end) === CARRIAGE_RETURN ? end + 1 : end;
	return text.charCodeAt(feed) === LINE_FEED ? feed + 1 : undefined;
}

/** Whether a range of the text holds a match. */
function hasMatch(text: string, span: CharacterSpan, pattern: RegExp): boolean {
	return pattern.test(text.slice(span.start, span.end));
}

/** Lookup table of the ASCII characters a pattern matches. */
function asciiTable(pattern: RegExp): Uint8Array {
	return Uint8Array.from({ length: 128 }, (_, code) => pattern.test(String.fromCharCode(code)) ? 1 : 0);
}
