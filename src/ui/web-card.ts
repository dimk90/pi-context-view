/**
 * Pi Web's card for both views (Pi Web's ADR 0008, "A command's card" in its
 * docs/integrations.md). Pi Web runs Pi in-process with `ctx.mode` "tui" and
 * draws a `custom()` component as terminal lines in the page; a claim emitted
 * from the factory's synchronous part hands the open view to a browser module
 * instead, `web/context-card.js`, which draws these props with the page's own
 * controls.
 *
 * The claim rides Pi's event bus, where the pi CLI and RPC hosts have no
 * listener, so the TUI overlay is unchanged there. In Pi Web the TUI view is
 * still built and stays the fallback: a card that cannot load hands the open
 * request back to it.
 *
 * Props are a snapshot of what the open level shows, read again on each
 * render. Raw content enters them only after the person opens a category,
 * entry, or item, as Enter opens it in the TUI. Styled text is rendered by the
 * TUI's own helpers through a theme whose colors encode their token names, so
 * the card maps them onto the page's theme.
 */
import { Theme, type ThemeColor } from "@earendil-works/pi-coding-agent";
import { colorToHex } from "@earendil-works/pi-tui";

import {
	AUTO_COMPACT_BUFFER_CATEGORY_ID,
	type CategoryColor,
	FREE_SPACE_CATEGORY_ID,
	isHexColor,
	resolveCategoryColor,
	THEME_COLOR_NAMES,
} from "../config.ts";
import type { InjectionItem, UsagePreviewEntry } from "../model.ts";
import { normalizeInlineText } from "../text.ts";
import { collectPreviewEntries } from "../usage.ts";
import { buildInjectionRows, collectItemsById, type InjectionRow } from "./injections-model.ts";
import {
	DIFF_ONLY_NOTE,
	injectionPreviewLines,
	type InjectionsViewInput,
	previewDiffBase,
} from "./injections-view.ts";
import { BODY_INDENT } from "./layout.ts";
import { diffMarker, stateMarkers } from "./markers.ts";
import { emptyPreviewNote, findingNotes, injectionsNotes, probingDisabledNote, requestOriginLabel, thinkingNote,
	usageNote } from "./notes.ts";
import { previewLegendLines } from "./section-preview.ts";
import { statusBarLines } from "./status-bar.ts";
import { buildUsageMap, calculateFitMapScale, type UsageMap } from "./usage-map.ts";
import {
	bufferTokens,
	buildCategoryLegendRows,
	formatPercent,
	formatTokens,
	freeSpaceTokens,
	overflowTokens,
	usageEntryHeader,
	usageEntryLines,
	type UsageViewInput,
	usageSummary,
} from "./usage-view.ts";

/** Pi Web's claim for a `custom()` request; nothing else listens on this channel. */
export const PI_WEB_CLAIM_UI_EVENT = "pi-web/v1/claim-ui";
/** The card module, resolved inside this package's root; it ships through `files`. */
export const WEB_CARD_ENTRY = "./web/context-card.js";
/**
 * Where Pi Web shows the card. Both views are a snapshot the person reads and
 * closes, as the TUI overlay is, so the card takes the panel's place and the
 * session waits until it closes.
 */
export const WEB_CARD_PLACEMENT = "float";
/**
 * JSON characters one props snapshot may use. Pi Web drops props above 64 KiB
 * and keeps the last ones, so content is paged well below that.
 */
export const MAX_PROPS_CHARS = 60_000;

/** Content lines a block in a category's stream shows before `… +N lines`, as the TUI's cap. */
const BLOCK_PREVIEW_LINES = 10;
/**
 * Wrap width of styled content lines. The page wraps them again; this only
 * splits a single long line, such as minified JSON, into pageable pieces.
 */
const CARD_WRAP_WIDTH = 1_000;
/** Rows handed to the TUI's layout-dependent legend helpers, so they never collapse for space. */
const UNLIMITED_ROWS = 10_000;

/** The second form of Pi Web's claim: a command's card, its placement, and what feeds it. */
export interface WebCardClaim {
	readonly entry: string;
	readonly placement: typeof WEB_CARD_PLACEMENT;
	/** JSON the card draws, read on each render. */
	readonly props: () => unknown;
	/** What the card's `send(message)` delivers. */
	readonly onMessage: (message: unknown) => void;
}

