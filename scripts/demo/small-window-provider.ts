/**
 * Demo provider extension: a fake `small-window` provider whose only model has
 * a context window smaller than the demo session, to reproduce usage above
 * 100% of the window. It never calls a real model and answers every request
 * with a fixed text reply.
 *
 * Usage:
 *   pi -e . -e ./scripts/demo/small-window-provider.ts --model small-window/tiny \
 *      --session scripts/data/demo-session.jsonl --no-extensions --offline
 */
import { createFauxCore, fauxAssistantMessage, fauxText } from "@earendil-works/pi-ai";
import type { ExtensionAPI, ProviderModelConfig } from "@earendil-works/pi-coding-agent";

/** Provider id, used in `--model small-window/tiny`. */
const PROVIDER = "small-window";

const API = "small-window-demo";

/** Smaller than the demo session's context, so usage goes above 100%. */
const CONTEXT_WINDOW = 50_000;

const MODEL = {
	id: "tiny",
	name: "Tiny Window",
	reasoning: false,
	input: ["text"],
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
	contextWindow: CONTEXT_WINDOW,
	maxTokens: 4_096,
} satisfies ProviderModelConfig;

/** Registers the provider. Each request queues one fixed reply for itself. */
export default function smallWindowProvider(pi: ExtensionAPI): void {
	const core = createFauxCore({ api: API, provider: PROVIDER });

	pi.registerProvider(PROVIDER, {
		name: "Small Window",
		baseUrl: "http://localhost:0",
		apiKey: "demo",
		api: API,
		models: [MODEL],
		streamSimple: (model, context, options) => {
			core.appendResponses([fauxAssistantMessage([fauxText("ok")])]);
			return core.streamSimple(model, context, options);
		},
	});
}
