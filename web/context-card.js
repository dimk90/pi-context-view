// pi-context-view's card for Pi Web (see ../src/ui/web-card.ts). Pi Web runs it in a sandboxed
// frame with no network, as one self-contained module: nothing is imported. It draws the props the
// extension sends for the open level of either view, and sends back what the person opens, pages,
// or leaves; the extension keeps the state and answers with new props. Styled text arrives as the
// TUI's own lines, whose colors name theme tokens, and is drawn with the page's theme.

const CSS = `
:root { --card-mono: ui-monospace, "SF Mono", Menlo, Consolas, "DejaVu Sans Mono", monospace; }
.cv { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
.head { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; }
.title { margin: 0; font-size: 14px; font-weight: 600; color: var(--text); }
.meta { color: var(--text-muted); font-size: 12px; }
.sep { color: var(--text-dim); }
.summary { margin-left: auto; font-variant-numeric: tabular-nums; font-weight: 500; }
.notices { margin: 0; padding: 6px 10px; border-radius: 6px; border: 1px solid color-mix(in srgb, var(--warning, #d29922) 40%, var(--border)); color: var(--text); font-size: 12px; list-style: none; }
.notes { margin: 0; padding: 0; list-style: none; color: var(--text-dim); font-size: 12px; display: flex; flex-direction: column; gap: 2px; }
.bar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.spacer { flex: 1; }
.button { font: inherit; font-size: 12px; padding: 3px 10px; border-radius: 6px; border: 1px solid var(--border); background: none; color: var(--text); cursor: pointer; }
.button:hover:not(:disabled) { background: var(--bg-hover); }
.button:disabled { opacity: 0.45; cursor: default; }
.button:focus-visible, .row:focus-visible, .block:focus-visible { outline: 2px solid var(--accent); outline-offset: -1px; }
.seg { display: inline-flex; border: 1px solid var(--border); border-radius: 6px; overflow: hidden; }
.seg button { font: inherit; font-size: 11px; padding: 2px 8px; border: 0; background: none; color: var(--text-muted); cursor: pointer; }
.seg button[aria-pressed="true"] { background: var(--bg-selected, var(--bg-hover)); color: var(--text); font-weight: 600; }
.seg-label { font-size: 11px; color: var(--text-dim); }
.dash { display: grid; grid-template-columns: minmax(0, auto) minmax(0, 1fr); gap: 16px; align-items: start; }
@media (max-width: 560px) { .dash { grid-template-columns: minmax(0, 1fr); } }
.map { display: grid; gap: 3px; width: 240px; max-width: 100%; }
.cell { aspect-ratio: 1 / 1; border-radius: 2px; box-sizing: border-box; }
.cell.partial { opacity: 0.55; }
.cell.compacted { background-image: repeating-linear-gradient(135deg, transparent 0 2px, color-mix(in srgb, var(--bg) 55%, transparent) 2px 4px); }
.cell.buffer { background: none !important; border: 1px dashed var(--text-dim); }
.cell.free { background: none !important; border: 1px solid color-mix(in srgb, var(--text-dim) 45%, transparent); }
.cell.overflow { box-shadow: 0 0 0 2px var(--danger, #f85149); }
.mapkey { font-size: 11px; color: var(--text-dim); margin-top: 6px; }
.table { display: flex; flex-direction: column; min-width: 0; }
.row { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; gap: 12px; align-items: center; padding: 2px 6px; border-radius: 4px; color: var(--text); font-variant-numeric: tabular-nums; }
.row.selectable { cursor: pointer; }
.row.selectable:hover { background: var(--bg-hover); }
.row[aria-selected="true"] { background: var(--bg-selected, var(--bg-hover)); }
.row[aria-selected="true"] .label { color: var(--accent); }
.row .label { display: flex; align-items: center; gap: 6px; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.row .label > span:last-child { overflow: hidden; text-overflow: ellipsis; }
.row .value { text-align: right; white-space: nowrap; }
.row .pct { text-align: right; min-width: 44px; color: var(--text-muted); white-space: nowrap; }
.row.depth1 .label { padding-left: 16px; color: var(--text-muted); }
.row.capacity { cursor: default; color: var(--text-muted); }
.row.head-row { color: var(--text-dim); font-size: 11px; cursor: default; }
.swatch { flex: none; width: 10px; height: 10px; border-radius: 2px; }
.swatch.dot { width: 6px; height: 6px; border-radius: 50%; margin: 0 2px; }
.swatch.buffer { background: none !important; border: 1px dashed var(--text-dim); box-sizing: border-box; }
.swatch.free { background: none !important; border: 1px solid var(--text-dim); box-sizing: border-box; }
.swatch.overflow { background: none !important; box-shadow: inset 0 0 0 2px var(--danger, #f85149); }
.row.overflow .label { color: var(--danger, #f85149); }
.scroll { max-height: 360px; overflow: auto; }
.tree .row { grid-template-columns: minmax(0, 1fr) auto auto; }
.tree .row.group { font-weight: 600; }
.tree .glyph { font-family: var(--card-mono); color: var(--text-dim); white-space: pre; }
.tree .prefix { color: var(--text-dim); }
.tree .diff, .tree .markers { white-space: nowrap; font-size: 12px; }
.total { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 12px; padding: 4px 6px 0; border-top: 1px solid var(--border); font-weight: 600; font-variant-numeric: tabular-nums; }
.status { min-height: 2.8em; padding: 6px 8px; border-radius: 6px; background: var(--bg-panel); font-size: 12px; color: var(--text-muted); }
.status div { white-space: pre-wrap; }
.blocks { display: flex; flex-direction: column; gap: 8px; }
.block { border: 1px solid var(--border); border-left: 3px solid var(--border); border-radius: 6px; padding: 6px 8px; background: var(--bg-panel); }
.block.capped { cursor: pointer; }
.block.capped:hover { border-left-color: var(--accent); }
.block .more { font-size: 11px; color: var(--text-dim); margin-top: 4px; }
.block.capped .more b { color: var(--accent); font-weight: 500; }
.styled { margin: 0; font-family: var(--card-mono); font-size: 12px; line-height: 1.45; white-space: pre-wrap; overflow-wrap: anywhere; color: var(--text); }
.content { padding: 8px 10px; border: 1px solid var(--border); border-radius: 6px; background: var(--bg); }
.header-line { font-family: var(--card-mono); font-size: 12px; white-space: pre-wrap; overflow-wrap: anywhere; }
.pager { font-size: 11px; color: var(--text-dim); font-variant-numeric: tabular-nums; }
.hint { font-size: 11px; color: var(--text-dim); }
@media (hover: none) { .hint { display: none; } }
`;