/** Emits a claim from the factory's synchronous part; `index.ts` binds it to `pi.events`. */
export type ClaimWebCard = (claim: WebCardClaim) => void;

/** Backgrounds the TUI's helpers paint; the card maps them onto the page's theme. */
const STYLE_BACKGROUNDS = [
	"selectedBg",
	"userMessageBg",
	"customMessageBg",
	"toolPendingBg",
	"toolSuccessBg",
	"toolErrorBg",
] as const;

/**
 * How the card decodes styled text: `38;2;0;1;N` is fg token `fg[N]`, `48;2;0;2;N`
 * is bg token `bg[N]`. The card paints common tokens with the page's theme and
 * any other with `hex`, the color the host's theme gives it in the TUI: a hex
 * value, or `ansi:N` for a palette color.
 */
export interface StyleProps {
	readonly fg: readonly string[];
	readonly bg: readonly string[];
	readonly hex: Readonly<Record<string, string>>;
}

/** The style table for the host's theme. */
export function styleProps(theme: Theme): StyleProps {
	const hex: Record<string, string> = {};
	for (const name of THEME_COLOR_NAMES) {
		const value = concreteColor(theme, name);
		if (value !== undefined)
			hex[name] = value;
	}

	return { fg: THEME_COLOR_NAMES, bg: STYLE_BACKGROUNDS, hex };
}

let styleTheme: Theme | undefined;

/**
 * A truecolor theme whose every color is a marker for its token name, so text
 * the TUI's helpers style carries which token painted it. Built once: themes
 * are never modified after construction.
 */
export function webCardStyleTheme(): Theme {
	styleTheme ??= new Theme(
		Object.fromEntries(THEME_COLOR_NAMES.map((name, index) => [name, markerHex(1, index)])) as
			Record<ThemeColor, string>,
		Object.fromEntries(STYLE_BACKGROUNDS.map((name, index) => [name, markerHex(2, index)])) as
			Record<(typeof STYLE_BACKGROUNDS)[number], string>,
		"truecolor",
	);

	return styleTheme;
}

/** `#00KKNN`: kind 1 for a foreground, 2 for a background, then the token's index. */
function markerHex(kind: 1 | 2, index: number): string {
	return `#00${hexByte(kind)}${hexByte(index)}`;
}

function hexByte(value: number): string {
	return value.toString(16).padStart(2, "0");
}

/**
 * The color the TUI paints a category or token with: a literal value as
 * configured, a theme color as the active theme resolves it. One of the 16
 * palette colors stays `ansi:N`, since the host draws the palette itself (Pi
 * Web gives extensions pi's palette-based `system` theme). Undefined when this
 * Pi cannot resolve theme colors, so the card picks its own.
 */
export function concreteColor(theme: Theme, color: CategoryColor): string | undefined {
	if (isHexColor(color))
		return color;
	try {
		const concrete = (theme as Partial<Pick<Theme, "colors">>).colors?.[color];
		if (concrete === undefined)
			return undefined;

		return concrete.kind === "indexed" && concrete.index < 16 ? `ansi:${concrete.index}` : colorToHex(concrete);
	} catch {
		return undefined;
	}
}

/** A `{ type, ... }` message from the card, or undefined for anything else. */
function readMessage(message: unknown): { readonly type: string; readonly [key: string]: unknown } | undefined {
	if (typeof message !== "object" || message === null || Array.isArray(message))
		return undefined;
	const type = (message as { type?: unknown }).type;

	return typeof type === "string" ? message as { type: string } : undefined;
}

/** A non-negative integer field of a message, or undefined. */
function readIndex(value: unknown): number | undefined {
	return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : undefined;
}

/** JSON characters one value adds as an array element. */
function jsonSize(value: unknown): number {
	return JSON.stringify(value).length + 1;
}

/** Plain text of a TUI note, for the single-line fields the card shows as text. */
function plain(text: string): string {
	return normalizeInlineText(text);
}

/** Lines from `start` that fit in `budget` JSON characters, at least one. */
function pageLines(lines: readonly string[], start: number, budget: number): { lines: string[]; end: number } {
	const page: string[] = [];
	let used = 0;
	let index = start;
	while (index < lines.length) {
		const size = jsonSize(lines[index]);
		if (page.length > 0 && used + size > budget)
			break;
		page.push(lines[index] ?? "");
		used += size;
		index++;
	}

	return { lines: page, end: index };
}

