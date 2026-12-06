import assert from "node:assert/strict";
import { test } from "node:test";

import type { Theme } from "@earendil-works/pi-coding-agent";
import { visibleWidth } from "@earendil-works/pi-tui";

import {
	AUTO_COMPACT_BUFFER_CATEGORY_ID,
	type CategoryColors,
	DEFAULT_CATEGORY_COLORS,
	DEFAULT_ICON_STYLE_NAME,
	DEFAULT_ICON_STYLES,
	DEFAULT_MAP_SIZE,
	FREE_SPACE_CATEGORY_ID,
	type IconStyles,
	type MapSize,
} from "../src/config.ts";
import type { ContextUsageSnapshot } from "../src/model.ts";
import { formatPercent, formatTokens, UsageView, type UsageViewInput } from "../src/ui/usage-view.ts";
import { colorize } from "../src/ui/color.ts";
import { type CopyActions, copiedNotice, type ScheduleTimeout } from "../src/ui/copy.ts";
import {
	descriptionNoteLines, emptyPreviewNote, probingDisabledNote, thinkingNote, usageNote,
} from "../src/ui/notes.ts";
import {
	assertFrame,
	containsBlock,
	createTheme,
	frameText,
	stripSgr,
	stripStyle,
	wholeOrAbsent,
} from "./harness/frame.ts";
import { mouseEvent, wheelEvent } from "./harness/mouse.ts";

/** Render the overview independently of the dashboard's layout and collapse decision. */
function usageDescription(width = 1_000): string[] {
	return descriptionNoteLines(createTheme(), usageNote(), width);
}

/** Render the reasoning explanation independently of the preview that must retain it. */
function thinkingDescription(width = 1_000): string[] {
	return descriptionNoteLines(createTheme(), thinkingNote(), width);
}

/** Usage fixture with pi-reported metadata and representative categories. */
function usage(tokens = 43_800): ContextUsageSnapshot {
	return {
		computedAt: new Date("2026-07-11T12:00:00Z"),
		modelLabel: "claude-opus-4-8",
		reported: { tokens, contextWindow: 1_000_000, percent: tokens / 10_000 },
		categories: [
			{ id: "system-prompt", label: "System Prompt", tokens: 3_700 },
			{ id: "context-files", label: "Instruction Files", tokens: 1_500 },
			{ id: "skills", label: "Skills", tokens: 1_000 },
			{ id: "built-in-tools", label: "Built-in Tools", tokens: 11_800 },
			{ id: "custom-tools", label: "Custom Tools", tokens: 1_000 },
			{ id: "mcp-tools", label: "MCP Tools", tokens: 1_200 },
			{ id: "user-messages", label: "User Messages", tokens: 3_000 },
			{ id: "assistant-messages", label: "Assistant Messages", tokens: 4_000 },
			{ id: "assistant-thinking", label: "Assistant Thinking", tokens: 2_000 },
			{ id: "tool-calls", label: "Tool Calls", tokens: 4_000 },
			{
				id: "tool-output",
				label: "Tool Output",
				tokens: 5_000,
				children: [
					{
						id: "tool-result:read",
						label: "read",
						tokens: 3_000,
						entries: [
							{
								timestamp: Date.UTC(2026, 6, 11, 14, 2, 19),
								breadcrumb: ["read"],
								tokens: 3_000,
								text: "read result content line\nsecond line",
							},
						],
					},
					{
						id: "tool-result:web_search",
						label: "web_search",
						tokens: 2_000,
						entries: [
							{
								timestamp: Date.UTC(2026, 6, 11, 14, 2, 11),
								breadcrumb: ["web_search"],
								tokens: 2_000,
								text: "search result content",
							},
						],
					},
				],
			},
			{ id: "extensions", label: "Extensions", tokens: 600 },
			{ id: "compacted-data", label: "Compacted Data", tokens: 5_000 },
		],
		estimatedTokens: 43_800,
	};
}

/** Build a view over the built-in colors, map size, and icon styles unless a test overrides them. */
function createView(
	theme: Theme,
	input: Omit<UsageViewInput, "categoryColors" | "mapSize" | "iconStyles" | "iconStyleName"> & {
		readonly categoryColors?: CategoryColors;
		readonly mapSize?: MapSize;
		readonly iconStyles?: IconStyles;
		readonly iconStyleName?: string;
	},
	done: (result: undefined) => void,
	getTerminalRows?: () => number,
	actions?: CopyActions,
): UsageView {
	const colors = input.categoryColors ?? DEFAULT_CATEGORY_COLORS;
	const mapSize = input.mapSize ?? DEFAULT_MAP_SIZE;

	const iconStyles = input.iconStyles ?? DEFAULT_ICON_STYLES;
	const iconStyleName = input.iconStyleName ?? DEFAULT_ICON_STYLE_NAME;

	return new UsageView(
		theme,
		{ ...input, categoryColors: colors, mapSize, iconStyles, iconStyleName },
		done,
		getTerminalRows,
		actions,
	);
}

