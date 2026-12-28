/**
 * Token estimates by character class and model family. Expected values name the
 * class rates of doc/architecture/estimation.md in hundredths of a token.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import type { RequestMessage } from "../src/snapshot.ts";
import {
	allocateWeightTokens,
	characterWeights,
	messageTokens,
	type ModelFamily,
	modelFamily,
	sumWeights,
	textTokens,
	textWeight,
} from "../src/token-estimate.ts";

/** Documented rates: encoded, CJK, dense, Cyrillic, non-Latin, other. */
const RATES: Readonly<Record<ModelFamily, readonly number[]>> = {
	anthropic: [95, 110, 110, 36, 75, 30],
	openai: [68, 80, 70, 28, 36, 17],
	generic: [72, 65, 95, 30, 42, 16],
};
const [ENCODED, , DENSE, , , OTHER] = RATES.generic;

/** Encoded text of the given length, with letters and digits. */
function encoded(length: number): string {
	return "aGVsbG8gd29ybGQ1".repeat(Math.ceil(length / 16)).slice(0, length);
}

/** Generic weight, where the classes matter and the family does not. */
function weigh(text: string): number {
	return textWeight(text, "generic");
}

test("model families follow the model ID, whatever provider hosts it", () => {
	assert.equal(modelFamily("claude-opus-5-6"), "anthropic");
	assert.equal(modelFamily("eu.anthropic.Claude-Sonnet-5-6-v1:0"), "anthropic");
	assert.equal(modelFamily("openai/gpt-6.3-astra"), "openai");
	assert.equal(modelFamily("qwen4-35b-a3b"), "generic");
	assert.equal(modelFamily(undefined), "generic");
});

test("every family weighs each class at its documented rate", () => {
	for (const family of ["anthropic", "openai", "generic"] as const) {
		const samples = [encoded(256), "中文かなカナ한글。，", "0129{}[]:;+/=_-", "Привет", "Ελλάδαשלוםไทย", "Text é — \n\t🙂"];
		assert.deepEqual(samples.map((text) => textWeight(text, family)),
			samples.map((text, index) => text.length * RATES[family][index]), family);
	}
});

test("one text can mix classes, and only the final estimate rounds", () => {
	assert.equal(weigh("Hi 你好 42"), 4 * OTHER + 2 * 65 + 2 * DENSE);
	assert.equal(textTokens("", "generic"), 0);
	assert.equal(textTokens("a", "generic"), 1);
	assert.equal(textTokens("a".repeat(25), "generic"), 4, "an exact sum does not round up");
	assert.equal(textTokens("a".repeat(26), "generic"), 5);
});

test("an encoded run needs 256 characters, a letter, and a digit", () => {
	assert.equal(weigh(encoded(256)), 256 * ENCODED);
	assert.ok(weigh(encoded(255)) < 255 * ENCODED);
	assert.equal(weigh("a".repeat(400)), 400 * OTHER, "letters alone");
	assert.equal(weigh("=".repeat(400)), 400 * DENSE, "a separator");
	assert.equal(weigh("7".repeat(400)), 400 * DENSE, "digits alone");

	const quoted = `{"data": "${encoded(300)}"}`;
	assert.equal(weigh(quoted), weigh('{"data": ""}') + 300 * ENCODED, "surrounding text keeps its own classes");
	assert.equal(weigh(`${encoded(300)} ${encoded(100)}`), 300 * ENCODED + weigh(` ${encoded(100)}`));
});

test("line-wrapped data counts as one run with either line break", () => {
	for (const lineBreak of ["\n", "\r\n"]) {
		const lines = [encoded(76), encoded(76), encoded(76), encoded(40)];
		assert.equal(weigh(lines.join(lineBreak)), 268 * ENCODED + 3 * lineBreak.length * OTHER);
		const pem = `-----BEGIN KEY-----${lineBreak}${lines.join(lineBreak)}${lineBreak}-----END KEY-----`;
		assert.equal(weigh(pem), weigh("-----BEGIN KEY----------END KEY-----") + 268 * ENCODED
			+ 5 * lineBreak.length * OTHER, "the frame around the data is no part of it");
	}
});

test("lines join only when they look like wrapped data", () => {
	/** Weight without joining: every line on its own. */
	const separate = (lines: readonly string[]) => lines.reduce((sum, line) => sum + weigh(line), 0)
		+ (lines.length - 1) * OTHER;
	const cases: Readonly<Record<string, readonly string[]>> = {
		"lines below 60 characters": Array.from({ length: 10 }, () => encoded(59)),
		"lines of different lengths": [encoded(61), encoded(70), encoded(80), encoded(90)],
		"path lists": Array.from({ length: 10 }, (_, index) =>
			`src/some-directory/another_directory/one-more-directory/components/file${index}`),
		"lines with other characters": Array.from({ length: 10 }, () => `${encoded(70)}.`),
		"long separators": Array.from({ length: 10 }, () => "=".repeat(80)),
	};
	for (const [name, lines] of Object.entries(cases))
		assert.equal(weigh(lines.join("\n")), separate(lines), name);

	const wrapped = Array.from({ length: 4 }, () => encoded(76)).join("\n");
	assert.equal(weigh(`${wrapped}\nDone`), weigh(`${wrapped}\n`) + 4 * ENCODED, "a short last line belongs to the data");
	assert.equal(weigh(`${wrapped}\nThe end`), weigh(`${wrapped}\n`) + 7 * OTHER, "a line of text does not");
});

test("long unwrapped line lists take linear time", () => {
	// Each line starts a candidate run; rescanning the rest for every line would take minutes
	const text = Array.from({ length: 20_000 }, () => "a".repeat(80)).join("\n");
	const started = performance.now();
	assert.equal(weigh(text), text.length * OTHER);
	assert.ok(performance.now() - started < 5_000);
});

test("character weights keep the class each part has in the whole text", () => {
	const text = `ab ${encoded(300)}`;
	const weights = characterWeights(text, "generic");
	assert.equal(weights.length, text.length);
	assert.equal(sumWeights(weights), weigh(text));
	assert.equal(sumWeights(weights, 0, 3), 3 * OTHER);
	assert.equal(sumWeights(weights, 3, 103), 100 * ENCODED, "100 characters alone would not be encoded");
});

test("pooled weights round up once, and the largest fractions take the rounding", () => {
	assert.deepEqual(allocateWeightTokens([80, 80]), [1, 1]);
	assert.deepEqual(allocateWeightTokens([110, 190, 100]), [1, 2, 1]);
	assert.deepEqual(allocateWeightTokens([10, 20, 20]), [0, 1, 0]);
	assert.deepEqual(allocateWeightTokens([]), []);
});

test("message estimates count text and images, not signatures or IDs", () => {
	const image = { type: "image" as const, data: encoded(4_000), mimeType: "image/png" };
	const user: RequestMessage = { role: "user", content: [{ type: "text", text: "Hello" }, image], timestamp: 1 };
	assert.equal(messageTokens(user, "generic"), 1_200 + textTokens("Hello", "generic"));

	const assistant: RequestMessage = {
		role: "assistant", api: "anthropic-messages", provider: "anthropic", model: "claude-test", stopReason: "toolUse",
		timestamp: 2, content: [
			{ type: "thinking", thinking: "Plan", thinkingSignature: encoded(4_000) },
			{ type: "text", text: "Reading" },
			{ type: "toolCall", id: encoded(64), name: "read", arguments: { path: "a.ts" } },
		],
		usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0,
			cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
	};
	assert.equal(messageTokens(assistant, "anthropic"), textTokens('PlanReadingread{"path":"a.ts"}', "anthropic"));
});