/** Lines without the TUI's body indent: the card sets its content apart with its own box. */
function dedent(lines: readonly string[]): string[] {
	return lines.map((line) => line.startsWith(BODY_INDENT) ? line.slice(BODY_INDENT.length) : line);
}

/** Where a paged level starts, clamped into its content. */
function clampStart(start: number, total: number): number {
	return Math.max(0, Math.min(start, Math.max(0, total - 1)));
}

/** Notices the TUI shows inside the overlay, sanitized like there. */
function noticeTexts(notices: readonly string[] | undefined): string[] {
	return (notices ?? []).map(plain).filter((notice) => notice !== "");
}

// ---------------------------------------------------------------------------
// Usage

/** One legend row the card draws: a category, the buffer, free space, or overflow. */
interface UsageLegendProps {
	readonly kind: "category" | "buffer" | "free" | "overflow";
	readonly label: string;
	readonly depth: number;
	readonly tokens: string;
	/** Share of the context window. */
	readonly window?: string;
	/** Share of the estimated content; categories only. */
	readonly content?: string;
	/** Concrete map color; absent when the card picks its own. */
	readonly color?: string;
	/** The category holds compacted data, drawn apart in the map. */
	readonly compacted?: true;
}

/** One map scale: cells as `(legendIndex + 1) * 8 + fill`, fill 0 full, 1 partial, 2 buffer, 3 free, +4 overflow. */
interface UsageMapScaleProps {
	readonly name: "Window" | "Fit";
	readonly label?: string;
	readonly block: string;
	readonly cells: readonly number[];
}

/** What the Usage card is showing. */
type UsageLevel =
	| { readonly type: "overview" }
	/** `focus` is the entry the person came back from, selected again. */
	| { readonly type: "category"; readonly row: number; readonly start: number; readonly focus?: number }
	| { readonly type: "entry"; readonly row: number; readonly entry: number; readonly start: number };

const FILL_CODES = { full: 0, partial: 1, buffer: 2, free: 3 } as const;

/**
 * The Usage view's card: the header, map, and legend, then a category's entry
 * stream and one entry's full content once the person opens them.
 */
export class UsageWebCard {
	private readonly input: UsageViewInput;
	private readonly theme: Theme;
	private readonly style = webCardStyleTheme();
	private readonly categoryRows;
	private readonly styleTable: StyleProps;
	private level: UsageLevel = { type: "overview" };
	/** The legend row the person last opened, selected again on the overview. */
	private lastRow = 0;
	private cachedEntries: { readonly row: number; readonly entries: readonly UsagePreviewEntry[] } | undefined;
	private cachedLines: { readonly key: string; readonly lines: readonly string[] } | undefined;

	/** `theme` is the host's, read only for concrete category colors. */
	public constructor(input: UsageViewInput, theme: Theme) {
		this.input = input;
		this.theme = theme;
		this.categoryRows = buildCategoryLegendRows(input.usage.categories);
		this.styleTable = styleProps(theme);
	}

	/** The claim for this view's `custom()` request. */
	public claim(): WebCardClaim {
		return {
			entry: WEB_CARD_ENTRY,
			placement: WEB_CARD_PLACEMENT,
			props: () => this.props(),
			onMessage: (message) => this.onMessage(message),
		};
	}

	/** The JSON the card draws now. */
	public props(): Record<string, unknown> {
		const base = this.base();
		const level = this.level;
		if (level.type === "overview")
			return { ...base, level: "overview", ...this.overview() };

		const row = this.categoryRows[level.row];
		const entries = this.entries(level.row);
		const category = {
			label: plain(row?.category.label ?? ""),
			tokens: formatTokens(row?.category.tokens ?? 0),
			count: entries.length,
		};
		const budget = this.budget(base);
		if (level.type === "category") {
			const focus = level.focus === undefined ? {} : { selected: level.focus };
			return { ...base, level: "category", category, ...focus, ...this.stream(level, entries, budget) };
		}

		const entry = entries[level.entry];
		const lines = entry === undefined ? [] : this.entryLines(level, entry);
		const header = entry === undefined ? "" : usageEntryHeader(this.style, entry);
		const page = pageLines(lines, level.start, budget - jsonSize(header));

		return {
			...base,
			level: "entry",
			category,
			// A category with one entry opens straight into it, so Back returns to the overview
			back: entries.length === 1 ? "overview" : "category",
			entry: { header, lines: page.lines, start: level.start, end: page.end, total: lines.length },
		};
	}