/** Page colors for the TUI's theme tokens; any other token keeps the text color. */
const FG = {
	text: "var(--text)", muted: "var(--text-muted)", dim: "var(--text-dim)", accent: "var(--accent)",
	success: "var(--success, #3fb950)", error: "var(--danger, #f85149)", warning: "var(--warning, #d29922)",
	border: "var(--border)", borderAccent: "var(--accent)", borderMuted: "var(--border)",
	mdHeading: "var(--text)", mdLink: "var(--accent)", mdCode: "var(--accent)", customMessageLabel: "var(--accent)",
	customMessageText: "var(--text)", toolDiffAdded: "var(--success, #3fb950)", toolDiffRemoved: "var(--danger, #f85149)",
	toolDiffContext: "var(--text-muted)", toolOutput: "var(--text-muted)",
	thinkingText: "var(--text-muted)",
};
const BG = {
	selectedBg: "var(--bg-selected, var(--bg-hover))",
	toolErrorBg: "color-mix(in srgb, var(--danger, #f85149) 22%, transparent)",
	toolSuccessBg: "color-mix(in srgb, var(--success, #3fb950) 18%, transparent)",
};
/**
 * The 16 palette colors, as Pi Web draws them in its light and dark schemes: the host theme names
 * a palette color as `ansi:N` and leaves its value to the page, as a terminal's palette does.
 */