test("UsageView renders the 16x16 map and matching category legend with semantic colors", () => {
	// Tall enough for the whole legend to sit beside the map without scrolling
	const theme = createTheme();
	const view = createView(theme, { usage: usage(), mapSize: { columns: 16, rows: 16 } }, () => {}, () => 100);
	const lines = view.render(80);
	const plain = lines.map(stripSgr);

	assert.equal(lines.length, 100);
	assert.match(plain[2] ?? "", /^Context Usage\s+claude-opus-4-8 · 43\.8k\/1M \(4\.4%\)$/);
	assert.ok(lines[2]?.includes(theme.fg("accent", theme.bold("Context Usage"))));
	assert.ok(lines[2]?.includes(theme.getFgAnsi("muted") + "claude-opus-4-8"));
	assert.doesNotMatch(plain[2] ?? "", /\btokens\b|Model:/);
	assert.match(plain[4] ?? "", /^[■◧▦⛶]( [■◧▦⛶]){15}\s+Category:$/);
	// The key trails the more important legend, separated by one empty detail row
	const mapKeyIndex = plain.findIndex((line) => line.includes("Map:"));
	assert.ok(mapKeyIndex > plain.findIndex((line) => line.includes("Free Space")));
	assert.match(plain[mapKeyIndex - 2] ?? "", /⛶ Free Space/);
	// The default map ends above the key, leaving its separator row empty
	assert.equal(plain[mapKeyIndex - 1]?.trim(), "");
	assert.match(plain[mapKeyIndex] ?? "", /\s+Map:$/);
	assert.match(plain[mapKeyIndex + 1] ?? "", /\s+■ - \S.+/);
	assert.match(plain[mapKeyIndex + 2] ?? "", /\s+◧ - \S.+/);
	assert.match(plain[mapKeyIndex + 3] ?? "", /\s+⛶ - Block Size: 3\.9k \(0\.4%\)$/);
	assert.doesNotMatch(plain[mapKeyIndex] ?? "", /Compacted|Free/);
	// The block size stays muted at Window scale; only the Fit toggle highlights it
	assert.ok(lines[mapKeyIndex + 3]?.includes(theme.fg("muted", "3.9k (0.4%)")));
	assert.equal(plain.filter((line) => /^[■◧▦⛶]( [■◧▦⛶]){15}/.test(line)).length, 16);
	assert.ok(plain.some((line) => /■ System Prompt \.{2,}\s+3\.7k\s+0\.4%/.test(line)));
	assert.ok(plain.some((line) => /■ Tool Output \.{2,}\s+5k\s+0\.5%/.test(line)));
	assert.ok(plain.some((line) => /⛶ Free Space \.{2,}\s+956\.2k\s+96%/.test(line)));
	for (const category of usage().categories) {
		const color = DEFAULT_CATEGORY_COLORS.get(category.id);
		assert.ok(color !== undefined);

		const marker = category.id === "compacted-data" ? "▦" : "■";
		assert.ok(lines.some((line) => line.includes(colorize(theme, color, marker))),
			`missing category color for ${category.id}`);
	}
	assert.ok(lines.some((line) => line.includes(theme.fg("dim", "⛶"))));

	const valueColumns = [
		["System Prompt", "3.7k"],
		["Built-in Tools", "11.8k"],
		["Instruction Files", "1.5k"],
		["Tool Output", "5k"],
		["Free Space", "956.2k"],
	].map(([label, value]) => {
		const line = plain.find((candidate) => candidate.includes(label));
		assert.ok(line !== undefined);

		return line.indexOf(value);
	});
	assert.equal(new Set(valueColumns).size, 1);

	// Percentages are matched through their labels: the map key also carries one
	const percentColumns = [
		["System Prompt", "0.4%"],
		["Built-in Tools", "1.2%"],
		["Instruction Files", "0.1%"],
		["Tool Output", "0.5%"],
		["Free Space", "96%"],
	].map(([label, percent]) => {
		const line = plain.find((candidate) => candidate.includes(label));
		assert.ok(line !== undefined);

		return line.indexOf(percent);
	});
	assert.equal(new Set(percentColumns).size, 1);

	const instructionsLine = plain.find((line) => line.includes("Instruction Files"));
	assert.match(instructionsLine ?? "", /Instruction Files \.{2,}\s+1\.5k/);

	const descriptionIndex = plain.findIndex((line) => line.trim() === stripSgr(usageDescription(80)[0] ?? "").trim());
	const hintsIndex = plain.findIndex((line) => line.includes("Enter Preview"));
	assert.ok(descriptionIndex > 0 && hintsIndex > descriptionIndex);
	assert.ok(containsBlock(lines, usageDescription(80)));
	assert.ok(lines[descriptionIndex]?.includes(theme.getFgAnsi("dim")));
	for (const key of ["Enter", "Z", "P"])
		assert.ok(plain[hintsIndex]?.includes(key));
	assert.ok(lines[hintsIndex]?.includes(theme.fg("muted", "Enter")));
	assert.ok(lines[hintsIndex]?.includes(theme.getFgAnsi("dim")));

	// The first category row starts selected: fixed-column accent cursor and accent label/values
	const selectedRow = lines.find((line) => stripSgr(line).includes("→ "));
	assert.ok(selectedRow !== undefined);
	assert.match(stripSgr(selectedRow), /→ ■ System Prompt \.{2,}/);
	assert.ok(selectedRow.includes(theme.fg("accent", "→ ")));
	assert.ok(selectedRow.includes(theme.fg("accent", "System Prompt")));
	assert.ok(selectedRow.includes(theme.getFgAnsi("dim")));
	assert.ok(selectedRow.includes(theme.fg("accent", "3.7k")));
	assert.doesNotMatch(selectedRow, /\u001b\[48;/);
});

test("UsageView renders a configured map size and clamps it to the viewport", () => {
	const mapSize = { columns: 20, rows: 24 };
	const view = createView(createTheme(), { usage: usage(), mapSize }, () => {}, () => 60);
	const plain = view.render(100).map(stripSgr);

	assert.equal(plain.filter((line) => /^[■◧▦⛶]( [■◧▦⛶]){19}/.test(line)).length, 24);
	// Block Size follows the configured geometry: 1M over 480 cells
	assert.ok(plain.some((line) => line.endsWith("⛶ - Block Size: 2.1k (0.2%)")));

	// A short terminal rebuilds the map with fewer rows instead of cropping its tail
	const short = createView(createTheme(), { usage: usage(), mapSize }, () => {}, () => 20);
	const shortPlain = short.render(100).map(stripSgr);
	assert.equal(shortPlain.filter((line) => /^[■◧▦⛶]( [■◧▦⛶]){19}/.test(line)).length, 12);

	// A narrow terminal drops columns, leaving the legend its minimum width
	const wide = createView(
		createTheme(),
		{ usage: usage(), mapSize: { columns: 40, rows: 10 } },
		() => {},
		() => 40,
	);
	const widePlain = wide.render(60).map(stripSgr);
	const mapLines = widePlain.filter((line) => /^[■◧▦⛶]{26}\s/.test(line));
	assert.equal(mapLines.length, 10);
	assert.ok(
		widePlain.some((line) => /→ ■ System Prompt \.* 3\.7k\s+0\.4%$/.test(line)),
		"the legend keeps whole labels and both value columns",
	);
});

test("UsageView draws the map, legend, and map key with the configured icon style", () => {
	const icons = { buffer: "B", free: "F", partial: "P", full: "O", compacted: "C" };
	const configuredUsage = { ...usage(), autoCompactReserveTokens: 100_000 };
	const input = { usage: configuredUsage, iconStyles: new Map([["Mine", icons]]), iconStyleName: "Mine" };
	const plain = createView(createTheme(), input, () => {}, () => 100)
		.render(80)
		.map(stripSgr);

	const mapCells = plain.filter((line) => /^[BFPOC]( [BFPOC]){15}/.test(line))
		.flatMap((line) => line.slice(0, 31).split(" "));
	assert.equal(mapCells.length, 256);
	for (const glyph of [icons.buffer, icons.free, icons.full])
		assert.ok(mapCells.includes(glyph), glyph);

	assert.ok(plain.some((line) => line.includes("O System Prompt ")));
	assert.ok(plain.some((line) => line.includes("B Auto-Compact Buffer ")));
	assert.ok(plain.some((line) => line.includes("F Free Space ")));
	assert.ok(plain.some((line) => /\s+O - \S/.test(line)));
	assert.ok(plain.some((line) => /\s+P - \S/.test(line)));
	assert.ok(plain.some((line) => /\s+F - Block Size: /.test(line)));
});

test("UsageView applies configured colors to category, buffer, and free-space markers", () => {
	const categoryColors = new Map(DEFAULT_CATEGORY_COLORS);
	categoryColors.set("system-prompt", "success");
	// A literal color must reach the same markers a theme color does
	categoryColors.set("tool-output", "#80ff01");
	categoryColors.set(AUTO_COMPACT_BUFFER_CATEGORY_ID, "warning");
	categoryColors.set(FREE_SPACE_CATEGORY_ID, "error");

	const configuredUsage = { ...usage(), autoCompactReserveTokens: 100_000 };
	const theme = createTheme();
	const view = createView(theme, { usage: configuredUsage, categoryColors }, () => {}, () => 100);
	const lines = view.render(80);
	const plain = lines.map(stripSgr);

	const promptLine = plain.findIndex((line) => line.includes("System Prompt"));
	const outputLine = plain.findIndex((line) => line.includes("Tool Output"));
	const bufferLine = plain.findIndex((line) => line.includes("Auto-Compact Buffer"));
	const freeLine = plain.findIndex((line) => line.includes("Free Space"));
	assert.notEqual(promptLine, -1);
	assert.notEqual(bufferLine, -1);
	assert.notEqual(freeLine, -1);
	assert.ok(lines[promptLine]?.includes(theme.fg("success", "■")));
	assert.ok(lines[outputLine]?.includes(colorize(theme, "#80ff01", "■")));
	assert.ok(lines[bufferLine]?.includes(theme.fg("warning", "⛝")));
	assert.ok(lines[freeLine]?.includes(theme.fg("error", "⛶")));

	const mapLines = lines.filter((line) => /^[■◧▦⛝⛶]/.test(stripSgr(line)));
	assert.ok(mapLines.some((line) => line.includes(theme.fg("success", "■"))));
	assert.ok(mapLines.some((line) => ["■", "◧"].some((marker) => line.includes(colorize(theme, "#80ff01", marker)))));
	assert.ok(mapLines.some((line) => line.includes(theme.fg("warning", "⛝"))));
	assert.ok(mapLines.some((line) => line.includes(theme.fg("error", "⛶"))));
});

test("UsageView renders sanitized notices above the dashboard and caps the block", () => {
	const view = createView(
		createTheme(),
		{
			usage: usage(),
			notices: [
				"Ignoring unknown pi-context-view.json key \"mapSize\".",
				"Ignoring unknown pi-context-view.json key \u001b[31m\"evil\"\u001b[0m.",
				"Ignoring invalid color for \"skillsColor\". Expected a theme color name or a hex value.",
				"Ignoring unknown pi-context-view.json key \"mapColor\".",
			],
		},
		() => {},
		() => 34,
	);
	const lines = view.render(80);
	const plain = lines.map(stripSgr);

	assert.equal(lines.length, 34);
	assert.equal(plain[4], "  Ignoring unknown pi-context-view.json key \"mapSize\".");
	assert.equal(plain[5], "  Ignoring unknown pi-context-view.json key \"evil\".");
	assert.equal(plain[6], "  … +2 more");
	assert.equal(plain[7], "", "a blank row separates the notices from the dashboard");
	// Notices are warning-colored and stripped of escapes carried in configuration text
	assert.ok(lines[4]?.includes(createTheme().getFgAnsi("warning")));
	assert.doesNotMatch(lines[5] ?? "", /\u001b\[31m/);
	assert.ok(!plain.some((line) => line.includes("skillsColor")));
	assert.ok(plain.some((line) => /^[■◧▦⛶]( [■◧▦⛶]){15}/.test(line)));
});

test("UsageView explains disabled probing in its description, not as a notice", () => {
	const theme = createTheme();
	const view = createView(theme, { usage: usage(), probingDisabled: true }, () => {}, () => 60);
	const lines = view.render(100);
	const plain = lines.map(stripSgr);
	assertFrame(lines, 100, 60);
	assert.ok(containsBlock(lines, usageDescription(100)));
	assert.ok(containsBlock(lines, descriptionNoteLines(theme, probingDisabledNote(theme), 100)));

	const plainView = createView(theme, { usage: usage() }, () => {}, () => 60).render(100).map(stripSgr);
	assert.deepEqual(plain.slice(0, 6), plainView.slice(0, 6), "no notice rows above the dashboard");
});

test("UsageView switches legend percentages from window to current context content", () => {
	// The reported total differs from the 43.8k category sum, so Content must divide by the estimate
	const contentUsage = { ...usage(50_000), autoCompactReserveTokens: 16_384 };
	const theme = createTheme();
	// Bold and underline must remain observable when Chalk detects no terminal
	theme.bold = (text) => `\u001b[1m${text}\u001b[22m`;
	theme.underline = (text) => `\u001b[4m${text}\u001b[24m`;
	/** The hint naming the scales, with only the active one bold and underlined. */
	const scaleHint = (active: "Window" | "Content"): string => {
		const [first, second] = ["Window", "Content"].map((mode) =>
			theme.fg("dim", mode === active ? theme.bold(theme.underline(mode)) : mode));
		return `${theme.fg("muted", "P")}${theme.fg("dim", " ")}${first}${theme.fg("dim", "/")}${second}${theme.fg("dim", " %")}`;
	};
	const view = createView(theme, { usage: contentUsage }, () => {}, () => 80);
	const windowFrame = view.render(100);
	const windowPlain = windowFrame.map(stripSgr);
	assert.ok(windowPlain.some((line) => /System Prompt \.{2,}\s+3\.7k\s+0\.4%/.test(line)));
	// The hint row is the only place that names the scale
	assert.ok(windowPlain.some((line) => /Category:$/.test(line)));
	assert.ok(windowFrame.some((line) => line.includes(scaleHint("Window"))));

	view.handleInput("p");
	const contentFrame = view.render(100);
	const contentPlain = contentFrame.map(stripSgr);
	// Category shares norm to the estimated content total, so the categories add up to about 100%
	assert.ok(contentPlain.some((line) => /System Prompt \.{2,}\s+3\.7k\s+8\.4%/.test(line)));
	assert.ok(contentPlain.some((line) => /Tool Output \.{2,}\s+5k\s+11%/.test(line)));
	// Capacity rows keep their window tokens but hide percentages, keeping one scale per column
	assert.ok(contentPlain.some((line) => /Auto-Compact Buffer \.{2,}\s+16\.4k/.test(line)));
	assert.ok(contentPlain.some((line) => /Free Space \.{2,}\s+939\.8k/.test(line)));
	assert.ok(!contentPlain.some((line) => /Auto-Compact Buffer|Free Space/.test(line) && line.includes("%")));
	assert.ok(contentPlain.some((line) => /Category:$/.test(line)));
	assert.ok(contentFrame.some((line) => line.includes(scaleHint("Content"))));

	view.handleInput("p");
	assert.deepEqual(view.render(100).map(stripSgr), windowPlain);

	// The preview header follows the same scale as the legend
	view.handleInput("p");
	view.handleInput("\r");
	const previewPlain = view.render(100).map(stripSgr);
	assert.ok(previewPlain.some((line) => /System Prompt\s+3\.7k · 8\.4%/.test(line)));
});

test("UsageView keeps the percentage hint when optional hints drop out", () => {
	// A nearly full window offers no Zoom, so the hint row holds only Copy as an optional hint
	const fullUsage: ContextUsageSnapshot = {
		...usage(900_000),
		categories: [{ id: "user-messages", label: "User Messages", tokens: 900_000 }],
		estimatedTokens: 900_000,
	};
	const view = createView(createTheme(), { usage: fullUsage }, () => {}, () => 80);
	/** The hint row at one width. */
	const hints = (width: number): string => plainFrame(view, width).find((line) => line.includes("Enter Preview")) ?? "";
	assert.match(hints(120), /C Copy · P Window\/Content %/);

	// Wide enough for the required hints, too narrow to add Copy
	const narrow = hints(42);
	assert.doesNotMatch(narrow, /Copy/);
	assert.match(narrow, /Enter Preview · P Window\/Content %$/);
});

test("UsageView hides the percentage hint and binding without any denominator", () => {
	const empty: ContextUsageSnapshot = {
		computedAt: new Date("2026-07-11T12:00:00Z"),
		modelLabel: "claude-opus-4-8",
		categories: [{ id: "context-files", label: "Instruction Files", tokens: 0 }],
		estimatedTokens: 0,
	};
	const view = createView(createTheme(), { usage: empty }, () => {}, () => 30);
	const frame = view.render(100);
	assert.ok(!frame.map(stripSgr).some((line) => line.includes("Window/Content")));

	view.handleInput("p");
	assert.deepEqual(view.render(100), frame);
});

test("UsageView toggles a view-local Fit map and clears its cached frame", () => {
	const zoomUsage: ContextUsageSnapshot = { ...usage(), autoCompactReserveTokens: 16_384 };
	const view = createView(createTheme(), { usage: zoomUsage }, () => {}, () => 34);
	const windowFrame = view.render(80);
	const windowPlain = windowFrame.map(stripSgr);
	const windowMap = windowPlain.filter((line) => /^[■◧▦⛝⛶]( [■◧▦⛝⛶]){15}/.test(line));
	const windowCells = windowMap.flatMap((line) => line.slice(0, 16 * 2 - 1).split(" "));

	assert.ok(!windowPlain.some((line) => line.includes("Zoom 1M")));
	assert.ok(windowPlain.some((line) => line.includes("Z Zoom · P Window/Content %")));
	assert.ok(windowCells.includes("⛝"));

	view.handleInput("z");
	const fitFrame = view.render(80);
	const fitPlain = fitFrame.map(stripSgr);
	const fitMap = fitPlain.filter((line) => /^[■◧▦⛝⛶]( [■◧▦⛝⛶]){15}/.test(line));
	const fitCells = fitMap.flatMap((line) => line.slice(0, 16 * 2 - 1).split(" "));

	assert.notDeepEqual(fitFrame, windowFrame, "the scale toggle invalidates the same-width render cache");
	assert.match(
		fitPlain[2] ?? "",
		/^Context Usage · Zoom 1M → 51k\s+claude-opus-4-8 · 43\.8k\/1M \(4\.4%\)$/,
	);
	assert.ok(fitCells.every((cell) => cell !== "⛝"), "the true-window buffer lies beyond Fit");
	assert.ok(
		fitCells.filter((cell) => cell !== "⛶").length > windowCells.filter((cell) => cell !== "⛶").length,
		"Fit makes estimated occupancy legible",
	);
	// Only the token value follows the scale: the share of the mapped range is one cell of the grid
	assert.ok(fitPlain.some((line) => line.endsWith("⛶ - Block Size: 199 (0.4%)")), "Fit shrinks the block size");
	assert.ok(
		fitFrame.some((line) => line.includes(createTheme().fg("mdHeading", "199 (0.4%)"))),
		"Fit highlights the block size like the header zoom label",
	);
	assert.ok(fitPlain.some((line) => /⛝ Auto-Compact Buffer \.{2,}\s+16\.4k\s+1\.6%/.test(line)));
	assert.ok(fitPlain.some((line) => /⛶ Free Space \.{2,}\s+939\.8k\s+94%/.test(line)));

	for (const width of [60, 80, 120]) {
		const scaled = view.render(width);
		assert.ok(scaled.map(stripSgr).some((line) => line.includes("Zoom 1M → 51k")));
		for (const line of scaled) {
			assert.ok(visibleWidth(line) <= width, `Fit line exceeds width ${width}: ${JSON.stringify(line)}`);
		}
	}
	assert.ok(!view.render(60).map(stripSgr).some((line) => line.includes("claude-opus-4-8")));
	assert.ok(view.render(120).map(stripSgr).some((line) => line.includes("claude-opus-4-8")));

	const narrowFit = view.render(40).map(stripSgr);
	assert.ok(!narrowFit.some((line) => line.includes("Zoom")));
	view.handleInput("z");
	assert.ok(view.render(80).map(stripSgr).some((line) => line.includes("Zoom 1M → 51k")),
		"the hidden narrow binding does not change the scale");

	view.handleInput("z");
	assert.deepEqual(view.render(80), windowFrame);
	const reopened = createView(createTheme(), { usage: zoomUsage }, () => {}, () => 34);
	assert.ok(!reopened.render(80).map(stripSgr).some((line) => line.includes("Zoom 1M")));
});

test("UsageView yields descriptions and map explanations before category navigation", () => {
	let height = 100;
	const view = createView(createTheme(), { usage: usage() }, () => {}, () => height);
	const full = view.render(80);
	assert.ok(containsBlock(full, usageDescription(80)));

	const observed = new Set<string>();
	for (height = 12; height <= 100; height++) {
		const lines = view.render(80);
		assertFrame(lines, 80, height);

		const description = wholeOrAbsent(lines, usageDescription(80));
		const text = frameText(lines);
		const key = text.includes("Map:");
		const detailedKey = text.includes("■ - ");
		const scrolls = /\(\d+\/16\)/.test(text);
		if (description)
			assert.ok(detailedKey && !scrolls, "optional prose must not displace the full legend");
		if (scrolls)
			assert.ok(!key && !description, "categories take priority over explanations");
		if (!description && detailedKey)
			observed.add("descriptionless");
		if (key && !detailedKey)
			observed.add("compact-key");
		if (!key && !scrolls)
			observed.add("keyless");
		if (scrolls)
			observed.add("scrolling");
		assert.ok(lines.some((line) => stripSgr(line).includes("→")));
	}
	assert.deepEqual(observed, new Set(["scrolling", "keyless", "compact-key", "descriptionless"]));
	height = 100;
	assert.deepEqual(view.render(80), full);
});

test("UsageView never renders a partially collapsed description", () => {
	let height = 100;
	const view = createView(createTheme(), { usage: usage() }, () => {}, () => height);
	for (const width of [24, 40, 60, 80, 120]) {
		const expected = usageDescription(width);
		let visible = false;
		let absent = false;
		for (height = 12; height <= 100; height++) {
			const lines = view.render(width);
			assertFrame(lines, width, height);
			if (wholeOrAbsent(lines, expected))
				visible = true;
			else
				absent = true;
		}
		assert.ok(visible && absent);
	}
});

test("UsageView hides the zoom binding when its map cannot benefit", () => {
	const narrow = createView(createTheme(), { usage: usage() }, () => {}, () => 30);
	assert.ok(!narrow.render(51).map(stripSgr).some((line) => line.includes("Z Zoom")));
	narrow.handleInput("z");
	assert.ok(!narrow.render(80).map(stripSgr).some((line) => line.includes("Zoom 1M")));

	const threshold = createView(createTheme(), { usage: usage() }, () => {}, () => 30);
	assert.ok(threshold.render(52).map(stripSgr).some((line) => line.includes("Z Zoom")));
	threshold.handleInput("z");
	assert.ok(threshold.render(52).map(stripSgr).some((line) => line.includes("Zoom 1M → 51k")));

	const unknownUsage: ContextUsageSnapshot = { ...usage(), reported: undefined };
	const unknown = createView(createTheme(), { usage: unknownUsage }, () => {}, () => 30);
	const unknownFrame = unknown.render(80);
	assert.ok(!unknownFrame.map(stripSgr).some((line) => line.includes("Z Zoom")));
	unknown.handleInput("z");
	assert.deepEqual(unknown.render(80), unknownFrame);

	const fullUsage: ContextUsageSnapshot = {
		...usage(900_000),
		reported: { tokens: 900_000, contextWindow: 1_000_000, percent: 90 },
		categories: [{ id: "user-messages", label: "User Messages", tokens: 900_000 }],
		estimatedTokens: 900_000,
	};
	const full = createView(createTheme(), { usage: fullUsage }, () => {}, () => 30);
	const fullFrame = full.render(80);
	assert.ok(!fullFrame.map(stripSgr).some((line) => line.includes("Z Zoom")));
	full.handleInput("z");
	assert.deepEqual(full.render(80), fullFrame);
});

test("UsageView drops model metadata and splits an oversized Fit label responsively", () => {
	const hugeUsage: ContextUsageSnapshot = {
		computedAt: new Date("2026-07-11T12:00:00Z"),
		modelLabel: "model-must-be-dropped",
		reported: {
			tokens: 100_000_000_000,
			contextWindow: 999_999_900_000,
			percent: 10,
		},
		categories: [{ id: "user-messages", label: "User Messages", tokens: 100_000_000_000 }],
		estimatedTokens: 100_000_000_000,
	};
	const view = createView(createTheme(), { usage: hugeUsage }, () => {}, () => 30);
	view.render(52);
	view.handleInput("z");

	const lines = view.render(52).map(stripSgr);

	assert.match(lines[2] ?? "", /^Context Usage\s+100000M\/999999\.9M \(10%\)$/);
	assert.equal(lines[3], "");
	assert.equal(lines[4], "Zoom 999999.9M → 120000M");
	assert.equal(lines[5], "");
	assert.ok(!lines.some((line) => line.includes("model-must-be-dropped")));
});

test("UsageView shows a non-selectable Auto-Compact Buffer row before Free Space", () => {
	const bufferUsage: ContextUsageSnapshot = { ...usage(), autoCompactReserveTokens: 16_384 };
	const view = createView(createTheme(), { usage: bufferUsage }, () => {}, () => 34);
	const lines = view.render(80);
	const plain = lines.map(stripSgr);

	const bufferIndex = plain.findIndex((line) => line.includes("⛝ Auto-Compact Buffer"));
	const freeIndex = plain.findIndex((line) => line.includes("⛶ Free Space"));
	const compactedIndex = plain.findIndex((line) => line.includes("Compacted Data"));
	assert.ok(bufferIndex > compactedIndex && freeIndex === bufferIndex + 1, "buffer row precedes free space");
	assert.match(plain[bufferIndex] ?? "", /⛝ Auto-Compact Buffer \.{2,}\s+16\.4k\s+1\.6%/);
	// The reserve is carved out of Free Space: 1M − 43.8k − 16.4k
	assert.match(plain[freeIndex] ?? "", /⛶ Free Space \.{2,}\s+939\.8k\s+94%/);
	// The buffer row directly follows the last category without a blank separator
	assert.match(plain[bufferIndex - 1] ?? "", /Compacted Data/);

	// The map's tail cells use the buffer glyph after the free cells
	const mapRows = plain.filter((line) => /^[■◧▦⛝⛶]( [■◧▦⛝⛶]){15}/.test(line));
	const mapCells = mapRows.flatMap((line) => line.slice(0, 16 * 2 - 1).split(" "));
	assert.equal(mapCells.length, 256);

	const lastBuffer = mapCells.lastIndexOf("⛝");
	assert.ok(lastBuffer === 255, "buffer cells sit at the very end of the map");

	const firstBuffer = mapCells.indexOf("⛝");
	assert.ok(mapCells.slice(firstBuffer).every((cell) => cell === "⛝"), "buffer cells are contiguous");
	assert.equal(mapCells[firstBuffer - 1], "⛶", "free cells precede the buffer");

	// End stops on the last category; the buffer and free rows are never selected
	view.handleInput("\u001b[4~");
	const ending = view.render(80).map(stripSgr);
	assert.ok(ending.some((line) => /→ ▦ Compacted Data/.test(line)));
	assert.ok(!ending.some((line) => /→ [⛝⛶]/.test(line)));
});

test("UsageView shows content above the context window as an Overflow row and tinted map cells", () => {
	// 43.8k estimated tokens in a 20k window: 23.8k overflow, 119% of the window
	const overflowUsage: ContextUsageSnapshot = {
		...usage(),
		reported: { tokens: 45_000, contextWindow: 20_000, percent: 225 },
		autoCompactReserveTokens: 16_384,
	};
	const theme = createTheme();
	const view = createView(theme, { usage: overflowUsage }, () => {}, () => 100);
	const lines = view.render(80);
	const plain = lines.map(stripSgr);

	assert.ok(lines[2]?.includes(theme.fg("error", "45k/20k (225%)")), "the header turns error like Pi's footer");

	const freeLine = plain.findIndex((line) => line.includes("⛶ Free Space"));
	assert.match(plain[freeLine] ?? "", /⛶ Free Space \.{2,}\s+0\s+0%$/);
	assert.match(plain[freeLine + 1] ?? "", /■ Overflow \.{2,}\s+23\.8k\s+119%$/);
	// The marker repeats the map tint, and the label uses the state color
	assert.ok(lines[freeLine + 1]?.includes(theme.bg("toolErrorBg", theme.fg("text", "■"))));
	assert.ok(lines[freeLine + 1]?.includes(theme.fg("error", "Overflow")));
	assert.ok(!plain.some((line) => line.includes("Auto-Compact Buffer")), "no reserve is left");

	// End stops on the last category; capacity rows are never selected
	view.handleInput("\u001b[4~");
	assert.ok(!view.render(80).map(stripSgr).some((line) => /→ (⛶|■ Overflow)/.test(line)));

	// The map keeps its shape, covers the whole estimate, and offers no zoom
	assert.ok(plain.some((line) => line.endsWith(`⛶ - Block Size: ${formatTokens(Math.round(43_800 / 256))} (0.4%)`)));
	assert.ok(!plain.some((line) => line.includes("Zoom")));

	// The window ends at 20k / 43.8k × 256 ≈ 116.9 cells: rows 0–6 fit, row 7 starts tinting at column 5
	const mapLines = lines.filter((line) => /^[■◧▦⛝⛶]( [■◧▦⛝⛶]){15}/.test(stripSgr(line)));
	assert.equal(mapLines.length, 16);
	const tint = theme.getBgAnsi("toolErrorBg");
	assert.ok(mapLines.slice(0, 7).every((line) => !line.includes(tint)));
	assert.ok(mapLines.slice(7).every((line) => line.includes(tint)));
	// Tinted cells keep their category color
	const outputColor = DEFAULT_CATEGORY_COLORS.get("tool-output");
	assert.ok(outputColor !== undefined);
	assert.ok(mapLines.some((line) => line.includes(theme.bg("toolErrorBg", colorize(theme, outputColor, "■")))));

	// Content scale hides the overflow share like other capacity percentages
	view.handleInput("p");
	const contentPlain = view.render(80).map(stripSgr);
	assert.ok(contentPlain.some((line) => /■ Overflow \.{2,}\s+23\.8k$/.test(line)));
});

test("UsageView colors the usage summary with Pi footer's thresholds", () => {
	const theme = createTheme();
	/** Header line for Pi-reported usage of a 100k window. */
	const header = (tokens: number | undefined) => createView(theme, {
		usage: { ...usage(), reported: { tokens, contextWindow: 100_000, percent: tokens && tokens / 1_000 } },
	}, () => {}, () => 40).render(80)[2] ?? "";

	assert.ok(header(70_000).includes(theme.fg("text", "70k/100k (70%)")));
	assert.ok(header(71_000).includes(theme.fg("warning", "71k/100k (71%)")));
	assert.ok(header(91_000).includes(theme.fg("error", "91k/100k (91%)")));
	// Without reported tokens, the marked estimate of 43.8k decides the color
	assert.ok(header(undefined).includes(theme.fg("text", "≈43.8k/100k (44%)")));
});

test("UsageView shows no Overflow row or tint when content fits the window", () => {
	const theme = createTheme();
	const lines = createView(theme, { usage: usage() }, () => {}, () => 100).render(80);

	assert.ok(!lines.some((line) => stripSgr(line).includes("Overflow")));
	assert.ok(!lines.some((line) => line.includes(theme.getBgAnsi("toolErrorBg"))));
});

test("UsageView hides the Auto-Compact Buffer when no reserve is provided", () => {
	const view = createView(createTheme(), { usage: usage() }, () => {}, () => 34);
	const plain = view.render(80).map(stripSgr);

	assert.ok(!plain.some((line) => line.includes("Auto-Compact Buffer")));
	assert.ok(!plain.some((line) => line.includes("⛝")));
	assert.ok(plain.some((line) => /⛶ Free Space \.{2,}\s+956\.2k\s+96%/.test(line)));
});

test("UsageView wraps narrow descriptions instead of truncating them", () => {
	const view = createView(createTheme(), { usage: usage() }, () => {}, () => 100);
	for (const width of [24, 40, 60]) {
		const lines = view.render(width);
		assertFrame(lines, width, 100);
		assert.ok(containsBlock(lines, usageDescription(width)));
	}
});

test("UsageView falls back to estimated post-compaction usage and closes on Escape", () => {
	let closed = false;
	const view = createView(
		createTheme(),
		{
			usage: {
				...usage(),
				reported: { contextWindow: 1_000_000 },
				categories: [{ id: "user-messages", label: "User Messages", tokens: 50_000 }],
				estimatedTokens: 50_000,
			},
		},
		() => {
			closed = true;
		},
		() => 24,
	);

	const rendered = stripSgr(view.render(80).join("\n"));
	const summaryLine = rendered.split("\n").find((line) => line.includes("≈"));
	assert.match(summaryLine ?? "", /≈50k\/1M \(5%\)$/);
	assert.match(rendered, /■ User Messages \.{2,}\s+50k/);
	assert.match(rendered, /⛶ Free Space \.{2,}\s+950k/);

	view.handleInput("\u001b");
	assert.equal(closed, true);
});

test("UsageView closes on q sent as CSI-u or modifyOtherKeys sequences", () => {
	for (const q of ["\u001b[113u", "\u001b[27;1;113~"]) {
		let closed = false;
		const view = createView(createTheme(), { usage: usage() }, () => {
			closed = true;
		}, () => 24);

		view.render(80);
		view.handleInput(q);
		assert.equal(closed, true, JSON.stringify(q));
	}
});

test("UsageView expands only direct Tool Output children and scrolls long tool lists", () => {
	const tools = Array.from({ length: 15 }, (_, index) => ({
		id: `tool-result:tool_${index + 1}`,
		label: `tool_${index + 1}`,
		tokens: 100,
	}));
	const nestedUsage: ContextUsageSnapshot = {
		...usage(1_600),
		categories: [
			{
				id: "built-in-tools",
				label: "Built-in Tools",
				tokens: 100,
				children: [{ id: "item:read", label: "read should stay collapsed", tokens: 100 }],
			},
			{ id: "tool-output", label: "Tool Output", tokens: 1_500, children: tools },
		],
		estimatedTokens: 1_600,
	};
	const view = createView(createTheme(), { usage: nestedUsage }, () => {}, () => 24);
	const initial = view.render(80).map(stripSgr);
	assert.ok(initial.some((line) => /• tool_1 \.{2,}\s+100\s+0%/.test(line)));
	assert.ok(!initial.some((line) => line.includes("tool_15")));
	assert.ok(!initial.some((line) => line.includes("read should stay collapsed")));
	assert.ok(!initial.some((line) => line.includes("Tool Results:")));

	// The overflow counter sits below the last visible legend row and counts every legend row
	const counterIndex = initial.findIndex((line) => /\(\d+\/18\)$/.test(line));
	const lastRowIndex = initial.findLastIndex((line) => /• tool_\d+ \.{2,}/.test(line));
	assert.ok(counterIndex >= 0 && counterIndex === lastRowIndex + 1, "counter follows the last legend row");
	assert.match(initial[counterIndex] ?? "", /\s{2,}\(14\/18\)$/);
	assert.ok(!initial.some((line) => /Category:.*\(\d+\/\d+\)/.test(line)), "no counter beside the heading");

	view.handleInput("\u001b[4~"); // End
	const ending = view.render(80).map(stripSgr);
	assert.ok(ending.some((line) => /→\s+• tool_15 \.{2,}\s+100\s+0%/.test(line)));
	assert.ok(ending.some((line) => /\(18\/18\)$/.test(line)), "counter reaches the total at the end");
	assert.ok(ending.some((line) => /⛶ Free Space \.{2,}\s+998\.4k\s+100%/.test(line)));
	assert.ok(!ending.some((line) => /→\s+⛶ Free Space/.test(line)), "Free Space is never selected");
});

test("UsageView keeps the selection inside the viewport across height reflows", () => {
	let rows = 24;
	const tools = Array.from({ length: 15 }, (_, index) => ({
		id: `tool-result:tool_${index + 1}`,
		label: `tool_${index + 1}`,
		tokens: 100,
	}));
	const overflowUsage: ContextUsageSnapshot = {
		...usage(1_500),
		categories: [{ id: "tool-output", label: "Tool Output", tokens: 1_500, children: tools }],
		estimatedTokens: 1_500,
	};
	const view = createView(createTheme(), { usage: overflowUsage }, () => {}, () => rows);

	view.render(80);
	for (let step = 0; step < 9; step++)
		view.handleInput("\u001b[B");
	assert.ok(view.render(80).some((line) => /→\s+• tool_9(?:\s|\.)/.test(stripSgr(line))));

	rows = 16;
	assert.ok(view.render(80).some((line) => /→\s+• tool_9(?:\s|\.)/.test(stripSgr(line))));
	rows = 24;
	assert.ok(view.render(80).some((line) => /→\s+• tool_9(?:\s|\.)/.test(stripSgr(line))));
	for (const width of [40, 60, 120]) {
		assert.ok(
			view.render(width).some((line) => /→\s+• tool_9(?:\s|\.)/.test(stripSgr(line))),
			`width ${width}`,
		);
	}
});

test("UsageView opens a category block stream and skips full previews for complete blocks", () => {
	let closed = false;
	const theme = createTheme();
	const view = createView(theme, { usage: usage() }, () => {
		closed = true;
	}, () => 24);

	// Select Tool Output (aggregate) and open it
	view.render(80);
	for (let step = 0; step < 10; step++)
		view.handleInput("\u001b[B");

	const listBefore = view.render(80).join("\n");
	assert.match(stripSgr(listBefore), /→ ■ Tool Output \.{2,}/);

	view.handleInput("\r");
	const preview = view.render(80);
	const plain = preview.map((line) => stripSgr(line).trimEnd());
	assert.equal(plain[2]?.indexOf("Tool Output"), 0);
	assert.ok(preview[2]?.includes(createTheme().fg("accent", createTheme().bold("Tool Output"))));
	assert.match(plain[2] ?? "", /5k · 0\.5%/);
	assert.doesNotMatch(plain[2] ?? "", /\btokens\b/);
	assert.equal(preview[3], "");

	// Blocks render chronologically: bracketed dim datetime + mdHeading lead breadcrumb + dim tokens.
	// The first block is selected, so its lines carry the accent gutter instead of the plain indent.
	const searchHeader = plain.findIndex((line) =>
		/^┃ \[\d{2}-\d{2}-\d{4} \d{2}:\d{2}:\d{2}\] \[web_search\] 2k$/.test(line)
	);
	const readHeader = plain.findIndex((line) =>
		/^  \[\d{2}-\d{2}-\d{4} \d{2}:\d{2}:\d{2}\] \[read\] 3k$/.test(line)
	);
	assert.ok(searchHeader >= 0 && readHeader >= 0);
	assert.ok(searchHeader < readHeader, "entries are chronological, not size-ordered");
	assert.ok(preview[searchHeader]?.includes(createTheme().fg("accent", "┃ ")));
	assert.doesNotMatch(preview[searchHeader] ?? "", /\u001b\[48;/);
	assert.ok(preview[readHeader]?.includes(createTheme().getFgAnsi("dim")));
	assert.match(stripSgr(preview[readHeader] ?? ""), /\[\d{2}-\d{2}-\d{4}/);
	assert.ok((preview[readHeader] ?? "").includes(theme.fg("mdHeading", theme.bold("read"))));
	// Content indented two spaces past the header; unmarked blank row between blocks
	assert.equal(plain[searchHeader + 1], "┃   search result content");
	assert.equal(plain[searchHeader + 2], "");
	assert.equal(plain[readHeader + 1], "    read result content line");
	assert.equal(plain[readHeader + 2], "    second line");
	assert.ok(!plain.some((line) => /[■◧▦⛶]( [■◧▦⛶]){15}/.test(line)));

	const hintIndex = plain.findIndex((line) => line.includes("Esc Back"));
	assert.ok(hintIndex > 0);
	assert.match(plain[hintIndex] ?? "", /^ *\/ Search · C Copy · Esc Back$/);
	assert.ok(!plain[hintIndex]?.includes("Enter"));

	// Down moves the gutter to the next block without touching the entry order
	view.handleInput("\u001b[B");
	const movedFrame = view.render(80).join("\n");
	const movedRaw = movedFrame.split("\n");
	const moved = movedRaw.map((line) => stripSgr(line).trimEnd());
	assert.match(moved[searchHeader] ?? "", /^  \[\d{2}-\d{2}-\d{4} \d{2}:\d{2}:\d{2}\] \[web_search\] 2k$/);
	assert.match(moved[readHeader] ?? "", /^┃ \[\d{2}-\d{2}-\d{4} \d{2}:\d{2}:\d{2}\] \[read\] 3k$/);
	assert.equal(moved[readHeader + 1], "┃   read result content line");
	assert.doesNotMatch(movedRaw[searchHeader] ?? "", /\u001b\[48;/);
	assert.doesNotMatch(movedRaw[readHeader] ?? "", /\u001b\[48;/);

	// Complete blocks already expose all content, so Enter leaves the stream untouched
	view.handleInput("\r");
	assert.equal(view.render(80).join("\n"), movedFrame);

	// Escape returns to the same selected list row; one more closes the view
	view.handleInput("\u001b");
	assert.equal(closed, false);
	assert.equal(view.render(80).join("\n"), listBefore);
	view.handleInput("\u001b");
	assert.equal(closed, true);
});

test("UsageView opens every single-entry category directly without a block cap or gutter", () => {
	for (const { id, label } of usage().categories) {
		for (const lineCount of [1, 30]) {
			const text = Array.from({ length: lineCount }, (_, index) => `line ${index + 1}`).join("\n");
			const singleton: ContextUsageSnapshot = {
				...usage(42),
				categories: [{
					id, label, tokens: 42,
					children: [{
						id: "item:only", label: "Only entry", tokens: 42,
						entries: [{ breadcrumb: ["Only entry"], tokens: 42, text: `\u001b]0;unsafe\u0007${text}` }],
					}],
				}],
				estimatedTokens: 42,
			};
			const view = createView(createTheme(), { usage: singleton }, () => {}, () => 24);
			const dashboard = view.render(80);
			assert.doesNotMatch(stripSgr(dashboard.join("\n")), /line 1|unsafe/);
			view.handleInput("\r");

			const content = view.render(80);
			const plain = stripSgr(content.join("\n"));
			// Without an entry header, System Prompt content sits one level under the category header
			const bodyIndent = id === "system-prompt" ? "  " : "    ";
			if (id === "system-prompt") {
				assert.doesNotMatch(plain, /\[Only entry\]/);
				assert.equal(stripSgr(content[4] ?? ""), `${bodyIndent}line 1`);
				if (lineCount > 1)
					assert.match(plain, /\(15\/30\)/);
			} else {
				assert.match(plain, /\[Only entry\] 42/);
			}
			assert.match(plain, new RegExp(`^${bodyIndent}line 1\\b`, "m"));
			assert.match(plain, /^ *\/ Search · C Copy · Esc Back$/m);
			assert.doesNotMatch(plain, /┃|… \+|Enter|unsafe|\u0007/);
			view.handleInput("\r");
			assert.deepEqual(view.render(80), content, `${id}: Enter never adds another level`);
			view.handleInput("\u001b[F");

			const ending = stripSgr(view.render(80).join("\n"));
			assert.ok(ending.includes(`\n${bodyIndent}line ${lineCount}\n`));
			if (lineCount > 1)
				assert.match(ending, /\(30\/30\)/);
			else
				assert.doesNotMatch(ending, /\(\d+\/\d+\)/);
			view.handleInput("\u001b");
			assert.deepEqual(view.render(80), dashboard, `${id}: Escape returns directly to the category`);
			view.handleInput("\r");
			assert.deepEqual(view.render(80), content, `${id}: reopening resets the scroll position`);
		}
	}
});

test("UsageView scrolls a single Tool Output child and restores its category selection across resize", () => {
	const children = ["bash", "read"].map((name) => ({
		id: `tool-result:${name}`, label: name, tokens: 100,
		entries: [{
			breadcrumb: [name], tokens: 100,
			text: Array.from({ length: 60 }, (_, index) => `${name} line ${index + 1}`).join("\n"),
		}],
	}));
	const scrollUsage: ContextUsageSnapshot = {
		...usage(200),
		categories: [{ id: "tool-output", label: "Tool Output", tokens: 200, children }],
		estimatedTokens: 200,
	};
	let rows = 24;
	const arrows = createView(createTheme(), { usage: scrollUsage }, () => {}, () => rows);
	const aliases = createView(createTheme(), { usage: scrollUsage }, () => {}, () => rows);
	for (const view of [arrows, aliases]) {
		view.render(80);
		view.handleInput("j"); // The bash child has one entry; its parent still has two
	}

	const dashboard = aliases.render(80);
	for (const view of [arrows, aliases])
		view.handleInput("\r");

	const top = aliases.render(80);
	assert.deepEqual(arrows.render(80), top);

	const keyAliases = [
		["\u001b[B", "j"], ["\u001b[A", "k"], ["\u001b[B", "\u001b[106u"], ["\u001b[A", "\u001b[27;1;107~"],
		["\u001b[6~", "\u0004"], ["\u001b[5~", "\u0015"],
	];
	for (const [key, alias] of keyAliases) {
		arrows.handleInput(key);
		aliases.handleInput(alias);
		assert.deepEqual(aliases.render(80), arrows.render(80));
	}
	assert.deepEqual(aliases.render(80), top);
	for (let step = 0; step < 4; step++)
		arrows.handleInput("j");
	aliases.handleMouse(wheelEvent(4));

	const scrolled = aliases.render(80);
	assert.notDeepEqual(scrolled, top);
	assert.deepEqual(scrolled, arrows.render(80), "the wheel scrolls by pi's wheel delta");
	aliases.handleInput("\r");
	assert.deepEqual(aliases.render(80), scrolled);
	aliases.handleMouse(wheelEvent(-4));
	assert.deepEqual(aliases.render(80), top);

	for (const width of [24, 40, 60, 80, 120]) {
		for (rows of [12, 24, 40]) {
			aliases.render(width);
			aliases.handleInput("\u001b[F");
			const ending = aliases.render(width);
			assert.ok(ending.length <= rows && ending.every((line) => visibleWidth(line) <= width));
			assert.match(stripSgr(ending.join("\n")), /bash line 60/);
		}
	}
	rows = 24;
	aliases.handleInput("\u001b");
	assert.deepEqual(aliases.render(80), dashboard, "Escape skips the parent block stream");
	aliases.handleInput("j");
	aliases.handleInput("\r");

	const next = stripSgr(aliases.render(80).join("\n"));
	assert.match(next, /read line 1\b/);
	assert.doesNotMatch(next, /bash line|read line 60/);
	aliases.handleInput("\u001b");
	aliases.handleInput("\u001b[H");
	aliases.handleInput("\r");
	assert.match(stripSgr(aliases.render(80).join("\n")), /┃/);
});

test("UsageView keeps the reasoning explanation in a direct single-entry preview", () => {
	const thinkingUsage: ContextUsageSnapshot = {
		...usage(500),
		categories: [{
			id: "assistant-thinking", label: "Assistant Thinking", tokens: 500,
			entries: [{
				breadcrumb: ["assistant"], tokens: 500, visibleTokens: 0, text: "",
				invisibleReasoning: { tokens: 500, basis: "provider-reported", encoded: true },
			}],
		}],
		estimatedTokens: 500,
	};
	let rows = 40;
	const view = createView(createTheme(), { usage: thinkingUsage }, () => {}, () => rows);
	view.handleInput("\r");
	for (rows of [20, 40]) {
		const frame = view.render(80);
		const plain = stripSgr(frame.join("\n"));
		assert.match(plain, /\[assistant\] 0 \+ Encoded ≈500 \(≈500\)/);

		const explanation = frameText(thinkingDescription(80));
		assert.ok(containsBlock(frame, [explanation]));
		assert.equal(frameText(frame).split(explanation).length, 2);
		assert.doesNotMatch(plain, /┃/);
		assert.ok(frame.length <= rows);
	}
});

test("UsageView labels tool parts inside the block and its full-content view", () => {
	const snippet = "\n- search: Search the web";
	const guidelines = "\n- Use search when the user asks for current information\n- Cite sources";
	const definition = `search: Search\n${Array.from({ length: 14 }, (_, line) => `param ${line}`).join("\n")}`;
	const toolUsage: ContextUsageSnapshot = {
		...usage(31),
		categories: [{
			id: "custom-tools",
			label: "Custom Tools",
			tokens: 31,
			children: [{
				id: "item:tool:npm:web:search",
				label: "search",
				tokens: 30,
				entries: [{
					breadcrumb: ["search"],
					tokens: 30,
					text: `${snippet}${guidelines}${definition}`,
					sections: [
						{ label: "Available Tools", text: snippet, tokens: 6 },
						{ label: "Guidelines", text: guidelines, tokens: 17 },
						{ label: "Definition", text: definition, tokens: 7 },
					],
				}],
			}, {
				id: "item:other", label: "Other", tokens: 1,
				entries: [{ breadcrumb: ["Other"], tokens: 1, text: "More" }],
			}],
		}],
		estimatedTokens: 31,
	};
	const theme = createTheme();
	const view = createView(theme, { usage: toolUsage }, () => {}, () => 26);

	view.render(80);
	view.handleInput("\r");
	const stream = view.render(80);
	const streamPlain = stream.map((line) => stripSgr(line).trimEnd());
	const entryHeader = streamPlain.indexOf("┃ [search] 30");
	assert.ok(entryHeader > 0);
	// Parts sit two columns under the entry header, which still carries the whole tool estimate
	assert.equal(streamPlain[entryHeader + 1], "┃   Available Tools · 6 tokens");
	assert.equal(streamPlain[entryHeader + 2], "┃   - search: Search the web");
	assert.equal(streamPlain[entryHeader + 3], "┃");
	assert.equal(streamPlain[entryHeader + 4], "┃");
	assert.equal(streamPlain[entryHeader + 5], "┃   Guidelines · 17 tokens");
	assert.equal(streamPlain[entryHeader + 6], "┃   - Use search when the user asks for current information");
	assert.ok((stream[entryHeader + 5] ?? "").includes(theme.fg("syntaxKeyword", theme.bold("Guidelines"))));
	assert.ok((stream[entryHeader + 5] ?? "").includes(theme.fg("dim", " · ") + theme.fg("muted", "17 tokens")));
	// Parts use syntaxKeyword so they stay distinct from the mdHeading entry header above them
	assert.ok((stream[entryHeader] ?? "").includes(theme.fg("mdHeading", theme.bold("search"))));
	assert.ok(!stream[entryHeader + 5]?.includes(createTheme().getFgAnsi("mdHeading")));
	// The remaining parts stay behind the block cap until Enter opens the whole entry
	assert.ok(!streamPlain.some((line) => line.includes("Definition · 7 tokens")));
	assert.ok(streamPlain.some((line) => /… \+\d+.*Enter/.test(line)));

	view.handleInput("\r");
	for (const width of [60, 80, 120]) {
		const block = view.render(width);
		for (const line of block) {
			assert.ok(visibleWidth(line) <= width, `block line exceeds width ${width}: ${line}`);
		}

		const plain = block.map((line) => stripSgr(line).trimEnd());
		// The block view replaces the stream gutter with its own indent
		assert.ok(plain.some((line) => line === "    Available Tools · 6 tokens"));
		assert.ok(plain.some((line) => line === "    Guidelines · 17 tokens"));
	}

	const blockPlain = view.render(80).map((line) => stripSgr(line).trimEnd());
	const definitionHeader = blockPlain.indexOf("    Definition · 7 tokens");
	assert.ok(definitionHeader > 0);
	assert.deepEqual(blockPlain.slice(definitionHeader - 2, definitionHeader), ["", ""]);
	assert.equal(blockPlain[definitionHeader - 3], "    - Cite sources");
	assert.equal(blockPlain[definitionHeader + 1], "    search: Search");

	// Escape returns to the stream with the same labeled block
	view.handleInput("\u001b");
	assert.deepEqual(view.render(80), stream);
});

test("UsageView expands marked JSON in the stream and caps it on the expanded lines", () => {
	const args = Object.fromEntries(
		Array.from({ length: 20 }, (_, index) => [`key_${index}`, `value ${index} with enough text to wrap`]),
	);
	const argumentsJson = JSON.stringify(args);
	const text = `read(${argumentsJson})`;
	const callUsage: ContextUsageSnapshot = {
		...usage(41),
		categories: [{
			id: "tool-calls",
			label: "Tool Calls",
			tokens: 41,
			entries: [{
				timestamp: Date.UTC(2026, 6, 11, 14, 2, 19),
				breadcrumb: ["assistant", "read"],
				tokens: 40,
				text,
				jsonSpan: { start: 5, end: text.length - 1 },
			}, { breadcrumb: ["Other"], tokens: 1, text: "More" }],
		}],
		estimatedTokens: 41,
	};
	const view = createView(createTheme(), { usage: callUsage }, () => {}, () => 24);

	view.render(80);
	view.handleInput("\r");
	const streamPlain = view.render(80).map((line) => stripSgr(line).trimEnd());
	assert.ok(streamPlain.some((line) => line.endsWith("read({")));
	assert.ok(streamPlain.some((line) => line.endsWith('"key_0": "value 0 with enough text to wrap",')));
	assert.ok(!streamPlain.some((line) => line.includes('{"key_0":')));

	const marker = streamPlain.find((line) => /… \+\d+.*Enter/.test(line));
	assert.ok(marker !== undefined);

	view.handleInput("\r");
	for (const width of [60, 80, 120]) {
		for (const line of view.render(width)) {
			assert.ok(visibleWidth(line) <= width, `block line exceeds width ${width}: ${line}`);
		}
	}

	const blockPlain = view.render(80).map((line) => stripSgr(line).trimEnd());
	const callLine = blockPlain.indexOf("    read({");
	assert.ok(callLine > 0);
	assert.equal(blockPlain[callLine + 1], '      "key_0": "value 0 with enough text to wrap",');

	// Both levels wrap the same expanded text, so the marker counts exactly the lines Enter adds
	// beyond the five content lines a 24-row terminal keeps per block
	const counter = blockPlain.find((line) => /^ {2}\(\d+\/\d+\)$/.test(line));
	assert.ok(counter !== undefined);

	const totalLines = Number(counter.split("/")[1]?.replace(")", ""));
	assert.equal(Number(/\+(\d+) lines/.exec(marker)?.[1]), totalLines - 5);

	// The expansion stays inside the captured text: scrolling reaches the closing call parenthesis
	view.handleInput("\u001b[4~"); // End
	const tailPlain = view.render(80).map((line) => stripSgr(line).trimEnd());
	assert.ok(tailPlain.some((line) => line === "    })"));
});

test("UsageView expands marked JSON directly in a short single-entry category", () => {
	const text = 'read({"path":"src/index.ts"})';
	const callUsage: ContextUsageSnapshot = {
		...usage(12),
		categories: [{
			id: "tool-calls",
			label: "Tool Calls",
			tokens: 12,
			entries: [{
				timestamp: Date.UTC(2026, 6, 11, 14, 2, 19),
				breadcrumb: ["assistant", "read"],
				tokens: 12,
				text,
				jsonSpan: { start: 5, end: text.length - 1 },
			}],
		}],
		estimatedTokens: 12,
	};
	const view = createView(createTheme(), { usage: callUsage }, () => {}, () => 24);

	view.render(80);
	view.handleInput("\r");
	const stream = view.render(80);
	const streamPlain = stream.map((line) => stripSgr(line).trimEnd());
	assert.ok(streamPlain.some((line) => line.endsWith("read({")));
	assert.ok(streamPlain.some((line) => line.endsWith('"path": "src/index.ts"')));
	assert.ok(!streamPlain.some((line) => /… \+\d+.*Enter/.test(line)));

	// A single entry has no intermediate block level, even when its content is short
	view.handleInput("\r");
	assert.deepEqual(view.render(80), stream);
});

test("UsageView accepts j/k wherever it accepts the arrow keys", () => {
	const tools = Array.from({ length: 30 }, (_, index) => ({
		id: `tool-result:tool_${index + 1}`,
		label: `tool_${index + 1}`,
		tokens: 100,
		entries: [
			{
				timestamp: Date.UTC(2026, 6, 11, 14, 0, index + 1),
				breadcrumb: [`tool_${index + 1}`],
				tokens: 100,
				text: `tool_${index + 1} output`,
			},
		],
	}));
	const scrollUsage: ContextUsageSnapshot = {
		...usage(3_000),
		categories: [{ id: "tool-output", label: "Tool Output", tokens: 3_000, children: tools }],
		estimatedTokens: 3_000,
	};
	const createScrollView = () =>
		createView(createTheme(), { usage: scrollUsage }, () => {}, () => 20);
	const arrows = createScrollView();
	const vim = createScrollView();
	const frame = (view: UsageView) => view.render(80).join("\n");

	// Both views must render once so the viewport size is known before any input
	const start = frame(vim);
	assert.equal(frame(arrows), start);

	// Legend navigation: j and k move exactly like Down and Up
	for (let step = 0; step < 6; step++) {
		arrows.handleInput("\u001b[B");
		vim.handleInput("j");
	}
	assert.notEqual(frame(vim), start);
	assert.match(stripSgr(frame(vim)), /→\s+• tool_6 \.{2,}/);
	assert.equal(frame(vim), frame(arrows));
	arrows.handleInput("\u001b[A");
	vim.handleInput("k");
	assert.match(stripSgr(frame(vim)), /→\s+• tool_5 \.{2,}/);
	assert.equal(frame(vim), frame(arrows));

	// Preview navigation: j and k move the selected block, and neither key closes the view
	arrows.handleInput("\u001b[1~"); // Home → the overflowing Tool Output aggregate
	vim.handleInput("\u001b[1~");
	arrows.handleInput("\r");
	vim.handleInput("\r");
	const previewTop = frame(vim);
	assert.equal(previewTop, frame(arrows));
	for (let step = 0; step < 4; step++) {
		arrows.handleInput("\u001b[B");
		vim.handleInput("j");
	}
	assert.notEqual(frame(vim), previewTop);
	assert.equal(frame(vim), frame(arrows));
	arrows.handleInput("\u001b[A");
	vim.handleInput("k");
	assert.equal(frame(vim), frame(arrows));
});

test("UsageView accepts Ctrl+u/d wherever it accepts the page keys", () => {
	const longText = Array.from({ length: 40 }, (_, line) => `line ${line + 1}`).join("\n");
	const tools = Array.from({ length: 20 }, (_, index) => ({
		id: `tool-result:tool_${index + 1}`,
		label: `tool_${index + 1}`,
		tokens: 100,
		entries: [{
			timestamp: Date.UTC(2026, 6, 11, 14, 0, index + 1),
			breadcrumb: [`tool_${index + 1}`],
			tokens: 100,
			text: longText,
		}],
	}));
	const scrollUsage: ContextUsageSnapshot = {
		...usage(2_000),
		categories: [{ id: "tool-output", label: "Tool Output", tokens: 2_000, children: tools }],
		estimatedTokens: 2_000,
	};
	const createScrollView = () =>
		createView(createTheme(), { usage: scrollUsage }, () => {}, () => 20);
	const pageKeys = createScrollView();
	const aliases = createScrollView();
	const frame = (view: UsageView) => view.render(80).join("\n");

	// Both views must render once so the viewport size is known before any input
	const dashboardTop = frame(aliases);
	assert.equal(frame(pageKeys), dashboardTop);

	pageKeys.handleInput("\u001b[6~"); // PgDn
	aliases.handleInput("\u0004"); // Ctrl+D
	assert.notEqual(frame(aliases), dashboardTop);
	assert.equal(frame(aliases), frame(pageKeys));
	pageKeys.handleInput("\u001b[5~"); // PgUp
	aliases.handleInput("\u0015"); // Ctrl+U
	assert.equal(frame(aliases), dashboardTop);
	assert.equal(frame(pageKeys), dashboardTop);

	pageKeys.handleInput("\r");
	aliases.handleInput("\r");
	const streamTop = frame(aliases);
	assert.equal(frame(pageKeys), streamTop);

	pageKeys.handleInput("\u001b[6~");
	aliases.handleInput("\u0004");
	assert.notEqual(frame(aliases), streamTop);
	assert.equal(frame(aliases), frame(pageKeys));
	pageKeys.handleInput("\u001b[5~");
	aliases.handleInput("\u0015");
	assert.equal(frame(aliases), streamTop);
	assert.equal(frame(pageKeys), streamTop);

	pageKeys.handleInput("\r");
	aliases.handleInput("\r");
	const blockTop = frame(aliases);
	assert.match(stripSgr(blockTop), /line 1\b/);
	assert.equal(frame(pageKeys), blockTop);

	pageKeys.handleInput("\u001b[6~");
	aliases.handleInput("\u0004");
	assert.notEqual(frame(aliases), blockTop);
	assert.equal(frame(aliases), frame(pageKeys));
	pageKeys.handleInput("\u001b[5~");
	aliases.handleInput("\u0015");
	assert.equal(frame(aliases), blockTop);
	assert.equal(frame(pageKeys), blockTop);
});

test("UsageView scrolls with the mouse wheel and honors pi's wheel delta", () => {
	// Fullscreen pi parses wheel reports and passes them to the focused overlay as mouse events, with
	// `wheelDelta` already scaled by the user's step and acceleration
	const wheelUp = wheelEvent(-4);
	const wheelDown = wheelEvent(4);
	const longText = Array.from({ length: 60 }, (_, line) => `line ${line + 1}`).join("\n");
	const wheelUsage: ContextUsageSnapshot = {
		...usage(1_000),
		categories: [
			{ id: "system-prompt", label: "System Prompt", tokens: 500 },
			{
				id: "tool-output",
				label: "Tool Output",
				tokens: 500,
				entries: [1, 2].map((second) => ({
					timestamp: Date.UTC(2026, 6, 11, 15, 0, second),
					breadcrumb: ["assistant", "bash"],
					tokens: 250,
					text: longText,
				})),
			},
		],
		estimatedTokens: 1_000,
	};
	// A terminal short enough to cap both blocks, so the full-content level scrolls
	const createWheelView = () => createView(createTheme(), { usage: wheelUsage }, () => {}, () => 24);
	const arrows = createWheelView();
	const wheel = createWheelView();
	const frame = (view: UsageView) => view.render(80).join("\n");

	// Both views must render once so the viewport size is known before any input
	const start = frame(wheel);
	assert.equal(frame(arrows), start);

	// Other mouse events fall through to pi; a notch at the edge is handled but needs no redraw
	assert.equal(wheel.handleMouse(mouseEvent("click", { button: "left" })), undefined);
	assert.deepEqual(wheel.handleMouse(wheelUp), { handled: true, render: false });
	assert.equal(frame(wheel), start);

	// Legend: one notch selects one row, regardless of the wheel delta
	arrows.handleInput("\u001b[B");
	assert.deepEqual(wheel.handleMouse(wheelDown), { handled: true, render: true });
	assert.match(stripSgr(frame(wheel)), /→ ■ Tool Output \.{2,}/);
	assert.equal(frame(wheel), frame(arrows));

	// Block stream: blocks are selected, so one notch steps exactly one block
	arrows.handleInput("\r");
	wheel.handleInput("\r");
	const streamTop = frame(wheel);
	assert.equal(frame(arrows), streamTop);
	arrows.handleInput("\u001b[B");
	wheel.handleMouse(wheelDown);
	assert.notEqual(frame(wheel), streamTop);
	assert.equal(frame(wheel), frame(arrows));
	arrows.handleInput("\u001b[A");
	wheel.handleMouse(wheelUp);
	assert.equal(frame(wheel), streamTop);
	assert.equal(frame(arrows), streamTop);

	// Full block content: one notch scrolls by the wheel delta
	arrows.handleInput("\r");
	wheel.handleInput("\r");
	const blockTop = frame(wheel);
	assert.equal(frame(arrows), blockTop);
	assert.match(stripSgr(blockTop), /line 1\b/);
	for (let step = 0; step < 4; step++)
		arrows.handleInput("\u001b[B");
	wheel.handleMouse(wheelDown);
	assert.notEqual(frame(wheel), blockTop);
	assert.equal(frame(wheel), frame(arrows));
	for (let step = 0; step < 4; step++)
		arrows.handleInput("\u001b[A");
	wheel.handleMouse(wheelUp);
	assert.equal(frame(wheel), blockTop);
	assert.equal(frame(arrows), blockTop);
});

test("UsageView explains invisible reasoning once and keeps its estimates distinct", () => {
	const thinkingUsage: ContextUsageSnapshot = {
		computedAt: new Date("2026-07-24T12:00:00Z"),
		reported: { tokens: 1_352, contextWindow: 10_000, percent: 13.52 },
		categories: [{
			id: "assistant-thinking",
			label: "Assistant Thinking",
			tokens: 1_352,
			entries: [
				{
					timestamp: Date.UTC(2026, 6, 24, 17, 15, 2),
					breadcrumb: ["assistant"],
					tokens: 1_141,
					visibleTokens: 594,
					invisibleReasoning: { tokens: 547, basis: "provider-reported", encoded: true },
					text: "Visible reasoning summary.",
				},
				{
					timestamp: Date.UTC(2026, 6, 24, 17, 16, 48),
					breadcrumb: ["assistant"],
					tokens: 131,
					visibleTokens: 131,
					invisibleReasoning: { tokens: 1_126, basis: "signature-proxy", encoded: true },
					text: "Another visible summary.",
				},
				{
					timestamp: Date.UTC(2026, 6, 24, 17, 18, 3),
					breadcrumb: ["assistant"],
					tokens: 80,
					visibleTokens: 50,
					invisibleReasoning: { tokens: 30, basis: "provider-reported", encoded: false },
					text: "Reasoning without a replay signature.",
				},
			],
		}],
		estimatedTokens: 1_352,
	};
	const view = createView(createTheme(), { usage: thinkingUsage }, () => {}, () => 40);

	view.render(80);
	view.handleInput("\r");
	const rendered = view.render(80);
	const plain = rendered.map((line) => stripSgr(line).trimEnd());
	const reportedHeader = plain.findIndex((line) =>
		/\[assistant\] 594 \+ Encoded ≈547 \(≈1\.1k\)$/.test(line)
	);
	const proxyHeader = plain.findIndex((line) =>
		/\[assistant\] 131 \+ Encoded ~1\.1k \(~1\.3k\)$/.test(line)
	);
	const unsignedHeader = plain.findIndex((line) => /\[assistant\] 50 \+ Reasoning ≈30 \(≈80\)$/.test(line));
	assert.ok(reportedHeader >= 0 && proxyHeader > reportedHeader && unsignedHeader > proxyHeader);
	assert.ok(rendered[reportedHeader]?.includes(createTheme().fg("dim", "+ Encoded ≈547 (≈1.1k)")));
	assert.ok(rendered[proxyHeader]?.includes(createTheme().fg("dim", "+ Encoded ~1.1k (~1.3k)")));
	assert.ok(rendered[unsignedHeader]?.includes(createTheme().fg("dim", "+ Reasoning ≈30 (≈80)")));

	const explanation = thinkingDescription(120);
	assert.ok(containsBlock(rendered.slice(unsignedHeader + 1), explanation));
	assert.equal(frameText(rendered).split(frameText(explanation)).length, 2);

	for (const width of [40, 60, 80, 120]) {
		for (const line of view.render(width)) {
			assert.ok(visibleWidth(line) <= width,
				`encoded preview line exceeds width ${width}: ${JSON.stringify(line)}`);
		}
	}
});

test("UsageView previews empty categories, free space, and long content safely", () => {
	const tools = Array.from({ length: 30 }, (_, index) => ({
		id: `tool-result:tool_${index + 1}`,
		label: `tool_${index + 1}`,
		tokens: 100,
		entries: [
			{
				timestamp: Date.UTC(2026, 6, 11, 14, 0, index + 1),
				breadcrumb: [`tool_${index + 1}`],
				tokens: 100,
				text: `tool_${index + 1} output`,
			},
		],
	}));
	const mixedUsage: ContextUsageSnapshot = {
		...usage(4_000),
		categories: [
			{ id: "user-messages", label: "User Messages", tokens: 1_000 },
			{ id: "tool-output", label: "Tool Output", tokens: 3_000, children: tools },
		],
		estimatedTokens: 4_000,
	};
	const view = createView(createTheme(), { usage: mixedUsage }, () => {}, () => 20);

	// Category without entries: explicit empty message instead of raw content
	view.render(80);
	view.handleInput("\r");
	const emptyFrame = view.render(80).join("\n");
	const leafPreview = emptyFrame.split("\n").map(stripSgr);
	assert.equal(leafPreview[2]?.indexOf("User Messages"), 0);
	assert.ok(containsBlock(leafPreview, [emptyPreviewNote().text]));
	assert.ok(!leafPreview.some((line) => line.includes("┃")));
	assert.ok(!leafPreview.some((line) => line.includes("Enter")));

	// Nothing to navigate or page: the empty stream offers Escape alone
	const emptyHints = leafPreview.find((line) => line.includes("Esc Back"));
	assert.equal(emptyHints?.trim(), "Esc Back");
	view.handleInput("\r");
	assert.equal(view.render(80).join("\n"), emptyFrame, "Enter is a no-op without blocks");
	view.handleInput("\u001b");

	// Aggregate overflow: entry stream scrolls and stays bounded
	view.handleInput("\u001b[B");
	view.handleInput("\r");
	const top = view.render(80).map(stripSgr);
	assert.ok(top.some((line) => line.includes("[tool_1]")));
	assert.ok(!top.some((line) => line.includes("[tool_30]")));
	assert.ok(top.some((line) => line.includes("(1/30)")), "counter reports the selected block");
	for (let page = 0; page < 20; page++)
		view.handleInput("\u001b[6~");

	const pagedBottom = view.render(80).map(stripSgr);
	assert.ok(pagedBottom.some((line) => line.includes("[tool_30]")));
	assert.ok(pagedBottom.some((line) => line.includes("(30/30)")), "Page Down reaches the last block");
	view.handleInput("\u001b[1~"); // Home
	assert.ok(view.render(80).map(stripSgr).some((line) => line.includes("[tool_1]")));
	view.handleInput("\u001b[4~"); // End

	const bottom = view.render(80).map(stripSgr);
	assert.ok(bottom.some((line) => line.includes("[tool_30]")));
	assert.ok(!bottom.some((line) => line.includes("[tool_1]")));
	assert.ok(bottom.some((line) => line.includes("(30/30)")), "counter reaches total at the end");
	view.handleInput("\u001b[1~"); // Home
	assert.ok(view.render(80).map(stripSgr).some((line) => line.includes("[tool_1]")));
	view.handleInput("\u001b");

	// Free Space is not selectable: End stops on the last category and Down does not move past it
	view.handleInput("\u001b[4~"); // End → last Tool Output child
	const endSelected = view.render(80).join("\n");
	assert.match(stripSgr(endSelected), /→\s+• tool_30 \.{2,}/);
	assert.match(stripSgr(endSelected), /⛶ Free Space \.{2,}/);
	assert.doesNotMatch(stripSgr(endSelected), /→\s+⛶ Free Space/);
	view.handleInput("\u001b[B");
	assert.equal(view.render(80).join("\n"), endSelected);

	// Preview lines respect narrow widths and short terminals
	view.handleInput("\u001b[1~");
	view.handleInput("\u001b[B");
	view.handleInput("\r");
	for (const width of [24, 40, 66]) {
		for (const line of view.render(width)) {
			assert.ok(visibleWidth(line) <= width, `preview line exceeds width ${width}: ${JSON.stringify(line)}`);
		}
	}
});

test("UsageView caps long entries, sanitizes content, and omits snapshot datetimes", () => {
	const longText = Array.from({ length: 30 }, (_, line) => `line ${line + 1}`).join("\n");
	const cappedUsage: ContextUsageSnapshot = {
		...usage(2_001),
		categories: [
			{
				id: "tool-output",
				label: "Tool Output",
				tokens: 1_001,
				children: [
					{
						id: "tool-result:bash",
						label: "bash",
						tokens: 1_001,
						entries: [
							{
								timestamp: Date.UTC(2026, 6, 11, 15, 0, 0),
								breadcrumb: ["assistant", "bash"],
								tokens: 1_000,
								text: `\u001b]0;evil\u0007${longText}`,
							},
							{ breadcrumb: ["Other"], tokens: 1, text: "More" },
						],
					},
				],
			},
			{
				id: "system-prompt",
				label: "System Prompt",
				tokens: 1_000,
				entries: [{ breadcrumb: ["System Prompt"], tokens: 1_000, text: "You are pi." }],
			},
		],
		estimatedTokens: 2_001,
	};
	const theme = createTheme();
	const view = createView(theme, { usage: cappedUsage }, () => {}, () => 40);

	// Tool Output at 40 rows: 10 content lines then a dim overflow marker; escapes stripped
	view.render(100);
	view.handleInput("\r");
	const capped = view.render(100);
	const plainCapped = capped.map((line) => stripSgr(line).trimEnd());
	// Lead breadcrumb cell is bold mdHeading; later cells stay muted
	const cappedHeader = capped.find((line) => stripSgr(line).includes("[assistant] [bash]"));
	assert.ok((cappedHeader ?? "").includes(theme.fg("mdHeading", theme.bold("assistant"))));
	assert.ok(cappedHeader?.includes(createTheme().fg("muted", "bash")));
	assert.ok(plainCapped.some((line) => line === "┃   line 10"));
	assert.ok(!plainCapped.some((line) => line.includes("line 11")));

	const marker = plainCapped.findIndex((line) => /… \+\d+/.test(line));
	assert.ok(marker >= 0);
	assert.ok(capped[marker]?.includes(createTheme().fg("accent", "┃ ")));
	assert.equal((plainCapped[marker] ?? "").indexOf("… +20 lines"), 4, "the marker is left-aligned");
	assert.doesNotMatch(capped[marker] ?? "", /\u001b\[48;/);
	assert.ok(capped[marker]?.includes(createTheme().getFgAnsi("dim")));
	assert.ok(capped[marker]?.includes(createTheme().getFgAnsi("accent") + "Enter"));

	const cappedHints = plainCapped.find((line) => line.includes("Esc Back"));
	assert.ok(cappedHints !== undefined && !cappedHints.includes("Enter"));
	assert.ok(!capped.some((line) => line.includes("\u0007") || line.includes("evil")));
	for (const width of [24, 40, 100]) {
		const resized = view.render(width);
		assert.ok(resized.every((line) => visibleWidth(line) <= width));

		const resizedPlain = resized.map((line) => stripSgr(line).trimEnd());
		assert.ok(resizedPlain.some((line) => line.startsWith("┃   … +20 lines")));
		if (width >= 40)
			assert.ok(resizedPlain.some((line) => /… \+\d+.*Enter/.test(line)));
	}

	// Enter opens all 30 lines without the stream's cap or gutter
	view.handleInput("\r");
	const full = view.render(100).map(stripSgr);
	assert.equal(full[3], "", "the category and block headers have a blank separator");
	assert.match(full[4] ?? "", /^  \[\d{2}-\d{2}-\d{4} \d{2}:\d{2}:\d{2}\] \[assistant\] \[bash\] 1k$/);
	assert.equal(full[5], "");
	assert.ok(full.some((line) => line === "    line 30"));
	assert.ok(!full.some((line) => line.includes("… +")));
	assert.ok(!full.some((line) => line.includes("┃")));
	for (const width of [24, 40, 100]) {
		for (const line of view.render(width)) {
			assert.ok(visibleWidth(line) <= width, `full block line exceeds width ${width}: ${JSON.stringify(line)}`);
		}
	}
	view.handleInput("\u001b");
	view.handleInput("\u001b");

	// System Prompt keeps its total in the category header without a duplicate entry header
	// Two rows down: past the expanded `bash` child row to System Prompt
	view.handleInput("\u001b[B");
	view.handleInput("\u001b[B");
	view.handleInput("\r");
	const snapshotPreview = view.render(100).map((line) => stripSgr(line).trimEnd());
	assert.match(snapshotPreview[2] ?? "", /^System Prompt\s+1k/);
	assert.equal(snapshotPreview[3], "");
	assert.equal(snapshotPreview[4], "  You are pi.");
	assert.doesNotMatch(snapshotPreview.join("\n"), /\[System Prompt\]|\[\d{2}-\d{2}-\d{4}/);
});

test("UsageView shrinks the block cap with terminal height and re-caps on resize", () => {
	const longText = Array.from({ length: 30 }, (_, line) => `line ${line + 1}`).join("\n");
	const entry = (second: number) => ({
		timestamp: Date.UTC(2026, 6, 11, 15, 0, second),
		breadcrumb: ["assistant", "bash"],
		tokens: 500,
		text: longText,
	});
	const pairUsage: ContextUsageSnapshot = {
		...usage(1_000),
		categories: [{
			id: "tool-output",
			label: "Tool Output",
			tokens: 1_000,
			entries: [entry(1), entry(2)],
		}],
		estimatedTokens: 1_000,
	};
	let rows = 40;
	const view = createView(createTheme(), { usage: pairUsage }, () => {}, () => rows);
	const plain = () => view.render(80).map((line) => stripSgr(line).trimEnd());
	const headerCount = (lines: string[]) => lines.filter((line) => line.includes("[assistant] [bash]")).length;

	view.render(80);
	view.handleInput("\r");
	const full = plain();
	const counts = new Set<number>();
	let sawBoth = false;
	let sawOverflow = false;
	for (rows = 18; rows <= 40; rows++) {
		const lines = plain();
		assertFrame(lines, 80, rows);

		const marker = lines.find((line) => line.startsWith("┃") && /… \+\d+/.test(line));
		assert.ok(marker);

		const hidden = Number(/… \+(\d+)/.exec(marker)?.[1]);
		const shown = lines.filter((line) => /^┃\s+line \d+$/.test(line)).length;
		assert.equal(shown + hidden, 30, "the cap accounts for exactly the content the full view opens");
		assert.ok(shown > 0 && hidden > 0);
		counts.add(shown);
		sawBoth ||= headerCount(lines) === 2;
		sawOverflow ||= /\(1\/2\)/.test(frameText(lines));
	}
	assert.ok(counts.size > 1 && sawBoth && sawOverflow);
	rows = 40;
	assert.deepEqual(plain(), full, "height-only resize rebuilds and restores the capped stream");
});

test("UsageView refits direct full content when narrow widths share a wrap width", () => {
	// Unbreakable tokens keep wrapped lines at the clamped minimum wrap width, where widths 15 and 12
	// wrap identically but must still truncate differently
	const wideText = Array.from({ length: 30 }, (_, line) => `L${line + 1}_${"x".repeat(20)}`).join("\n");
	const wideUsage: ContextUsageSnapshot = {
		...usage(1_000),
		categories: [{
			id: "tool-output",
			label: "Tool Output",
			tokens: 1_000,
			entries: [{
				timestamp: Date.UTC(2026, 6, 11, 15, 0, 0),
				breadcrumb: ["assistant", "bash"],
				tokens: 1_000,
				text: wideText,
			}],
		}],
		estimatedTokens: 1_000,
	};
	const view = createView(createTheme(), { usage: wideUsage }, () => {}, () => 40);

	view.render(15);
	view.handleInput("\r"); // Single-entry category opens full content immediately
	assert.ok(view.render(15).map(stripSgr).some((line) => line.includes("L1_")), "full content is open");
	for (const width of [12, 15, 12]) {
		for (const line of view.render(width)) {
			assert.ok(visibleWidth(line) <= width, `full block line exceeds width ${width}: ${JSON.stringify(line)}`);
		}
	}
});

test("UsageView compacts attached skills into pi-colored badges only in user previews", () => {
	const longUnsafeName = `unsafe-${"very-long-".repeat(3)}skill`;
	const rawText = [
		'<skill name="code-style" location="/skills/code-style/SKILL.md">',
		"complete first expansion must be hidden",
		"</skill>",
		"",
		`<skill name="\u001b[31m${longUnsafeName}\u001b[0m" location="/skills/unsafe/SKILL.md">`,
		"complete second expansion must be hidden",
		"</skill>",
		"",
		"Keep this user request visible.",
		'<skill name="broken" location="/skills/broken/SKILL.md">',
		"Malformed expansion stays visible.",
	].join("\n");
	const userEntry = {
		timestamp: Date.UTC(2026, 6, 13, 12, 0, 0),
		breadcrumb: ["user"],
		tokens: 777,
		text: rawText,
	};
	const userUsage: ContextUsageSnapshot = {
		computedAt: new Date("2026-07-13T12:00:00Z"),
		categories: [{
			id: "user-messages",
			label: "User Messages",
			tokens: userEntry.tokens,
			entries: [userEntry],
		}],
		estimatedTokens: userEntry.tokens,
	};
	const view = createView(createTheme(), { usage: userUsage }, () => {}, () => 40);

	view.render(100);
	view.handleInput("\r");
	const wide = view.render(100);
	const plain = wide.map((line) => stripSgr(line).trimEnd());
	const firstBadge = wide.find((line) => stripSgr(line).includes("[skill] code-style"));
	assert.ok(firstBadge !== undefined);
	assert.ok(firstBadge.includes(createTheme().fg("customMessageLabel", createTheme().bold("[skill]"))));
	assert.ok(firstBadge.includes(createTheme().fg("customMessageText", "code-style")));
	assert.ok(plain.some((line) => line.includes(`[skill] ${longUnsafeName}`)));
	assert.ok(plain.some((line) => line.includes("Keep this user request visible.")));
	assert.ok(plain.some((line) => line.includes('<skill name="broken"')));
	assert.ok(plain.some((line) => line.includes("Malformed expansion stays visible.")));
	assert.ok(!plain.some((line) => line.includes("complete first expansion")));
	assert.ok(!plain.some((line) => line.includes("complete second expansion")));
	assert.ok(!wide.some((line) => line.includes("\u001b[31munsafe")));
	assert.equal(userEntry.text, rawText, "preview rendering does not mutate stored/model content");
	assert.ok(plain.some((line) => /\[user\] 777$/.test(line)), "the original token estimate remains visible");

	const narrow = view.render(24);
	for (const line of narrow) {
		assert.ok(visibleWidth(line) <= 24, `skill preview line exceeds width: ${JSON.stringify(line)}`);
	}

	const narrowPlain = narrow.map((line) => stripSgr(line).trimEnd());
	assert.ok(narrowPlain.some((line) => line.includes("[skill]")));
	assert.ok(narrowPlain.some((line) => line.includes("unsafe-very-long-")));
	assert.ok(!narrowPlain.some((line) => line.includes(longUnsafeName)), "long badge name wraps across lines");
});

test("UsageView drops a first content line repeating the entry name", () => {
	const rawText = [
		"pi-extension",
		"Create, extend, and modify extensions for the pi coding agent.",
		"/skills/pi-extension/SKILL.md",
	].join("\n");
	const skillUsage: ContextUsageSnapshot = {
		computedAt: new Date("2026-07-13T12:00:00Z"),
		categories: [{
			id: "skills",
			label: "Skills",
			tokens: 141,
			entries: [{ breadcrumb: ["pi-extension"], tokens: 141, text: rawText }],
		}],
		estimatedTokens: 141,
	};
	const view = createView(createTheme(), { usage: skillUsage }, () => {}, () => 24);

	view.render(80);
	view.handleInput("\r");
	const plain = view.render(80).map((line) => stripSgr(line).replace(/^[┃\s]+/, "").trimEnd());
	assert.ok(plain.some((line) => line.startsWith("Create, extend,")), "the description opens the body");
	assert.ok(plain.includes("/skills/pi-extension/SKILL.md"), "the location stays visible");
	assert.deepEqual(plain.filter((line) => line.includes("pi-extension")), [
		"[pi-extension] 141",
		"/skills/pi-extension/SKILL.md",
	], "the name shows once, in the header the estimate belongs to");
});

test("UsageView leaves skill-shaped content unchanged outside User Messages", () => {
	const rawText = [
		'<skill name="tool-doc" location="/skills/tool-doc/SKILL.md">',
		"tool output body",
		"</skill>",
	].join("\n");
	const toolUsage: ContextUsageSnapshot = {
		computedAt: new Date("2026-07-13T12:00:00Z"),
		categories: [{
			id: "tool-output",
			label: "Tool Output",
			tokens: 10,
			entries: [{ breadcrumb: ["read"], tokens: 10, text: rawText }],
		}],
		estimatedTokens: 10,
	};
	const view = createView(createTheme(), { usage: toolUsage }, () => {}, () => 24);

	view.render(80);
	view.handleInput("\r");
	const plain = view.render(80).map(stripSgr);
	assert.ok(plain.some((line) => line.includes('<skill name="tool-doc"')));
	assert.ok(plain.some((line) => line.includes("tool output body")));
	assert.ok(!plain.some((line) => line.includes("[skill] tool-doc")));
});

test("UsageView invalidation rebuilds theme-colored preview lines", () => {
	const theme = createTheme();
	const originalFg = theme.fg.bind(theme);
	let colorCode = 31;
	theme.fg = (color, text) => `\u001b[${colorCode}m${originalFg(color, text)}\u001b[0m`;

	const previewUsage: ContextUsageSnapshot = {
		computedAt: new Date("2026-07-11T12:00:00Z"),
		categories: [{
			id: "user-messages",
			label: "User Messages",
			tokens: 1,
			entries: [{ breadcrumb: ["user"], tokens: 1, text: "content" }],
		}],
		estimatedTokens: 1,
	};
	const view = createView(theme, { usage: previewUsage }, () => {}, () => 20);
	view.render(80);
	view.handleInput("\r");

	const firstHeader = view.render(80).find((line) => stripSgr(line).includes("[user]"));
	assert.match(firstHeader ?? "", /\u001b\[31m/);

	colorCode = 32;
	view.invalidate();
	const secondHeader = view.render(80).find((line) => stripSgr(line).includes("[user]"));
	assert.match(secondHeader ?? "", /\u001b\[32m/);
	assert.doesNotMatch(secondHeader ?? "", /\u001b\[31m/);
});

test("UsageView hides model metadata instead of abbreviating it", () => {
	const modelLabel = `provider/${"very-long-model-name-".repeat(4)}`;
	const view = createView(
		createTheme(),
		{ usage: { ...usage(), modelLabel } },
		() => {},
		() => 30,
	);

	const header = stripSgr(view.render(60)[2] ?? "");
	assert.match(header, /^Context Usage\s+43\.8k\/1M \(4\.4%\)$/);
	assert.doesNotMatch(header, /provider|very-long|…| · /);
});

test("UsageView respects width and height changes", () => {
	// Tall enough for the detailed map key to survive beside the complete legend at width 60
	let rows = 36;
	const notice = "Ignoring invalid color for \"skillsColor\". Expected a theme color name or a hex value.";
	const view = createView(createTheme(), { usage: usage(), notices: [notice] }, () => {}, () => rows);

	for (const width of [24, 40, 60, 80, 120]) {
		for (const line of view.render(width)) {
			assert.ok(visibleWidth(line) <= width, `line exceeds width ${width}: ${JSON.stringify(line)}`);
		}
	}

	const compactMap = view.render(60).map(stripSgr);
	assert.ok(compactMap.some((line) => /^[■◧▦⛶]{16}\s+Category:$/.test(line)));
	assert.ok(compactMap.some((line) => /\s+Map:$/.test(line)));
	assert.ok(compactMap.some((line) => line.endsWith("⛶ - Block Size: 3.9k (0.4%)")));
	assert.match(compactMap[2] ?? "", /^Context Usage\s+claude-opus-4-8 · 43\.8k\/1M \(4\.4%\)$/);

	const categoryOnly = view.render(40).map(stripSgr);
	assert.equal(categoryOnly[2], "Context Usage");
	assert.equal(categoryOnly[3], "");
	assert.equal(categoryOnly[4], "43.8k/1M (4.4%)");
	assert.ok(categoryOnly.some((line) => line.startsWith("Category:")));
	assert.ok(categoryOnly.some((line) => line.startsWith("→ ■ System")));
	assert.ok(!categoryOnly.some((line) => line.includes("claude-opus-4-8")));
	assert.ok(!categoryOnly.some((line) => line.includes("Map:")));
	assert.ok(!categoryOnly.some((line) => /[■◧▦⛶]{16}/.test(line)));

	const tall = view.render(40);
	assert.equal(tall.length, 36);
	rows = 12;

	const short = view.render(40);
	assert.equal(short.length, 12);
	assert.notStrictEqual(short, tall);
	assert.match(stripSgr(short[0] ?? ""), /^─+$/);
	assert.match(stripSgr(short.at(-1) ?? ""), /^─+$/);
});

test("formatTokens and formatPercent keep compact readable precision", () => {
	assert.equal(formatTokens(951), "951");
	assert.equal(formatTokens(3_700), "3.7k");
	assert.equal(formatTokens(50_000), "50k");
	assert.equal(formatTokens(1_000_000), "1M");
	assert.equal(formatPercent(0.004), "0.4%");
	assert.equal(formatPercent(0.042), "4.2%");
	assert.equal(formatPercent(0.956), "96%");
});

/** Background escape the test theme's `searchMatchBg` falls back to (`selectedBg`). */
const SEARCH_MATCH_BG = "\u001b[48;2;17;34;51m";

/** Send each character of `text` as its own key. */
function typeKeys(view: UsageView, text: string): void {
	for (const key of text)
		view.handleInput(key);
}

/** The rendered frame without styling or trailing spaces. */
function plainFrame(view: UsageView, width = 80): string[] {
	return view.render(width).map((line) => stripStyle(line).trimEnd());
}

/** Move the legend selection down to the category labelled `label`. */
function selectCategory(view: UsageView, label: string): void {
	const selected = new RegExp(`→ +(?:\\S+ +)?${label} \\.`);
	for (let step = 0; step < 50; step++) {
		if (plainFrame(view).some((line) => selected.test(line)))
			return;
		view.handleInput("j");
	}
	assert.fail(`no legend row ${label}`);
}

/** Select the category labelled `label` and open its preview. */
function openCategory(view: UsageView, label: string): void {
	selectCategory(view, label);
	view.handleInput("\r");
}

/** Usage whose Tool Output holds three bash results; the first match hides below the block cap. */
function searchUsage(): ContextUsageSnapshot {
	const base = usage();
	const longText = [
		...Array.from({ length: 30 }, (_, line) => `output line ${line}`),
		"the needle is here",
		...Array.from({ length: 10 }, (_, line) => `tail line ${line}`),
	].join("\n");
	const entry = (minute: number, text: string) => ({
		timestamp: Date.UTC(2026, 6, 11, 14, minute, 0),
		breadcrumb: ["bash"],
		tokens: 100,
		text,
	});

	return {
		...base,
		categories: base.categories.map((category) => category.id !== "tool-output" ? category : {
			...category,
			children: [{
				id: "tool-result:bash",
				label: "bash",
				tokens: 300,
				entries: [entry(1, "first result"), entry(2, longText), entry(3, "another needle up top")],
			}],
		}),
	};
}

test("UsageView dashboard has no category filter: / neither opens a prompt nor is advertised", () => {
	const view = createView(createTheme(), { usage: usage() }, () => {}, () => 30);
	const before = view.render(80);
	const hints = plainFrame(view).find((line) => line.includes("Enter Preview")) ?? "";
	assert.doesNotMatch(hints, /(^| )\/ /, "no / hint on the dashboard");
	view.handleInput("/");
	assert.deepEqual(view.render(80), before);
	view.handleInput("j");
	assert.notDeepEqual(view.render(80), before, "list keys still navigate");
});

test("UsageView block stream search selects the matching block and opens a capped one at its match", () => {
	const view = createView(createTheme(), { usage: searchUsage() }, () => {}, () => 30);
	openCategory(view, "Tool Output");

	let plain = plainFrame(view);
	assert.match(plain[2] ?? "", /^Tool Output/);
	assert.match(plain.join("\n"), /^ *\/ Search · C Copy · Esc Back$/m);

	view.handleInput("/");
	typeKeys(view, "needle");
	view.handleInput("\r");
	plain = plainFrame(view);
	assert.match(plain[4] ?? "", /^ {2}Search: needle +1\/2$/);
	// The first match is in the second block's hidden lines: that block is selected, its match one Enter away
	const selectedHeader = plain.find((line) => line.startsWith("┃ ["));
	assert.match(selectedHeader ?? "", /:02:00\]/);
	assert.ok(!plain.some((line) => line.includes("the needle is here")));
	assert.match(plain.join("\n"), /^ *n\/N Next\/Prev · \/ Search · C Copy · Esc Back$/m);

	view.handleInput("\r");
	const lines = view.render(80);
	plain = lines.map((line) => stripStyle(line).trimEnd());

	const matchRow = plain.findIndex((line) => line.includes("the needle is here"));
	assert.ok(matchRow > 0, "the opened block scrolls to the hidden match");
	assert.ok((lines[matchRow] ?? "").includes(SEARCH_MATCH_BG));
	assert.match(plain[4] ?? "", /^ {2}Search: needle +1\/1$/);

	// Escape returns to the stream with the search kept; n moves on to the next block's visible match
	view.handleInput("\u001b");
	assert.match(plainFrame(view)[4] ?? "", /1\/2$/);
	view.handleInput("n");
	const streamLines = view.render(80);
	plain = streamLines.map((line) => stripStyle(line).trimEnd());
	assert.match(plain[4] ?? "", /2\/2$/);

	const visibleMatch = plain.findIndex((line) => line.includes("another needle up top"));
	assert.ok(plain[visibleMatch]?.startsWith("┃"), "the block holding the match is selected");
	assert.ok((streamLines[visibleMatch] ?? "").includes(SEARCH_MATCH_BG));

	// Escape drops the search with the category preview
	view.handleInput("\u001b");
	view.handleInput("\r");
	assert.ok(!plainFrame(view).some((line) => line.includes("Search:")));
});

test("UsageView searches single-entry content and keeps every line within the width", () => {
	const view = createView(createTheme(), { usage: usage() }, () => {}, () => 30);
	openCategory(view, "read");

	let plain = plainFrame(view);
	assert.match(plain[2] ?? "", /^read/);
	assert.match(plain.join("\n"), /^ *\/ Search · C Copy · Esc Back$/m);

	view.handleInput("/");
	typeKeys(view, "SECOND");
	const lines = view.render(80);
	plain = lines.map((line) => stripStyle(line).trimEnd());
	assert.match(plain[4] ?? "", /^ {2}Search: SECOND +1\/1$/, "matching ignores case");

	const matchRow = plain.findIndex((line) => line.includes("second line"));
	assert.ok((lines[matchRow] ?? "").includes(SEARCH_MATCH_BG));
	assert.match(plain.join("\n"), /\n *Esc Clear\n/);
	for (const width of [20, 51, 80, 120]) {
		for (const line of view.render(width))
			assert.ok(visibleWidth(line) <= width, `width ${width}`);
	}

	// Escape clears an open prompt first, then returns to the legend
	view.handleInput("\u001b");
	assert.ok(!plainFrame(view).some((line) => line.includes("Search:")));
	view.handleInput("\u001b");
	assert.match(plainFrame(view)[2] ?? "", /^Context Usage/);
});

test("UsageView keeps an entry-header match when its capped block opens", () => {
	const view = createView(createTheme(), { usage: searchUsage() }, () => {}, () => 30);
	openCategory(view, "Tool Output");
	// Seconds and minutes of the second entry's header; only that header contains them
	view.handleInput("/");
	typeKeys(view, ":02:00]");
	view.handleInput("\r");
	assert.match(plainFrame(view)[4] ?? "", /1\/1$/);

	view.handleInput("\r");
	const lines = view.render(80);
	const plain = lines.map((line) => stripStyle(line).trimEnd());
	assert.match(plain[4] ?? "", /^ {2}Search: :02:00\] +1\/1$/, "the opened block still counts the header match");

	const header = plain.findIndex((line) => /^ {2}\[.*:02:00\] \[bash\]/.test(line));
	assert.ok(header > 0);
	assert.ok((lines[header] ?? "").includes(SEARCH_MATCH_BG));
});

/** Let a resolved clipboard promise update the view before the next render. */
async function settleCopy(): Promise<void> {
	await new Promise((resolve) => setImmediate(resolve));
}

/** Notice timer that never fires, so a test can read the notice at its own pace. */
const KEEP_NOTICE: ScheduleTimeout = () => () => {};

/** The frame's top border as plain text, where the copy notice appears. */
function topBorderText(view: UsageView): string {
	return plainFrame(view)[0] ?? "";
}

/** The plain top border the frame shows without a copy notice. */
function plainBorder(view: UsageView): string {
	return "─".repeat(visibleWidth(topBorderText(view)));
}

test("UsageView copies the highlighted category, block, and open content", async () => {
	const copied: string[] = [];
	const view = createView(createTheme(), { usage: searchUsage() }, () => {}, () => 30, {
		copyText: async (text) => { copied.push(text); },
		schedule: KEEP_NOTICE,
	});
	selectCategory(view, "Tool Output");
	assert.match(plainFrame(view, 100).find((line) => line.includes("Enter Preview")) ?? "", /C Copy/);

	view.handleInput("c");
	await settleCopy();
	assert.equal(copied[0], [
		"first result",
		Array.from({ length: 30 }, (_, line) => `output line ${line}`).join("\n") + "\nthe needle is here\n" +
			Array.from({ length: 10 }, (_, line) => `tail line ${line}`).join("\n"),
		"another needle up top",
	].join("\n\n"));
	assert.ok(topBorderText(view).includes(copiedNotice(copied[0] ?? "").text));

	openCategory(view, "Tool Output");
	assert.match(plainFrame(view).join("\n"), /^ *\/ Search · C Copy · Esc Back$/m);
	view.handleInput("c");
	await settleCopy();
	assert.equal(copied[1], "first result");
	assert.ok(topBorderText(view).includes(copiedNotice("first result").text));

	const single = createView(createTheme(), { usage: usage() }, () => {}, () => 30, {
		copyText: async (text) => { copied.push(text); },
		schedule: KEEP_NOTICE,
	});
	openCategory(single, "read");
	assert.match(plainFrame(single).join("\n"), /^ *\/ Search · C Copy · Esc Back$/m);
	single.handleInput("c");
	await settleCopy();
	assert.equal(copied[2], "read result content line\nsecond line");
	assert.ok(topBorderText(single).includes(copiedNotice(copied[2]).text));
});

test("UsageView reports an empty highlighted category without writing the clipboard", async () => {
	const copied: string[] = [];
	const empty: ContextUsageSnapshot = {
		computedAt: new Date("2026-07-11T12:00:00Z"),
		modelLabel: "claude-opus-4-8",
		categories: [{ id: "context-files", label: "Instruction Files", tokens: 0 }],
		estimatedTokens: 0,
	};
	const view = createView(createTheme(), { usage: empty }, () => {}, () => 30, {
		copyText: async (text) => { copied.push(text); },
		schedule: KEEP_NOTICE,
	});
	view.handleInput("c");
	await settleCopy();
	assert.deepEqual(copied, []);
	assert.match(topBorderText(view), /Nothing to copy/);
});

test("UsageView keeps the copy notice across keys until it expires, and stops publishing after close", async () => {
	const pending: Array<() => void> = [];
	const expiries: Array<() => void> = [];
	let closed = false;
	const view = createView(createTheme(), { usage: usage() }, () => { closed = true; }, () => 30, {
		copyText: () => new Promise<void>((resolve) => pending.push(resolve)),
		schedule: (callback) => {
			expiries.push(callback);
			return () => {};
		},
	});
	selectCategory(view, "Tool Output");

	view.handleInput("c");
	pending[0]?.();
	await settleCopy();
	const notice = topBorderText(view);
	assert.notEqual(notice, plainBorder(view));

	view.handleInput("j");
	assert.equal(topBorderText(view), notice);
	expiries[0]?.();
	assert.equal(topBorderText(view), plainBorder(view));
	view.handleInput("k");

	view.handleInput("c");
	view.handleInput("\u001b");
	assert.ok(closed);
	pending[1]?.();
	await settleCopy();
	assert.equal(topBorderText(view), plainBorder(view));
});

test("UsageView stops redrawing a copy result after the host disposes it", async () => {
	const pending: Array<() => void> = [];
	let refreshes = 0;
	const view = createView(createTheme(), { usage: usage() }, () => {}, () => 30, {
		copyText: () => new Promise<void>((resolve) => pending.push(resolve)),
		refresh: () => { refreshes++; },
	});
	selectCategory(view, "Tool Output");
	view.handleInput("c");
	view.dispose();

	const refreshesAtDispose = refreshes;
	pending[0]?.();
	await settleCopy();
	assert.equal(refreshes, refreshesAtDispose);
	assert.equal(topBorderText(view), plainBorder(view));
});

test("UsageView cycles icon styles with i and reports each one for saving", () => {
	const iconStyles = new Map([
		["First", { buffer: "a", free: "b", partial: "c", full: "d", compacted: "e" }],
		["Second", { buffer: "1", free: "2", partial: "3", full: "4", compacted: "5" }],
	]);
	const reported: string[] = [];
	const view = createView(
		createTheme(),
		{ usage: usage(), iconStyles, iconStyleName: "First", onIconStyleChange: (name) => reported.push(name) },
		() => {},
		() => 40,
	);
	/** The hint row of the current frame. */
	const hints = (): string => plainFrame(view, 100).find((line) => line.includes("Enter Preview")) ?? "";

	assert.ok(plainFrame(view, 100).some((line) => line.includes("d System Prompt ")));
	assert.match(hints(), /P Window\/Content %\s+I Icons: First$/, "the hint sits at the right edge");
	assert.equal(visibleWidth(hints()), 100);

	view.handleInput("i");
	assert.ok(plainFrame(view, 100).some((line) => line.includes("4 System Prompt ")), "the cached frame is dropped");
	assert.match(hints(), /I Icons: Second$/);

	view.handleInput("i");
	assert.ok(plainFrame(view, 100).some((line) => line.includes("d System Prompt ")), "the last style wraps around");
	assert.deepEqual(reported, ["Second", "First"]);
});

test("UsageView offers no icon style switch for a single style", () => {
	const iconStyles = new Map([["Only", { buffer: "a", free: "b", partial: "c", full: "d", compacted: "e" }]]);
	const reported: string[] = [];
	const view = createView(
		createTheme(),
		{ usage: usage(), iconStyles, iconStyleName: "Only", onIconStyleChange: (name) => reported.push(name) },
		() => {},
		() => 40,
	);
	const frame = plainFrame(view, 100);

	view.handleInput("i");
	assert.deepEqual(plainFrame(view, 100), frame);
	assert.ok(!frame.some((line) => line.includes("Icons:")), "the hint goes with the binding");
	assert.deepEqual(reported, []);
});

test("UsageView shortens and then drops the icon style hint on narrow rows", () => {
	const view = createView(createTheme(), { usage: usage() }, () => {}, () => 40);
	/** The hint row at one width. */
	const hints = (width: number): string => plainFrame(view, width).find((line) => line.includes("Enter Preview")) ?? "";
	/** Columns the hints left of the icon style hint occupy. */
	const leftWidth = (row: string): number => visibleWidth(row.replace(/\s+I Icons.*$/, ""));
	const gap = 3;

	const wide = hints(120);
	assert.match(wide, /C Copy.* P Window\/Content %\s+I Icons: Square$/);
	const detailedWidth = leftWidth(wide) + gap + visibleWidth("I Icons: Square");
	assert.match(hints(detailedWidth), /Content % {3}I Icons: Square$/);

	// The style name goes first, so every other hint stays
	assert.match(hints(detailedWidth - 1), /C Copy.* P Window\/Content %\s+I Icons$/);
	const shortWidth = leftWidth(wide) + gap + visibleWidth("I Icons");

	// Then the whole hint goes, before any other hint does
	const withoutSwitch = hints(shortWidth - 1);
	assert.doesNotMatch(withoutSwitch, /Icons/);
	assert.match(withoutSwitch, /C Copy.* P Window\/Content %$/);

	view.handleInput("i");
	assert.match(hints(120), /I Icons: (?!Square)\S+$/, "the binding outlives its hint");
});