	/** Apply one message from the card: open, page, or go back. Anything else is ignored. */
	public onMessage(message: unknown): void {
		const read = readMessage(message);
		if (read === undefined)
			return;
		const level = this.level;
		if (read.type === "back") {
			this.level = level.type === "entry" && this.entries(level.row).length > 1
				? { type: "category", row: level.row, start: this.pageStart(level.row, level.entry), focus: level.entry }
				: { type: "overview" };
			return;
		}
		if (read.type === "open" && level.type === "overview") {
			const row = readIndex(read.row);
			if (row === undefined || row >= this.categoryRows.length)
				return;
			this.lastRow = row;
			this.level = this.entries(row).length === 1
				? { type: "entry", row, entry: 0, start: 0 }
				: { type: "category", row, start: 0 };
			return;
		}
		if (read.type === "entry" && level.type === "category") {
			const entry = readIndex(read.index);
			if (entry !== undefined && entry < this.entries(level.row).length)
				this.level = { type: "entry", row: level.row, entry, start: 0 };
			return;
		}
		if (read.type === "page" && level.type !== "overview") {
			const start = readIndex(read.start);
			if (start === undefined)
				return;
			const total = level.type === "category"
				? this.entries(level.row).length
				: this.entryLines(level, this.entries(level.row)[level.entry]).length;
			this.level = level.type === "category"
				? { type: "category", row: level.row, start: clampStart(start, total) }
				: { ...level, start: clampStart(start, total) };
		}
	}

	/** The fields every level shares: title, model, summary, and notices. */
	private base(): Record<string, unknown> {
		const usage = this.input.usage;
		const summary = usageSummary(usage);
		return {
			view: "usage",
			style: this.styleTable,
			title: "Context Usage",
			model: usage.modelLabel === undefined ? undefined : plain(usage.modelLabel),
			summary: { text: summary.text, color: summary.color },
			notices: noticeTexts(this.input.notices),
		};
	}

	/** JSON characters left for a level's content next to `base`. */
	private budget(base: Record<string, unknown>): number {
		return MAX_PROPS_CHARS - JSON.stringify(base).length - 1_000;
	}

	/** Where the stream page holding `entry` starts, paging from the first entry as the card does. */
	private pageStart(row: number, entry: number): number {
		const entries = this.entries(row);
		const budget = this.budget(this.base());
		let start = 0;
		while (start < entries.length) {
			const end = this.stream({ type: "category", row, start }, entries, budget).end as number;
			if (entry < end || end <= start)
				return start;
			start = end;
		}
		return 0;
	}

	/** Legend, map, and description of the overview. */
	private overview(): Record<string, unknown> {
		const usage = this.input.usage;
		const contextWindow = usage.reported?.contextWindow;
		const hasWindow = contextWindow !== undefined && contextWindow > 0;
		const legend: UsageLegendProps[] = this.categoryRows.map((row) => ({
			kind: "category",
			label: plain(row.category.label),
			depth: row.depth,
			tokens: formatTokens(row.category.tokens),
			...(hasWindow ? { window: formatPercent(row.category.tokens / contextWindow) } : {}),
			...(usage.estimatedTokens > 0 ? { content: formatPercent(row.category.tokens / usage.estimatedTokens) } : {}),
			...this.colorField(row.rootId),
			...(row.depth === 0 && row.category.id === "compacted-data" ? { compacted: true as const } : {}),
		}));
		const capacity = (kind: "buffer" | "free" | "overflow", label: string, tokens: number, colorId?: string) => {
			legend.push({
				kind,
				label,
				depth: 0,
				tokens: formatTokens(tokens),
				...(hasWindow ? { window: formatPercent(tokens / contextWindow) } : {}),
				...(colorId === undefined ? {} : this.colorField(colorId)),
			});
		};
		const buffer = bufferTokens(usage);
		if (buffer > 0)
			capacity("buffer", "Auto-Compact Buffer", buffer, AUTO_COMPACT_BUFFER_CATEGORY_ID);
		const free = freeSpaceTokens(usage);
		if (free !== undefined)
			capacity("free", "Free Space", free, FREE_SPACE_CATEGORY_ID);
		const overflow = overflowTokens(usage);
		if (overflow > 0)
			capacity("overflow", "Overflow", overflow);

		const notes = [usageNote(), ...(this.input.probingDisabled === true ? [probingDisabledNote(this.style)] : [])];

		return {
			legend,
			selected: this.lastRow,
			estimated: formatTokens(usage.estimatedTokens),
			map: this.map(),
			notes: notes.map((note) => note.text),
		};
	}

