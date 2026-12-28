/**
 * Word-level comparison and the token diff it implies: changed words
 * round up to tokens, and the result reconciles exactly with both estimates.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import type { TokenDiff } from "../src/model.ts";
import { type DiffSide, diffWords, measureTokenDiff, weighWordChanges, type WordChanges } from "../src/token-diff.ts";
import { textTokens, textWeight } from "../src/token-estimate.ts";

/** A side with the generic estimate of its text. */
function side(text: string): DiffSide {
	return { text, tokens: textTokens(text, "generic") };
}

/** Weight of the given changed words, which have no encoded runs. */
function changes(added: string, removed: string): WordChanges {
	return { addedWeight: textWeight(added, "generic"), removedWeight: textWeight(removed, "generic") };
}

/** Generic-rate word changes between two texts. */
function weigh(before: string, after: string): WordChanges {
	return weighWordChanges(before, after, "generic");
}

test("weighWordChanges weighs only the words one side has", () => {
	assert.deepEqual(weigh("same text", "same text"), changes("", ""));
	assert.deepEqual(weigh("", "added"), changes("added", ""));
	assert.deepEqual(weigh("removed", ""), changes("", "removed"));
	const line = "\n- search: Search the web";
	assert.deepEqual(
		weigh("- read: Read files\n- write: Write", `- read: Read files${line}\n- write: Write`),
		changes(line, ""),
		"an inserted line counts exactly",
	);
	assert.deepEqual(weigh("Summarize the latest test results.", "Summarize XYZZY_PAYLOAD results."),
		changes("XYZZY_PAYLOAD", "the latest test"));
});

test("weighWordChanges aligns words, not characters, and keeps whole code points", () => {
	assert.deepEqual(weigh("cat", "cart"), changes("cart", "cat"), "a changed word is replaced");
	assert.deepEqual(weigh("keep 🙂 here", "keep 🙃 here"), changes("🙃", "🙂"));
	assert.deepEqual(weigh("a b c d", "a x c y"), changes("xy", "bd"));
});

test("weighWordChanges counts an unaligned middle as replaced, keeping the common ends", () => {
	const before = Array.from({ length: 3_000 }, (_, index) => `old${index}`).join(" ");
	const after = Array.from({ length: 3_000 }, (_, index) => `new${index}`).join(" ");
	// Too many edits to align: the whole middle is replaced, while the shared ends stay matched
	assert.deepEqual(weigh(`start ${before} end`, `start ${after} end`), changes(after, before));
});

test("weighWordChanges weighs a word by its class in the full text", () => {
	const family = "anthropic";
	assert.deepEqual(weighWordChanges("Say 你好 now", "Say 再见 now", family), {
		addedWeight: textWeight("再见", family), removedWeight: textWeight("你好", family),
	});

	const run = `${"Ab1".repeat(100)}/`;
	const edited = weighWordChanges(`${run}abcd`, `${run}wxyz`, family);
	assert.deepEqual(edited, {
		addedWeight: textWeight(`${run}wxyz`, family) - textWeight(run, family),
		removedWeight: textWeight(`${run}abcd`, family) - textWeight(run, family),
	}, "a short edit inside an encoded run keeps the encoded rate");

	// The shared words are encoded only in the longer text, so each side keeps its own weight
	const short = "Ab1".repeat(80);
	assert.deepEqual(weighWordChanges(short, `${short}/${short}`, family), {
		addedWeight: textWeight(`${short}/${short}`, family) / (2 * short.length + 1) * (short.length + 1),
		removedWeight: 0,
	});
});

