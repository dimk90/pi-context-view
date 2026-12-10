/**
 * Pi Web's card (src/ui/web-card.ts): the claim on Pi's real event bus, as Pi
 * Web hears it, and the props and messages that drive the card. Pi Web's
 * `custom()` runs the factory synchronously, so a claim emitted while it runs
 * belongs to that request; the pi CLI and RPC hosts have no listener.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";

import {
	createAgentSession,
	createEventBus,
	DefaultResourceLoader,
	type ExtensionContext,
	ModelRuntime,
	SessionManager,
	SettingsManager,
	Theme,
	type ThemeColor,
} from "@earendil-works/pi-coding-agent";

import {
	DEFAULT_CATEGORY_COLORS,
	DEFAULT_ICON_STYLE_NAME,
	DEFAULT_ICON_STYLES,
	DEFAULT_MAP_SIZE,
	THEME_COLOR_NAMES,
} from "../src/config.ts";
import registerExtension from "../src/index.ts";
import { buildSnapshot, type ContextUsageSnapshot, type InjectionItem, PI_SOURCE } from "../src/model.ts";
import { collectPreviewEntries } from "../src/usage.ts";
import { injectionPreviewLines } from "../src/ui/injections-view.ts";
import { BODY_INDENT } from "../src/ui/layout.ts";
import { formatTokens, usageEntryLines, type UsageViewInput } from "../src/ui/usage-view.ts";
import {
	concreteColor,
	InjectionsWebCard,
	MAX_PROPS_CHARS,
	PI_WEB_CLAIM_UI_EVENT,
	UsageWebCard,
	WEB_CARD_ENTRY,
	WEB_CARD_PLACEMENT,
	type WebCardClaim,
	webCardStyleTheme,
} from "../src/ui/web-card.ts";
import { createTheme } from "./harness/frame.ts";
import { startMockProvider } from "./harness/mock-provider.ts";
import { createIsolatedConfigStore, useSettings } from "./harness/settings.ts";
import { createUiContext, createView, type ViewFactory } from "./harness/ui.ts";

/** What Pi Web keeps of props at most: JSON up to 64 KiB. */
const PI_WEB_PROPS_LIMIT = 64 * 1024;
const ROOT = new URL("../", import.meta.url);

type Props = Record<string, unknown>;

/** A claim as Pi Web hears it, and whether the factory of a `custom()` request was running. */
interface HeardClaim {
	readonly claim: WebCardClaim;
	readonly duringFactory: boolean;
}

/**
 * A session on Pi's own event bus, as Pi Web creates one, with this extension
 * loaded. `host` picks the `custom()` behavior: Pi Web runs the factory, Pi's
 * RPC mode returns without calling it.
 */
async function createRuntime(t: TestContext, host: "pi-web" | "rpc") {
	let stopSession: (() => void) | undefined;
	t.after(() => stopSession?.());
	const provider = await startMockProvider();
	t.after(() => provider.close());
	const directory = await mkdtemp(join(tmpdir(), "context-web-card-test-"));
	t.after(() => rm(directory, { recursive: true, force: true }));

	const settingsManager = SettingsManager.inMemory({ cacheWarming: "off", compaction: { enabled: false } });
	useSettings(t, directory, () => settingsManager);
	const modelRuntime = await ModelRuntime.create({
		authPath: join(directory, "auth.json"), modelsPath: null, refreshOnCreate: false, allowModelNetwork: false,
	});
	const model = {
		provider: "web-card-test", id: "test", name: "Test", api: "openai-completions",
		baseUrl: provider.baseUrls["openai-completions"], reasoning: false, input: ["text"],
		contextWindow: 100_000, maxTokens: 128, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
	} satisfies NonNullable<ExtensionContext["model"]>;

	// Pi Web subscribes on the bus it hands the loader before extensions load
	const bus = createEventBus();
	let factoryRunning = false;
	const claims: HeardClaim[] = [];
	bus.on(PI_WEB_CLAIM_UI_EVENT, (data) => {
		claims.push({ claim: data as WebCardClaim, duringFactory: factoryRunning });
	});

	const resourceLoader = new DefaultResourceLoader({
		cwd: directory, agentDir: directory, settingsManager, eventBus: bus,
		noExtensions: true, noSkills: true, noPromptTemplates: true, noThemes: true, noContextFiles: true,
		extensionFactories: [
			(pi) => pi.registerProvider("web-card-test", {
				api: model.api, baseUrl: model.baseUrl, apiKey: "local-test-key", models: [model],
			}),
			(pi) => registerExtension(pi, undefined, createIsolatedConfigStore()),
		],
	});
	await resourceLoader.reload();
	const { session, extensionsResult } = await createAgentSession({
		cwd: directory, agentDir: directory, settingsManager, resourceLoader, model, modelRuntime,
		sessionManager: SessionManager.inMemory(directory), tools: [], thinkingLevel: "off",
	});
	stopSession = () => session.dispose();
	assert.deepEqual(extensionsResult.errors, []);

	const errors: string[] = [];
	const notified: string[] = [];
	await session.bindExtensions({
		mode: host === "rpc" ? "rpc" : "tui",
		onError: (error) => { errors.push(`${error.event}: ${error.error}`); },
		uiContext: createUiContext({
			notify: (message: string) => { notified.push(message); },
			custom: async (factory: ViewFactory) => {
				if (host === "rpc")
					return undefined;
				factoryRunning = true;
				try {
					createView(factory);
				} finally {
					factoryRunning = false;
				}
			},
		}),
	});

	return { session, claims, errors, notified };
}