	/** The map at the configured size, at Window scale and, when it helps, at Fit. */
	private map(): Record<string, unknown> | undefined {
		const usage = this.input.usage;
		const { columns, rows } = this.input.mapSize;
		const window = buildUsageMap(usage, columns, rows);
		if (window === undefined)
			return undefined;

		const scales: UsageMapScaleProps[] = [{ name: "Window", block: formatTokens(Math.round(window.blockTokens)), cells: this.cells(window) }];
		const contextWindow = usage.reported?.contextWindow;
		const fitScale = calculateFitMapScale(usage);
		const fit = fitScale !== undefined && contextWindow !== undefined && fitScale < contextWindow
			? buildUsageMap(usage, columns, rows, fitScale)
			: undefined;
		if (fit !== undefined && fitScale !== undefined && contextWindow !== undefined) {
			scales.push({
				name: "Fit",
				label: `Zoom ${formatTokens(contextWindow)} → ${formatTokens(fitScale)}`,
				block: formatTokens(Math.round(fit.blockTokens)),
				cells: this.cells(fit),
			});
		}

		return { columns: window.columns, rows: window.rows, scales };
	}

	/** Encode map cells against the legend's top-level rows. */
	private cells(map: UsageMap): number[] {
		const indexById = new Map(this.categoryRows.map((row, index) => [row.depth === 0 ? row.category.id : "", index]));
		return map.cells.map((cell) => {
			const legend = cell.categoryId === undefined ? -1 : indexById.get(cell.categoryId) ?? -1;
			return (legend + 1) * 8 + FILL_CODES[cell.fill] + (cell.overflow === true ? 4 : 0);
		});
	}

	/** `{ color }` with a category's concrete color, or nothing when it cannot be resolved. */
	private colorField(categoryId: string): { color?: string } {
		const hex = concreteColor(this.theme, resolveCategoryColor(this.input.categoryColors, categoryId));
		return hex === undefined ? {} : { color: hex };
	}

	/** One page of a category's entry stream: each entry's header and its first lines. */
	private stream(
		level: Extract<UsageLevel, { type: "category" }>,
		entries: readonly UsagePreviewEntry[],
		budget: number,
	): Record<string, unknown> {
		const notes = this.categoryNotes(level.row, entries);
		let used = jsonSize(notes);
		const blocks: Array<{ index: number; header: string; lines: string[]; hidden: number }> = [];
		let index = level.start;
		while (index < entries.length) {
			const entry = entries[index];
			if (entry === undefined)
				break;
			const lines = this.entryLines({ row: level.row, entry: index }, entry);
			const block = {
				index,
				header: usageEntryHeader(this.style, entry),
				lines: lines.slice(0, BLOCK_PREVIEW_LINES),
				hidden: Math.max(0, lines.length - BLOCK_PREVIEW_LINES),
			};
			const size = jsonSize(block);
			if (blocks.length > 0 && used + size > budget)
				break;
			if (blocks.length === 0 && size > budget) {
				// A block too wide for the budget keeps what fits and opens whole on request
				const page = pageLines(block.lines, 0, budget - jsonSize(block.header) - 100);
				blocks.push({ ...block, lines: page.lines, hidden: lines.length - page.lines.length });
				index++;
				break;
			}
			blocks.push(block);
			used += size;
			index++;
		}

		return { notes, blocks, start: level.start, end: index, total: entries.length };
	}

