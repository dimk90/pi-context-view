/**
 * Word-level comparison of two texts and the token diff it implies. Pure
 * string logic shared by the Injections composition; no pi access.
 */
import type { TokenDiff } from "./model.ts";
import { characterWeights, type ModelFamily, sumWeights, weightTokens } from "./token-estimate.ts";

/** A word, a whitespace run, or one other character; together they cover the whole text. */
const WORD_PATTERN = /\s+|[\p{L}\p{N}_]+|[^\s\p{L}\p{N}_]/gu;

/**
 * Edit steps after which the comparison stops aligning and counts the rest as
 * replaced. Unrelated texts, such as a forced prompt against pi's, would
 * otherwise cost time proportional to their length times their edit distance.
 */
const MAX_EDIT_STEPS = 2_000;

/**
 * Weight of the words a comparison found only in one of two texts, in the
 * units of `characterWeights()`: each word keeps the rate it has in its text.
 */
export interface WordChanges {
	/** Weight of the words only in the later text. */
	readonly addedWeight: number;
	/** Weight of the words only in the earlier text. */
	readonly removedWeight: number;
}

/** One contiguous run in a word comparison; joining each side reconstructs its exact text. */
export interface WordDiffPart {
	readonly type: "unchanged" | "added" | "removed";
	readonly text: string;
}

/** Text and token estimate of one side of a comparison. */
export interface DiffSide {
	readonly text: string;
	readonly tokens: number;
}

/**
 * Tokens `request` gained and lost against `base`, or undefined when neither
 * changed a token. No base means everything was added, and equal texts mean
 * no change, even when a share of a larger estimate rounds differently.
 * Otherwise a word-level comparison supplies the changed words, whose weight
 * rounds up to tokens, and any rounding difference goes to the side with changed
 * words, so that base tokens plus `added` minus `removed` equals the
 * request tokens. An empty request with no tokens removes the whole base, and
 * no diff removes more than the base or adds more than the request has.
 */
export function measureTokenDiff(
	base: DiffSide | undefined,
	request: DiffSide,
	family: ModelFamily,
): TokenDiff | undefined {
	if (base === undefined)
		return nonEmptyDiff({ added: request.tokens, removed: 0 });
	if (base.text === request.text)
		return undefined;

	const changes = weighWordChanges(base.text, request.text, family);

	return nonEmptyDiff(reconcileTokens(base.tokens, request.tokens, changes));
}

/**
 * Weight of the words only in `before` or only in `after`, aligned with Myers'
 * shortest edit script after matching the common ends. A difference too large
 * to align within `MAX_EDIT_STEPS` counts its whole middle as replaced.
 */
export function weighWordChanges(before: string, after: string, family: ModelFamily): WordChanges {
	if (before === after)
		return { addedWeight: 0, removedWeight: 0 };

	const words = comparisonWords(before, after);
	const beforeWeights = wordWeights(words.before, words.prefix.length, characterWeights(before, family));
	const afterWeights = wordWeights(words.after, words.prefix.length, characterWeights(after, family));
	const kept = alignWords(words.before, words.after, { before: beforeWeights, after: afterWeights });

	return {
		addedWeight: sumOf(afterWeights) - kept.after,
		removedWeight: sumOf(beforeWeights) - kept.before,
	};
}

/**
 * Word runs on the same path used by token estimates, with a bounded Myers
 * trace retained only for previews. An unalignable middle is a replacement.
 */
export function diffWords(before: string, after: string): WordDiffPart[] {
	if (before === after)
		return before.length === 0 ? [] : [{ type: "unchanged", text: before }];

	const words = comparisonWords(before, after);
	const trace: Int32Array[] = [];
	alignWords(words.before, words.after, undefined, trace);

	const middle = trace.length === 0
		? [{ type: "removed" as const, text: words.before.join("") },
			{ type: "added" as const, text: words.after.join("") }]
		: traceParts(words.before, words.after, trace);
	const parts: WordDiffPart[] = [];
	for (const part of [{ type: "unchanged" as const, text: words.prefix }, ...middle,
		{ type: "unchanged" as const, text: words.suffix }]) {
		if (part.text.length === 0)
			continue;

		const previous = parts.at(-1);
		if (previous?.type === part.type)
			parts[parts.length - 1] = { type: part.type, text: previous.text + part.text };
		else
			parts.push(part);
	}

	return parts;
}

/** Tokenized middle after stripping identical ends, shared by counts and previews. */
interface ComparisonWords {
	readonly before: readonly string[];
	readonly after: readonly string[];
	readonly prefix: string;
	readonly suffix: string;
}

/** Strip common ends before running the bounded comparison. */
function comparisonWords(before: string, after: string): ComparisonWords {
	const beforeWords = before.match(WORD_PATTERN) ?? [];
	const afterWords = after.match(WORD_PATTERN) ?? [];
	let start = 0;
	while (start < beforeWords.length && start < afterWords.length && beforeWords[start] === afterWords[start])
		start++;

	let beforeEnd = beforeWords.length;
	let afterEnd = afterWords.length;
	while (beforeEnd > start && afterEnd > start && beforeWords[beforeEnd - 1] === afterWords[afterEnd - 1]) {
		beforeEnd--;
		afterEnd--;
	}

	return {
		before: beforeWords.slice(start, beforeEnd), after: afterWords.slice(start, afterEnd),
		prefix: beforeWords.slice(0, start).join(""), suffix: beforeWords.slice(beforeEnd).join(""),
	};
}