for (const view of ["usage", "injections"] as const) {
	test(`/context ${view} claims its view for Pi Web's card from the factory's synchronous part`, async (t) => {
		const { session, claims, errors } = await createRuntime(t, "pi-web");
		await session.prompt("hello");
		await session.prompt(`/context ${view}`);

		assert.deepEqual(errors, []);
		assert.equal(claims.length, 1);
		const [{ claim, duringFactory }] = claims;
		assert.equal(duringFactory, true);
		assert.equal(claim.entry, WEB_CARD_ENTRY);
		assert.equal(claim.placement, WEB_CARD_PLACEMENT);
		const props = claim.props() as Props;
		assert.equal(props.view, view);
		assert.equal(props.level, "overview");
		assert.ok(JSON.stringify(props).length <= PI_WEB_PROPS_LIMIT);
	});
}

test("a host that never calls the factory hears no claim and still gets the refusal", async (t) => {
	const { session, claims, errors, notified } = await createRuntime(t, "rpc");
	await session.prompt("/context");
	assert.deepEqual(errors, []);
	assert.deepEqual(claims, []);
	assert.equal(notified.length, 1);
});

test("the claimed card opens a category and goes back to the row it opened", async (t) => {
	const { session, claims } = await createRuntime(t, "pi-web");
	await session.prompt("hello");
	await session.prompt("/context");
	const { claim } = claims[0] ?? assert.fail("no claim");

	const overview = claim.props() as { legend: Array<{ label: string; kind: string }> };
	const row = overview.legend.findIndex((entry) => entry.label === "User Messages");
	assert.ok(row >= 0);
	claim.onMessage({ type: "open", row });
	const opened = claim.props() as Props;
	assert.equal(opened.level, "entry", "a category with one entry opens straight into it");
	assert.match(JSON.stringify(opened), /hello/);

	claim.onMessage({ type: "back" });
	assert.deepEqual([(claim.props() as Props).level, (claim.props() as Props).selected], ["overview", row]);
});