	/** Explanations the TUI shows under a category's preview: its marker legend, thinking notation, or the empty state. */
	private categoryNotes(row: number, entries: readonly UsagePreviewEntry[]): string[] {
		if (entries.length === 0)
			return [emptyPreviewNote().text];
		if (this.categoryRows[row]?.rootId === "assistant-thinking")
			return entries.some((entry) => entry.invisibleReasoning !== undefined) ? [thinkingNote().text] : [];

		return previewLegendLines(this.style, entries, {
			width: CARD_WRAP_WIDTH,
			availableRows: UNLIMITED_ROWS,
			contentLineCount: 1,
		});
	}

	/** A category's entries, chronological where every entry is message-backed. */
	private entries(row: number): readonly UsagePreviewEntry[] {
		if (this.cachedEntries?.row !== row) {
			const category = this.categoryRows[row]?.category;
			this.cachedEntries = { row, entries: category === undefined ? [] : collectPreviewEntries(category) };
		}

		return this.cachedEntries.entries;
	}

	/** Styled content lines of one entry, cached for the entry the person is reading. */
	private entryLines(at: { readonly row: number; readonly entry: number }, entry: UsagePreviewEntry | undefined): readonly string[] {
		if (entry === undefined)
			return [];
		const key = `${at.row}:${at.entry}`;
		if (this.cachedLines?.key !== key) {
			const compactSkills = this.categoryRows[at.row]?.rootId === "user-messages";
			this.cachedLines = { key, lines: dedent(usageEntryLines(this.style, entry, CARD_WRAP_WIDTH, compactSkills)) };
		}

		return this.cachedLines.lines;
	}
}

// ---------------------------------------------------------------------------
// Injections

/** What the Injections card is showing. */
type InjectionsLevel =
	| { readonly type: "overview" }
	| { readonly type: "item"; readonly id: string; readonly start: number };

/**
 * The Injections view's card: the request's origin and notes, the
 * contribution tree with each row's status, then one item's preview once the
 * person opens it.
 */
export class InjectionsWebCard {
	private readonly input: InjectionsViewInput;
	private readonly style = webCardStyleTheme();
	private readonly rows: readonly InjectionRow[];
	private readonly itemsById: ReadonlyMap<string, InjectionItem>;
	private readonly styleTable: StyleProps;
	private level: InjectionsLevel = { type: "overview" };
	/** The tree row the person last opened, selected again on the overview. */
	private lastRow: number | undefined;
	private cachedLines: { readonly id: string; readonly lines: readonly string[] } | undefined;

	/** `theme` is the host's, read only for the concrete colors of uncommon tokens. */
	public constructor(input: InjectionsViewInput, theme: Theme) {
		this.input = input;
		this.rows = buildInjectionRows(input.snapshot);
		this.itemsById = collectItemsById(input.snapshot);
		this.styleTable = styleProps(theme);
	}

	/** The claim for this view's `custom()` request. */
	public claim(): WebCardClaim {
		return {
			entry: WEB_CARD_ENTRY,
			placement: WEB_CARD_PLACEMENT,
			props: () => this.props(),
			onMessage: (message) => this.onMessage(message),
		};
	}

	/** The JSON the card draws now. */
	public props(): Record<string, unknown> {
		const base = {
			view: "injections",
			style: this.styleTable,
			title: "Context Injections",
			origin: requestOriginLabel(this.input.probe === true),
			notices: noticeTexts(this.input.notices),
		};
		const level = this.level;
		const item = level.type === "item" ? this.itemsById.get(level.id) : undefined;
		if (level.type === "overview" || item === undefined)
			return { ...base, level: "overview", ...this.overview(MAX_PROPS_CHARS - JSON.stringify(base).length - 200) };

		const header = this.itemHeader(item);
		const notes = previewLegendLines(this.style, [item], {
			width: CARD_WRAP_WIDTH,
			availableRows: UNLIMITED_ROWS,
			contentLineCount: 1,
		}, findingNotes([item, ...(item.children ?? [])]).map((note) => note.text), previewDiffBase(item));
		const lines = this.itemLines(item);
		const budget = MAX_PROPS_CHARS - JSON.stringify({ ...base, header, notes }).length - 200;
		const page = pageLines(lines, level.start, budget);

		return {
			...base,
			level: "item",
			header,
			notes,
			lines: page.lines,
			start: level.start,
			end: page.end,
			total: lines.length,
		};
	}