/** Weight of each middle word, which starts at `start` in its text. */
function wordWeights(words: readonly string[], start: number, weights: Uint8Array): number[] {
	let offset = start;

	return words.map((word) => {
		const weight = sumWeights(weights, offset, offset + word.length);
		offset += word.length;

		return weight;
	});
}

/** Sum of a list of weights. */
function sumOf(weights: readonly number[]): number {
	return weights.reduce((sum, weight) => sum + weight, 0);
}

/** Word weights of both sides; equal words can differ, such as one inside an encoded run on one side. */
interface SideWeights {
	readonly before: readonly number[];
	readonly after: readonly number[];
}

/**
 * Weight on each side of the words Myers' shortest edit script keeps in both
 * sequences, or 0 when it needs more than `MAX_EDIT_STEPS`. Each diagonal
 * remembers the kept weights of its furthest path. Only previews request a
 * trace, and they need no weights; counts keep linear working memory. A
 * failed alignment clears the trace.
 */
function alignWords(
	before: readonly string[],
	after: readonly string[],
	weights: SideWeights | undefined,
	trace?: Int32Array[],
): { readonly before: number; readonly after: number } {
	const n = before.length;
	const m = after.length;
	if (n === 0 || m === 0)
		return { before: 0, after: 0 };

	const maxSteps = Math.min(n + m, MAX_EDIT_STEPS);
	const offset = maxSteps + 1;
	// Search state per diagonal k = x - y:
	//   furthest[offset + k]     the furthest x reached on diagonal k
	//   keptBefore[offset + k]   its kept weight in `before`
	//   keptAfter[offset + k]    its kept weight in `after`
	const furthest = new Int32Array(2 * offset + 1);
	const keptBefore = new Float64Array(2 * offset + 1);
	const keptAfter = new Float64Array(2 * offset + 1);
	for (let steps = 0; steps <= maxSteps; steps++) {
		for (let k = -steps; k <= steps; k += 2) {
			const insertion = k === -steps || (k !== steps && furthest[offset + k - 1] < furthest[offset + k + 1]);
			const from = offset + (insertion ? k + 1 : k - 1);
			let x = insertion ? furthest[from] : furthest[from] + 1;
			let y = x - k;
			let beforeWeight = keptBefore[from];
			let afterWeight = keptAfter[from];
			while (x < n && y < m && before[x] === after[y]) {
				beforeWeight += weights?.before[x] ?? 0;
				afterWeight += weights?.after[y] ?? 0;
				x++;
				y++;
			}
			furthest[offset + k] = x;
			keptBefore[offset + k] = beforeWeight;
			keptAfter[offset + k] = afterWeight;
			if (x >= n && y >= m) {
				trace?.push(furthest.slice(offset - steps, offset + steps + 1));
				return { before: beforeWeight, after: afterWeight };
			}
		}
		trace?.push(furthest.slice(offset - steps, offset + steps + 1));
	}
	if (trace !== undefined)
		trace.length = 0;

	return { before: 0, after: 0 };
}

/** Walk a successful Myers trace backward, then restore word order. */
function traceParts(before: readonly string[], after: readonly string[], trace: readonly Int32Array[]): WordDiffPart[] {
	const parts: WordDiffPart[] = [];
	let x = before.length;
	let y = after.length;
	for (let steps = trace.length - 1; steps > 0; steps--) {
		const previous = trace[steps - 1];
		const k = x - y;
		const offset = steps - 1;
		const insertion = k === -steps || (k !== steps && previous[offset + k - 1] < previous[offset + k + 1]);
		const previousK = insertion ? k + 1 : k - 1;
		const previousX = previous[offset + previousK];
		const previousY = previousX - previousK;
		while (x > previousX && y > previousY) {
			parts.push({ type: "unchanged", text: before[--x] });
			y--;
		}
		parts.push(insertion ? { type: "added", text: after[--y] } : { type: "removed", text: before[--x] });
	}
	while (x > 0 && y > 0) {
		parts.push({ type: "unchanged", text: before[--x] });
		y--;
	}

	return parts.reverse();
}

/**
 * Round changed words up to tokens, then give the difference to the base
 * estimate to the side with changed words, so the result reconciles
 * exactly. An image, for example, changes the estimate far more than its text.
 * Text the estimates leave out, such as the JSON around a message's content
 * blocks, can weigh more in changed words than either side has tokens; the
 * diff then replaces the whole base.
 */
function reconcileTokens(baseTokens: number, requestTokens: number, changes: WordChanges): TokenDiff {
	let added = weightTokens(changes.addedWeight);
	let removed = weightTokens(changes.removedWeight);
	const error = requestTokens - baseTokens - (added - removed);
	if (error > 0) {
		const cut = changes.addedWeight > 0 ? 0 : Math.min(error, removed);
		removed -= cut;
		added += error - cut;
	} else if (error < 0) {
		const cut = changes.removedWeight > 0 ? 0 : Math.min(-error, added);
		added -= cut;
		removed += -error - cut;
	}
	if (added > requestTokens || removed > baseTokens)
		return { added: requestTokens, removed: baseTokens };

	return { added, removed };
}

/** The diff, or undefined when it neither adds nor removes a token. */
function nonEmptyDiff(diff: TokenDiff): TokenDiff | undefined {
	return diff.added === 0 && diff.removed === 0 ? undefined : diff;
}