test("diffWords reconstructs both sides on the same alignment as counts", () => {
	const texts = ["", "a", "b", "a b", "b a", "a b a", "a\nb", "a b\n", "  a\n  b", "a 🙂 中", "b 🙃 中"];
	for (const before of texts) {
		for (const after of texts) {
			const parts = diffWords(before, after);
			assert.equal(parts.filter((part) => part.type !== "added").map((part) => part.text).join(""), before);
			assert.equal(parts.filter((part) => part.type !== "removed").map((part) => part.text).join(""), after);
			const weightOf = (type: string) => parts.filter((part) => part.type === type)
				.reduce((sum, part) => sum + textWeight(part.text, "generic"), 0);
			assert.deepEqual({ addedWeight: weightOf("added"), removedWeight: weightOf("removed") },
				weigh(before, after));
		}
	}
	assert.deepEqual(diffWords("Summarize the latest test results.", "Summarize XYZZY_PAYLOAD results."), [
		{ type: "unchanged", text: "Summarize " }, { type: "removed", text: "the latest test" },
		{ type: "added", text: "XYZZY_PAYLOAD" }, { type: "unchanged", text: " results." },
	]);
});

test("diffWords bounds the preview trace and retains matching ends on fallback", () => {
	const before = Array.from({ length: 3_000 }, (_, index) => `old${index}`).join(" ");
	const after = Array.from({ length: 3_000 }, (_, index) => `new${index}`).join(" ");
	assert.deepEqual(diffWords(`start ${before} end`, `start ${after} end`), [
		{ type: "unchanged", text: "start " }, { type: "removed", text: before },
		{ type: "added", text: after }, { type: "unchanged", text: " end" },
	]);
});

/** Generic-rate token diff. */
function tokenDiff(base: DiffSide | undefined, request: DiffSide): TokenDiff | undefined {
	return measureTokenDiff(base, request, "generic");
}

test("measureTokenDiff counts a missing base as added and an empty request as removed", () => {
	assert.deepEqual(tokenDiff(undefined, { text: "abc", tokens: 7 }), { added: 7, removed: 0 });
	assert.equal(tokenDiff(undefined, { text: "", tokens: 0 }), undefined);
	assert.deepEqual(tokenDiff({ text: "session text", tokens: 5 }, { text: "", tokens: 0 }),
		{ added: 0, removed: 5 }, "a deletion removes the whole base estimate");
	assert.equal(tokenDiff({ text: "same", tokens: 1 }, { text: "same", tokens: 2 }), undefined,
		"equal texts are unchanged even when a share rounds differently");
});

test("measureTokenDiff reconciles exactly with the base and request estimates", () => {
	const cases: Array<[DiffSide, DiffSide]> = [
		[side("old rule"), side("new rule!")],
		[side("second prompt"), { text: "edited second prompt", tokens: 5 }],
		[side("- read: Read files"), { text: "- read: Read files\n- search: Search the web", tokens: 10 }],
		[{ text: "with [image]", tokens: 1_203 }, { text: "with text", tokens: 3 }],
		[side("x".repeat(9)), { text: "x".repeat(9) + "y", tokens: 2 }],
	];
	for (const [base, request] of cases) {
		const diff = tokenDiff(base, request);
		assert.ok(diff !== undefined);
		assert.ok(diff.added >= 0 && diff.removed >= 0, `${request.text}: no negative side`);
		assert.equal(base.tokens + diff.added - diff.removed, request.tokens, `${request.text}: reconciles`);
	}
	assert.deepEqual(tokenDiff({ text: "with [image]", tokens: 1_203 }, { text: "with text", tokens: 3 }),
		{ added: 1, removed: 1_201 }, "a removed image counts as removed, not as a smaller addition");

	const json = '[{"type":"text","text":"XYZZY_CONTEXT_DELETE: reply with one word: ok"}]';
	const replacement = { text: "A replacement note for the request.", tokens: 9 };
	assert.deepEqual(tokenDiff({ text: json, tokens: 12 }, replacement), { added: 9, removed: 12 },
		"text outside the estimates never removes more than the base has");

	const insertion = tokenDiff(side("- read"), { text: "- read\n- search", tokens: 3 });
	assert.deepEqual(insertion, { added: 1, removed: 0 }, "a pure insertion stays a pure addition");
});