	/** Apply one message from the card: open a row, page, or go back. Anything else is ignored. */
	public onMessage(message: unknown): void {
		const read = readMessage(message);
		if (read === undefined)
			return;
		const level = this.level;
		if (read.type === "back") {
			this.level = { type: "overview" };
			return;
		}
		if (read.type === "open" && level.type === "overview") {
			const row = readIndex(read.row);
			const target = row === undefined ? undefined : this.rows[row];
			if (row !== undefined && target?.kind === "item" && this.itemsById.has(target.itemId)) {
				this.lastRow = row;
				this.level = { type: "item", id: target.itemId, start: 0 };
			}
			return;
		}
		if (read.type === "page" && level.type === "item") {
			const start = readIndex(read.start);
			const item = this.itemsById.get(level.id);
			if (start !== undefined && item !== undefined)
				this.level = { ...level, start: clampStart(start, this.itemLines(item).length) };
		}
	}

	/** Notes, the tree, and the total. Rows give up their status text, then their tail, before the budget. */
	private overview(budget: number): Record<string, unknown> {
		const notes = injectionsNotes(this.style, {
			...this.input,
			hiddenTools: this.input.snapshot.hiddenTools,
			items: [...this.itemsById.values()],
		}).map((note) => note.text);
		const total = this.rows.find((row) => row.kind === "total");
		const fixed = { notes, total: total === undefined ? undefined : { label: total.label, tokens: total.tokens.toLocaleString("en-US") } };
		let remaining = budget - JSON.stringify(fixed).length;
		const treeRows = this.rows.filter((row) => row.kind === "group" || row.kind === "item");
		const withStatus = treeRows.map((row) => this.rowProps(row, true));
		const rows = jsonSize(withStatus) <= remaining ? withStatus : treeRows.map((row) => this.rowProps(row, false));
		const shown: Array<Record<string, unknown>> = [];
		for (const row of rows) {
			const size = jsonSize(row);
			if (size > remaining)
				break;
			shown.push(row);
			remaining -= size;
		}

		return {
			...fixed,
			rows: shown,
			omitted: rows.length - shown.length,
			...(this.lastRow === undefined ? {} : { selected: this.lastRow }),
		};
	}

	/** One tree row: its label, value, diff, markers, and, when asked, its status-bar explanation. */
	private rowProps(row: InjectionRow, withStatus: boolean): Record<string, unknown> {
		const index = this.rows.indexOf(row);
		const diffOnly = row.kind === "item" && row.diffOnly === true;
		const status = withStatus ? statusBarLines(this.style, row, CARD_WRAP_WIDTH).map((line) => line.trimStart()) : [];

		return {
			index,
			kind: row.kind,
			label: plain(row.label),
			...(row.kind === "item" && row.labelPrefix !== undefined ? { prefix: row.labelPrefix } : {}),
			depth: row.depth,
			tokens: diffOnly ? "" : row.tokens.toLocaleString("en-US"),
			diff: row.kind === "group" || row.kind === "item" ? diffMarker(this.style, row.diff) : "",
			markers: row.kind === "item" ? stateMarkers(this.style, row) : "",
			...(status.length > 0 ? { status } : {}),
			...(row.kind === "item" ? { last: row.isLast, ...(row.parentContinues === true ? { continues: true } : {}) } : {}),
		};
	}

	/** The preview's title line: label, source and estimate, diff, accounting note, and markers. */
	private itemHeader(item: InjectionItem): Record<string, unknown> {
		const style = this.style;

		return {
			title: plain(item.label),
			source: plain(item.source.label),
			tokens: item.diffOnly === true ? undefined : `${item.tokens.toLocaleString("en-US")} tokens`,
			diff: diffMarker(style, item.diff),
			note: item.diffOnly === true ? DIFF_ONLY_NOTE : undefined,
			markers: stateMarkers(style, {
				moved: item.moved, change: item.change, forcedEdit: item.forcedEdit, requestOnly: item.requestOnly,
			}),
		};
	}

	/** Styled preview body of one item, cached for the item the person is reading. */
	private itemLines(item: InjectionItem): readonly string[] {
		if (this.cachedLines?.id !== item.id)
			this.cachedLines = { id: item.id, lines: dedent(injectionPreviewLines(this.style, item, CARD_WRAP_WIDTH)) };

		return this.cachedLines.lines;
	}
}