const ANSI = {
	light: ["#24292f", "#cf222e", "#116329", "#7d4e00", "#0969da", "#8250df", "#1b7c83", "#6e7781",
		"#57606a", "#a40e26", "#1a7f37", "#633c01", "#218bff", "#a475f9", "#3192aa", "#8c959f"],
	dark: ["#1d222b", "#f87171", "#4ade80", "#facc15", "#60a5fa", "#c084fc", "#22d3ee", "#e5e7eb",
		"#6b7280", "#fca5a5", "#86efac", "#fde047", "#93c5fd", "#d8b4fe", "#67e8f9", "#ffffff"],
};
let scheme = "light";

/** A color from the extension: a hex value, or `ansi:N` drawn with the page's scheme. */
function paint(color) {
	if (typeof color !== "string") return undefined;
	const match = /^ansi:(\d+)$/.exec(color);
	return match ? ANSI[scheme][Number(match[1])] : color;
}

/** Category colors when the extension could not resolve the TUI's, by legend position. */
const FALLBACK = ["#6e9ef5", "#e0a24f", "#5fbf8f", "#c678dd", "#e06c75", "#56b6c2", "#d19a66", "#98c379", "#a0a8b7"];
const SUMMARY = { error: "var(--danger, #f85149)", warning: "var(--warning, #d29922)", muted: "var(--text-muted)" };
const FILLS = ["full", "partial", "buffer", "free"];
const SGR = /\u001b\[([\d;]*)m/g;

function el(tag, className, text) {
	const node = document.createElement(tag);
	if (className) node.className = className;
	if (text !== undefined) node.textContent = text;
	return node;
}

function button(label, onClick, className = "button") {
	const node = el("button", className, label);
	node.type = "button";
	node.addEventListener("click", onClick);
	return node;
}

/**
 * Text with SGR styles as spans. Only colors and attributes are read; text is set with
 * textContent, so nothing in it can become markup.
 */
function styled(text, style, className) {
	const root = el(className === "div" ? "div" : "span", className === "div" ? undefined : className);
	if (typeof text !== "string" || text === "") return root;
	const state = {};
	let last = 0;
	const flush = (end) => {
		if (end <= last) return;
		const span = el("span", undefined, text.slice(last, end));
		const css = [];
		if (state.fg) css.push(`color:${state.fg}`);
		if (state.bg) css.push(`background:${state.bg}`);
		if (state.bold) css.push("font-weight:600");
		if (state.dim) css.push("opacity:0.7");
		if (state.italic) css.push("font-style:italic");
		const lines = [state.underline && "underline", state.strike && "line-through"].filter(Boolean);
		if (lines.length) css.push(`text-decoration:${lines.join(" ")}`);
		if (css.length) span.style.cssText = css.join(";");
		root.appendChild(span);
	};
	SGR.lastIndex = 0;
	let match;
	while ((match = SGR.exec(text)) !== null) {
		flush(match.index);
		last = SGR.lastIndex;
		applySgr(state, match[1], style);
	}
	flush(text.length);
	return root;
}

function applySgr(state, params, style) {
	const codes = params === "" ? [0] : params.split(";").map(Number);
	for (let i = 0; i < codes.length; i++) {
		const code = codes[i];
		if (code === 0) for (const key of Object.keys(state)) delete state[key];
		else if (code === 1) state.bold = true;
		else if (code === 2) state.dim = true;
		else if (code === 3) state.italic = true;
		else if (code === 4) state.underline = true;
		else if (code === 9) state.strike = true;
		else if (code === 22) { state.bold = false; state.dim = false; }
		else if (code === 23) state.italic = false;
		else if (code === 24) state.underline = false;
		else if (code === 29) state.strike = false;
		else if (code === 39) state.fg = undefined;
		else if (code === 49) state.bg = undefined;
		else if ((code === 38 || code === 48) && codes[i + 1] === 2) {
			const [r, g, b] = [codes[i + 2], codes[i + 3], codes[i + 4]];
			i += 4;
			const fg = code === 38;
			// The extension's style theme: 0;1;N names fg token N, 0;2;N bg token N
			if (r === 0 && g === (fg ? 1 : 2)) {
				const name = (fg ? style.fg : style.bg)?.[b];
				if (fg) state.fg = FG[name] ?? paint(style.hex?.[name]) ?? "var(--text)";
				else state.bg = BG[name] ?? "var(--bg-hover)";
			} else if (fg) state.fg = `rgb(${r},${g},${b})`;
			else state.bg = `rgb(${r},${g},${b})`;
		} else if ((code === 38 || code === 48) && codes[i + 1] === 5) i += 2;
	}
}

function styledLines(lines, style) {
	const pre = el("pre", "styled");
	(lines || []).forEach((line, index) => {
		if (index > 0) pre.appendChild(document.createTextNode("\n"));
		pre.appendChild(styled(line, style));
	});
	return pre;
}

function notesList(notes, style) {
	const list = el("ul", "notes");
	for (const note of notes || []) {
		const item = el("li");
		item.appendChild(styled(note, style));
		list.appendChild(item);
	}
	return list;
}

export default function contextCard(initial) {
	let card = initial;
	/** View-local toggles, as the TUI keeps them: map scale and percentage scale. */
	let mapScale = 0;
	let percent = "window";
	/** Selected row of the level on screen. */
	let selected = 0;
	let selectedView = null;
	let scroller = null;
	let rows = [];

	const style = el("style");
	style.textContent = CSS;
	document.head.appendChild(style);
	const root = el("div", "cv");
	card.el.appendChild(root);

	const send = (message) => card.send(message);
	const props = () => card.props || {};

	function header(p) {
		const head = el("div", "head");
		head.appendChild(el("h1", "title", p.title || "Context"));
		if (p.view === "usage") {
			if (p.model) head.append(el("span", "sep", "·"), el("span", "meta", p.model));
			if (p.level === "overview" && p.map && p.map.scales[mapScale] && p.map.scales[mapScale].label) {
				head.append(el("span", "sep", "·"), el("span", "meta", p.map.scales[mapScale].label));
			}
			const summary = el("span", "summary", p.summary ? p.summary.text : "");
			if (p.summary && SUMMARY[p.summary.color]) summary.style.color = SUMMARY[p.summary.color];
			head.appendChild(summary);
		} else if (p.origin) {
			head.append(el("span", "sep", "·"), el("span", "meta", p.origin));
		}
		return head;
	}

	function noticesBlock(p) {
		if (!p.notices || p.notices.length === 0) return null;
		const list = el("ul", "notices");
		for (const notice of p.notices) list.appendChild(el("li", undefined, notice));
		return list;
	}

	function pager(label, start, end, total, onPage, backStep) {
		if (start === 0 && end >= total) return null;
		const bar = el("div", "bar");
		bar.appendChild(el("span", "pager", `${label} ${total === 0 ? 0 : start + 1}–${end} of ${total}`));
		bar.appendChild(el("span", "spacer"));
		const prev = button("Previous", () => onPage(Math.max(0, start - backStep)));
		prev.disabled = start === 0;
		const next = button("Next", () => onPage(end));
		next.disabled = end >= total;
		bar.append(prev, next);
		return bar;
	}

	function backBar(title, meta, extra) {
		const bar = el("div", "bar");
		bar.appendChild(button("← Back", () => send({ type: "back" })));
		const name = el("span", "title", title);
		bar.appendChild(name);
		if (meta) bar.appendChild(el("span", "meta", meta));
		if (extra) for (const node of extra) if (node) bar.appendChild(node);
		return bar;
	}

	// ----- Usage

	function categoryColor(p, index) {
		const row = p.legend[index];
		if (row && row.color) return paint(row.color);
		return FALLBACK[index % FALLBACK.length];
	}

	function mapBlock(p) {
		const map = p.map;
		if (!map) return null;
		const scale = map.scales[Math.min(mapScale, map.scales.length - 1)];
		const box = el("div");
		const grid = el("div", "map");
		grid.style.gridTemplateColumns = `repeat(${map.columns}, minmax(0, 1fr))`;
		grid.setAttribute("role", "img");
		grid.setAttribute("aria-label", `Context map, ${scale.name} scale`);
		const bufferColor = p.legend.find((row) => row.kind === "buffer");
		const freeColor = p.legend.find((row) => row.kind === "free");
		for (const code of scale.cells) {
			const legend = Math.floor(code / 8) - 1;
			const fill = FILLS[code % 4];
			const overflow = (code & 4) !== 0;
			const cell = el("div", `cell ${fill}${overflow ? " overflow" : ""}`);
			if (fill === "full" || fill === "partial") {
				cell.style.background = legend >= 0 ? categoryColor(p, legend) : "var(--text-dim)";
				if (legend >= 0 && p.legend[legend].compacted) cell.classList.add("compacted");
			} else {
				const row = fill === "buffer" ? bufferColor : freeColor;
				if (row && row.color) cell.style.borderColor = paint(row.color);
			}
			grid.appendChild(cell);
		}
		box.appendChild(grid);
		box.appendChild(el("div", "mapkey", `Block ≈ ${scale.block} tokens`));
		return box;
	}

	function legendBlock(p) {
		const table = el("div", "table");
		table.setAttribute("role", "listbox");
		table.setAttribute("aria-label", "Categories");
		const head = el("div", "row head-row");
		head.append(el("span", undefined, "Category"), el("span", "value", "Tokens"), el("span", "pct", percent === "window" ? "% Window" : "% Content"));
		table.appendChild(head);
		rows = [];
		p.legend.forEach((row, index) => {
			const node = el("div", `row ${row.kind === "category" ? "selectable" : "capacity"} depth${row.depth} ${row.kind}`);
			const label = el("span", "label");
			const swatch = el("span", `swatch${row.depth > 0 ? " dot" : ""} ${row.kind}`);
			if (row.kind !== "overflow") swatch.style.background = row.kind === "category" ? categoryColor(p, row.depth > 0 ? rootIndex(p, index) : index) : (paint(row.color) || "var(--text-dim)");
			if (row.kind === "buffer" || row.kind === "free") swatch.style.borderColor = paint(row.color) || "var(--text-dim)";
			label.append(swatch, el("span", undefined, row.label));
			const pct = percent === "window" ? row.window : row.kind === "category" ? row.content : "";
			node.append(label, el("span", "value", row.tokens), el("span", "pct", pct || ""));
			if (row.kind === "category") {
				const at = rows.length;
				node.setAttribute("role", "option");
				node.tabIndex = -1;
				node.addEventListener("click", () => { selected = at; send({ type: "open", row: index }); });
				node.addEventListener("mousemove", () => select(at, false));
				rows.push({ node, index, open: () => send({ type: "open", row: index }) });
			}
			table.appendChild(node);
		});
		return table;
	}

	function rootIndex(p, index) {
		for (let i = index; i >= 0; i--) if (p.legend[i].depth === 0) return i;
		return index;
	}

	function usageOverview(p) {
		const parts = [];
		const dash = el("div", "dash");
		const map = mapBlock(p);
		if (map) dash.appendChild(map);
		dash.appendChild(legendBlock(p));
		parts.push(dash);
		const bar = el("div", "bar");
		if (p.map && p.map.scales.length > 1) {
			bar.appendChild(el("span", "seg-label", "Map"));
			bar.appendChild(segmented(p.map.scales.map((scale) => scale.name), mapScale, (index) => { mapScale = index; render(); }));
		}
		if (p.legend.some((row) => row.window) || p.legend.some((row) => row.content)) {
			bar.appendChild(el("span", "seg-label", "%"));
			bar.appendChild(segmented(["Window", "Content"], percent === "window" ? 0 : 1, (index) => { percent = index === 0 ? "window" : "content"; render(); }));
		}
		bar.appendChild(el("span", "spacer"));
		bar.appendChild(el("span", "hint", `Estimated ${p.estimated} · Enter open · Z zoom · P % · Esc close`));
		parts.push(bar);
		parts.push(notesList(p.notes, p.style));
		return parts;
	}

	function segmented(labels, active, onPick) {
		const seg = el("span", "seg");
		labels.forEach((label, index) => {
			const node = button(label, () => onPick(index), "");
			node.setAttribute("aria-pressed", String(index === active));
			seg.appendChild(node);
		});
		return seg;
	}

	function usageCategory(p) {
		const c = p.category;
		const parts = [backBar(c.label, `${c.tokens} tokens · ${c.count} ${c.count === 1 ? "entry" : "entries"}`)];
		if (p.notes && p.notes.length) parts.push(notesList(p.notes, p.style));
		const blocks = el("div", "blocks");
		rows = [];
		for (const block of p.blocks || []) {
			const node = el("div", `block${block.hidden > 0 ? " capped" : ""}`);
			node.appendChild(styled(block.header, p.style, "header-line"));
			node.appendChild(styledLines(block.lines, p.style));
			if (block.hidden > 0) {
				const more = el("div", "more", `… +${block.hidden} lines · `);
				more.appendChild(el("b", undefined, "View all"));
				node.appendChild(more);
				node.tabIndex = -1;
				node.addEventListener("click", () => send({ type: "entry", index: block.index }));
				rows.push({ node, open: () => send({ type: "entry", index: block.index }) });
			}
			blocks.appendChild(node);
		}
		const page = pager("Entries", p.start, p.end, p.total, (start) => send({ type: "page", start }), Math.max(1, p.end - p.start));
		if (page) parts.push(page);
		parts.push(blocks);
		if (page) parts.push(pager("Entries", p.start, p.end, p.total, (start) => send({ type: "page", start }), Math.max(1, p.end - p.start)));
		return parts;
	}

	function contentView(p, title, meta, extra, headerLine, notes, body) {
		const parts = [backBar(title, meta, extra)];
		if (headerLine) parts.push(styled(headerLine, p.style, "header-line"));
		if (notes && notes.length) parts.push(notesList(notes, p.style));
		const step = Math.max(1, body.end - body.start);
		const page = pager("Lines", body.start, body.end, body.total, (start) => send({ type: "page", start }), step);
		if (page) parts.push(page);
		const content = el("div", "content");
		if (body.total === 0) content.appendChild(el("span", "meta", "No content."));
		else content.appendChild(styledLines(body.lines, p.style));
		parts.push(content);
		if (page) parts.push(pager("Lines", body.start, body.end, body.total, (start) => send({ type: "page", start }), step));
		return parts;
	}

	function usageEntry(p) {
		const e = p.entry;
		return contentView(p, p.category.label, `${p.category.tokens} tokens`, null, e.header, null, e);
	}

	// ----- Injections

	function treeGlyph(row, groupContinues) {
		if (row.kind === "group") return "";
		if (row.depth === 1) return row.last ? "└─ " : "├─ ";
		return `${row.continues ? "│  " : "   "}${row.last ? "└─ " : "├─ "}`;
	}

	function statusBlock(p) {
		const box = el("div", "status");
		box.setAttribute("aria-live", "polite");
		const row = p.rows[selectedRow(p)];
		if (row && row.status) for (const line of row.status) box.appendChild(styled(line, p.style, "div"));
		else box.appendChild(el("div", undefined, row && row.kind === "item" ? "Enter opens its content." : "Select a row to see its changes."));
		return box;
	}

	function selectedRow(p) {
		const selectable = p.rows.map((row, index) => index).filter((index) => p.rows[index].kind === "item");
		return selectable[Math.min(selected, selectable.length - 1)] ?? -1;
	}

	function injectionsOverview(p) {
		const parts = [];
		if (p.notes && p.notes.length) parts.push(notesList(p.notes, p.style));
		const wrap = el("div", "scroll");
		const tree = el("div", "table tree");
		tree.setAttribute("role", "listbox");
		tree.setAttribute("aria-label", "Contributions");
		rows = [];
		let status;
		p.rows.forEach((row) => {
			const node = el("div", `row ${row.kind}${row.kind === "item" ? " selectable" : ""}`);
			const label = el("span", "label");
			const glyph = treeGlyph(row);
			if (glyph) label.appendChild(el("span", "glyph", glyph));
			const text = el("span");
			if (row.prefix) text.appendChild(el("span", "prefix", row.prefix));
			text.appendChild(document.createTextNode(row.label));
			label.appendChild(text);
			const extra = el("span", "diff");
			extra.appendChild(styled(row.diff, p.style));
			extra.appendChild(styled(row.markers, p.style));
			node.append(label, el("span", "value", row.tokens), extra);
			if (row.kind === "item") {
				const at = rows.length;
				node.setAttribute("role", "option");
				node.tabIndex = -1;
				node.addEventListener("click", () => { selected = at; send({ type: "open", row: row.index }); });
				node.addEventListener("mousemove", () => select(at, false));
				rows.push({ node, index: row.index, open: () => send({ type: "open", row: row.index }) });
			}
			tree.appendChild(node);
		});
		if (p.omitted > 0) tree.appendChild(el("div", "row capacity", `${p.omitted} more rows not shown.`));
		wrap.appendChild(tree);
		scroller = wrap;
		parts.push(wrap);
		if (p.total) {
			const total = el("div", "total");
			total.append(el("span", undefined, p.total.label), el("span", "value", p.total.tokens));
			parts.push(total);
		}
		status = statusBlock(p);
		parts.push(status);
		parts.push(el("div", "hint", "↑↓ select · Enter open · Esc close"));
		return parts;
	}

	function injectionsItem(p) {
		const h = p.header;
		const meta = [h.source, h.tokens].filter(Boolean).join(" · ");
		const extra = [styled(h.diff, p.style), h.note ? el("span", "meta", `· ${h.note}`) : null, styled(h.markers, p.style)];
		return contentView(p, h.title, meta, extra, null, p.notes, p);
	}

	// ----- Frame

	function select(index, scroll) {
		if (rows.length === 0) return;
		selected = Math.max(0, Math.min(index, rows.length - 1));
		rows.forEach((row, at) => row.node.setAttribute("aria-selected", String(at === selected)));
		const p = props();
		if (p.view === "injections" && p.level === "overview") {
			const old = root.querySelector(".status");
			if (old) old.replaceWith(statusBlock(p));
		}
		if (scroll) rows[selected].node.scrollIntoView({ block: "nearest" });
	}

	function render() {
		const p = props();
		scheme = card.colorScheme === "dark" ? "dark" : "light";
		const view = `${p.view}:${p.level}`;
		let restore = null;
		if (view !== selectedView) {
			// Back from a preview selects the row it came from, as the TUI does; the extension
			// names it, so this holds after a reload too
			selected = 0;
			if (p.level === "overview" && typeof p.selected === "number") restore = p.selected;
			selectedView = view;
			mapScale = Math.min(mapScale, p.map ? p.map.scales.length - 1 : 0);
		}
		const keepScroll = scroller && scroller.isConnected ? scroller.scrollTop : 0;
		scroller = null;
		root.replaceChildren();
		root.appendChild(header(p));
		const notices = noticesBlock(p);
		if (notices) root.appendChild(notices);
		let parts = [];
		if (p.view === "usage") {
			if (p.level === "overview") parts = usageOverview(p);
			else if (p.level === "category") parts = usageCategory(p);
			else if (p.level === "entry") parts = usageEntry(p);
		} else if (p.view === "injections") {
			parts = p.level === "item" ? injectionsItem(p) : injectionsOverview(p);
		}
		for (const part of parts) if (part) root.appendChild(part);
		if (restore !== null) {
			const at = rows.findIndex((row) => row.index === restore);
			if (at >= 0) selected = at;
		}
		if (rows.length > 0) select(selected, restore !== null);
		if (scroller && p.level === "overview") scroller.scrollTop = keepScroll;
	}

	function onKey(event) {
		if (event.metaKey || event.ctrlKey || event.altKey) return;
		const p = props();
		const key = event.key;
		if (key === "Escape") {
			event.preventDefault();
			if (p.level === "overview") card.cancel();
			else send({ type: "back" });
			return;
		}
		if ((key === "ArrowDown" || key === "j") && rows.length) { event.preventDefault(); select(selected + 1, true); return; }
		if ((key === "ArrowUp" || key === "k") && rows.length) { event.preventDefault(); select(selected - 1, true); return; }
		if (key === "Enter" && rows[selected]) { event.preventDefault(); rows[selected].open(); return; }
		if (p.view === "usage" && p.level === "overview") {
			if ((key === "z" || key === "Z") && p.map && p.map.scales.length > 1) { mapScale = (mapScale + 1) % p.map.scales.length; render(); }
			if (key === "p" || key === "P") { percent = percent === "window" ? "content" : "window"; render(); }
		}
	}

	document.addEventListener("keydown", onKey);
	render();

	return {
		update(next) {
			card = next;
			render();
		},
		dispose() {
			document.removeEventListener("keydown", onKey);
			style.remove();
		},
	};
}