test("the package ships the card module its claim names", async () => {
	const manifest = JSON.parse(readFileSync(new URL("package.json", ROOT), "utf8")) as { files: string[] };
	const entry = WEB_CARD_ENTRY.replace(/^\.\//, "");
	assert.ok(manifest.files.some((file) => entry === file || entry.startsWith(`${file}/`)));
	assert.ok(existsSync(new URL(entry, ROOT)));

	// A plain-JS browser module: imported by URL, as it has no type declarations
	const module = await import(new URL(entry, ROOT).href) as { default: unknown };
	assert.equal(typeof module.default, "function");
});

test("styled text names the theme token that painted it", () => {
	const style = webCardStyleTheme();
	const accent = THEME_COLOR_NAMES.indexOf("accent");
	assert.equal(style.fg("accent", "x"), `\u001b[38;2;0;1;${accent}mx\u001b[39m`);
	assert.match(style.bg("toolErrorBg", "x"), /\u001b\[48;2;0;2;\d+m/);
});

test("colors keep a palette index for the host to draw, and resolve everything else", () => {
	// Pi Web hands extensions pi's palette-based system theme: tokens name ANSI indices
	const palette = new Theme(
		Object.fromEntries(THEME_COLOR_NAMES.map((name) => [name, name === "accent" ? "#112233" : 3])) as
			Record<ThemeColor, string | number>,
		{ selectedBg: "", userMessageBg: "", customMessageBg: "", toolPendingBg: "", toolSuccessBg: "", toolErrorBg: "" },
		"truecolor",
	);
	assert.equal(concreteColor(palette, "success"), "ansi:3");
	assert.equal(concreteColor(palette, "accent"), "#112233");
	assert.equal(concreteColor(palette, "#abcdef"), "#abcdef");
});

// ---------------------------------------------------------------------------
// Props and messages, on fixed snapshots

const SECRET = "raw entry text that only an open entry shows";

function usageInput(entryText = SECRET): UsageViewInput {
	const usage: ContextUsageSnapshot = {
		computedAt: new Date("2026-12-09T00:00:00Z"),
		modelLabel: "test-model",
		reported: { tokens: 9_000, contextWindow: 200_000, percent: 4.5 },
		categories: [
			{ id: "system-prompt", label: "System Prompt", tokens: 3_000 },
			{
				id: "user-messages", label: "User Messages", tokens: 6_000,
				entries: [
					{ timestamp: 1, breadcrumb: ["user"], tokens: 3_000, text: entryText },
					{ timestamp: 2, breadcrumb: ["user"], tokens: 3_000, text: "second message" },
				],
			},
		],
		estimatedTokens: 9_000,
		autoCompactReserveTokens: 16_384,
	};

	return {
		usage,
		categoryColors: DEFAULT_CATEGORY_COLORS,
		mapSize: DEFAULT_MAP_SIZE,
		iconStyles: DEFAULT_ICON_STYLES,
		iconStyleName: DEFAULT_ICON_STYLE_NAME,
	};
}

function injectionItem(text: string): InjectionItem {
	return { id: "tool:read", kind: "tool", source: PI_SOURCE, label: "read", chars: text.length, tokens: 40, text };
}

/** Every line of a paged level, collected by following its `end` until `total`. */
function collectPages(card: UsageWebCard | InjectionsWebCard): { lines: string[]; sizes: number[] } {
	const lines: string[] = [];
	const sizes: number[] = [];
	for (;;) {
		const props = card.props() as Props & { entry?: Props };
		sizes.push(JSON.stringify(props).length);
		const page = (props.entry ?? props) as { lines: string[]; end: number; total: number };
		lines.push(...page.lines);
		if (page.end >= page.total)
			return { lines, sizes };
		card.onMessage({ type: "page", start: page.end });
	}
}

function dedent(lines: readonly string[]): string[] {
	return lines.map((line) => line.startsWith(BODY_INDENT) ? line.slice(BODY_INDENT.length) : line);
}

test("usage props carry the legend and map, and raw content only once an entry is opened", () => {
	const input = usageInput();
	const card = new UsageWebCard(input, createTheme());
	const overview = card.props() as Props & { legend: Array<Props>; map: { scales: Array<{ cells: number[] }> } };

	assert.deepEqual(overview.legend.map((row) => [row.kind, row.label, row.tokens]), [
		["category", "System Prompt", formatTokens(3_000)],
		["category", "User Messages", formatTokens(6_000)],
		["buffer", "Auto-Compact Buffer", formatTokens(16_384)],
		["free", "Free Space", formatTokens(200_000 - 9_000 - 16_384)],
	]);
	assert.equal(overview.map.scales[0]?.cells.length, DEFAULT_MAP_SIZE.columns * DEFAULT_MAP_SIZE.rows);
	assert.ok(overview.legend.every((row) => typeof row.color === "string"), "the TUI's own category colors");
	assert.doesNotMatch(JSON.stringify(overview), new RegExp(SECRET));

	card.onMessage({ type: "open", row: 1 });
	const stream = card.props() as Props & { blocks: Array<{ lines: string[] }> };
	assert.equal(stream.level, "category");
	assert.equal(stream.blocks.length, 2);
	assert.match(JSON.stringify(stream), new RegExp(SECRET));
});

test("back from an entry returns to the stream page that holds it, with that entry selected", () => {
	const card = new UsageWebCard(usageInput(), createTheme());
	card.onMessage({ type: "open", row: 1 });
	const first = card.props() as Props & { start: number; end: number };
	assert.ok(first.end > 1, "both entries fit one page");
	card.onMessage({ type: "entry", index: 1 });
	card.onMessage({ type: "back" });
	const back = card.props() as Props & { start: number; end: number };
	assert.deepEqual([back.start, back.end, back.selected], [first.start, first.end, 1]);

	card.onMessage({ type: "page", start: 0 });
	assert.equal((card.props() as Props).selected, undefined, "paging drops the selection it came back with");
});

test("back from an entry on a later stream page returns to that page", () => {
	const input = usageInput();
	const text = Array.from({ length: 12 }, () => "y".repeat(900)).join("\n");
	const entries = Array.from({ length: 12 }, (_, index) => ({ timestamp: index, breadcrumb: ["user"], tokens: 500, text }));
	const categories = input.usage.categories.map((category, index) => index === 1 ? { ...category, entries } : category);
	const card = new UsageWebCard({ ...input, usage: { ...input.usage, categories } }, createTheme());
	card.onMessage({ type: "open", row: 1 });
	const first = card.props() as Props & { end: number };
	assert.ok(first.end < entries.length, "the stream spans several pages");
	card.onMessage({ type: "page", start: first.end });
	const second = card.props() as Props & { start: number; end: number };

	card.onMessage({ type: "entry", index: second.end - 1 });
	card.onMessage({ type: "back" });
	const back = card.props() as Props & { start: number; end: number };
	assert.deepEqual([back.start, back.end, back.selected], [second.start, second.end, second.end - 1]);
});

test("messages that do not fit the open level change nothing", () => {
	const card = new UsageWebCard(usageInput(), createTheme());
	const before = JSON.stringify(card.props());
	for (const message of [undefined, null, "open", [], { type: 1 }, { type: "open", row: -1 }, { type: "open", row: 99 },
		{ type: "open", row: 1.5 }, { type: "entry", index: 0 }, { type: "page", start: 3 }, { type: "unknown" }])
		card.onMessage(message);
	assert.equal(JSON.stringify(card.props()), before);
});

test("a long entry is paged within Pi Web's props limit and every page joins to the TUI's lines", () => {
	const longText = Array.from({ length: 4_000 }, (_, index) => `line ${index} ${"x".repeat(index % 300)}`).join("\n");
	const input = usageInput(longText);
	const card = new UsageWebCard(input, createTheme());
	card.onMessage({ type: "open", row: 1 });
	card.onMessage({ type: "entry", index: 0 });

	const { lines, sizes } = collectPages(card);
	assert.ok(sizes.length > 1, "the entry spans several pages");
	assert.ok(sizes.every((size) => size <= MAX_PROPS_CHARS && size <= PI_WEB_PROPS_LIMIT));
	const [entry] = collectPreviewEntries(input.usage.categories[1] ?? assert.fail("no category"));
	assert.ok(entry !== undefined);
	assert.deepEqual(lines, dedent(usageEntryLines(webCardStyleTheme(), entry, 1_000, true)));
});

test("injections props keep item text out of the tree and page an opened item's preview", () => {
	const text = Array.from({ length: 3_000 }, (_, index) => `${SECRET} ${index}`).join("\n");
	const item = injectionItem(text);
	const card = new InjectionsWebCard({ snapshot: buildSnapshot([item]) }, createTheme());

	const overview = card.props() as Props & { rows: Array<Props & { index: number }> };
	assert.deepEqual(overview.rows.map((row) => [row.kind, row.label]), [["group", "pi"], ["item", "read"]]);
	assert.doesNotMatch(JSON.stringify(overview), new RegExp(SECRET));

	card.onMessage({ type: "open", row: overview.rows[1]?.index });
	const { lines, sizes } = collectPages(card);
	assert.ok(sizes.length > 1 && sizes.every((size) => size <= MAX_PROPS_CHARS));
	assert.deepEqual(lines, dedent(injectionPreviewLines(webCardStyleTheme(), item, 1_000)));

	card.onMessage({ type: "back" });
	assert.equal((card.props() as Props).selected, overview.rows[1]?.index);
});

test("a group row opens nothing", () => {
	const card = new InjectionsWebCard({ snapshot: buildSnapshot([injectionItem("text")]) }, createTheme());
	card.onMessage({ type: "open", row: 0 });
	assert.equal((card.props() as Props).level, "overview");
});
