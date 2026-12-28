import assert from "node:assert/strict";
import { test } from "node:test";

import {
	type ExtensionAPI,
	type ExtensionCommandContext,
	type RegisteredCommand,
	SessionManager,
} from "@earendil-works/pi-coding-agent";

import type { ContextView } from "../src/command.ts";
import registerExtension from "../src/index.ts";
import { SnapshotStore } from "../src/snapshot.ts";
import { type ModelFamily, textTokens } from "../src/token-estimate.ts";
import { createIsolatedConfigStore } from "./harness/settings.ts";
import { createView, type ViewFactory } from "./harness/ui.ts";

/** Handler Pi calls for a registered slash command. */
type CommandHandler = RegisteredCommand["handler"];

/** Extension wired to a fake Pi: the `/context` handler and a way to emit lifecycle events. */
interface RegisteredExtension {
	readonly runCommand: CommandHandler;
	readonly emit: (event: { type: string } & Record<string, unknown>) => void;
	readonly sentUserMessages: () => number;
}

/** Register the extension against a minimal Pi stub that records its handlers. */
function registerWithFakePi(snapshots = new SnapshotStore()): RegisteredExtension {
	const handlers = new Map<string, Array<(...args: unknown[]) => unknown>>();
	let commandHandler: CommandHandler | undefined;
	let sent = 0;
	const pi = {
		on: (event: string, handler: (...args: unknown[]) => unknown) => {
			handlers.set(event, [...handlers.get(event) ?? [], handler]);
		},
		registerCommand: (_name: string, options: { handler: CommandHandler }) => {
			commandHandler = options.handler;
		},
		sendUserMessage: () => {
			sent++;
		},
		getAllTools: () => [],
		getActiveTools: () => [],
		getCommands: () => [],
		getSettings: () => ({}),
		events: { emit: () => undefined },
	} as unknown as ExtensionAPI;

	registerExtension(pi, snapshots, createIsolatedConfigStore());
	assert.ok(commandHandler, "the extension registers /context");

	return {
		runCommand: commandHandler,
		emit: (event) => {
			for (const handler of handlers.get(event.type) ?? [])
				handler(event, {});
		},
		sentUserMessages: () => sent,
	};
}

/** TUI command context that records notifications and whether a view or idle wait was requested. */
function createTuiContext(onWaitForIdle: () => void = () => undefined): {
	context: ExtensionCommandContext;
	notified: Array<{ message: string; type: string }>;
	opened: () => boolean;
} {
	const notified: Array<{ message: string; type: string }> = [];
	let viewOpened = false;
	const context = {
		mode: "tui",
		hasUI: true,
		ui: {
			notify: (message: string, type: string) => notified.push({ message, type }),
			custom: async () => {
				viewOpened = true;
			},
		},
		waitForIdle: async () => onWaitForIdle(),
		// Read by the probe fallback that the refusal then discards
		getSystemPrompt: () => "base prompt",
		getSystemPromptOptions: () => ({ cwd: "/tmp" }),
	} as unknown as ExtensionCommandContext;

	return { context, notified, opened: () => viewOpened };
}

for (const view of ["usage", "injections"] satisfies ContextView[]) {
	const refusal = { message: `/context ${view} is unavailable while compaction is in progress.`, type: "warning" };

	test(`/context ${view} refuses at once while compaction is active`, async () => {
		const extension = registerWithFakePi();
		extension.emit({ type: "session_before_compact", signal: new AbortController().signal });

		let waitedForIdle = false;
		const { context, notified, opened } = createTuiContext(() => {
			waitedForIdle = true;
		});

		await extension.runCommand(view, context);

		assert.deepEqual(notified, [refusal]);
		assert.equal(opened(), false, "no view opens on a projection about to be replaced");
		assert.equal(waitedForIdle, false, "the refusal must not wait for compaction to finish");
	});

	test(`/context ${view} refuses when compaction starts while waiting for idle`, async () => {
		const extension = registerWithFakePi();
		const { context, notified, opened } = createTuiContext(() => {
			extension.emit({ type: "session_before_compact", signal: new AbortController().signal });
		});

		await extension.runCommand(view, context);

		assert.deepEqual(notified, [refusal], "the refusal replaces the fallback");
		assert.equal(opened(), false);
		assert.equal(extension.sentUserMessages(), 0, "no probe starts during compaction");
	});
}

for (const view of ["usage", "injections"] satisfies ContextView[]) {
	test(`/context ${view} estimates with the selected model's rates`, async () => {
		const prompt = "You are a test assistant. ".repeat(40);
		const session = SessionManager.inMemory("/tmp/project");
		session.appendMessage({ role: "system", content: prompt, timestamp: 1 });

		const snapshots = new SnapshotStore();
		snapshots.publish({
			id: 1, origin: "synthetic-probe", leafId: session.getLeafId(),
			changes: { conversation: [], system: [] }, guard: { status: "pending" },
		});
		const extension = registerWithFakePi(snapshots);
		/** The System Prompt estimate the view shows for one model. */
		const shownTokens = async (id: string): Promise<string | undefined> => {
			let frame = "";
			const context = {
				...createTuiContext().context,
				ui: {
					notify: () => undefined,
					custom: async (factory: ViewFactory) => {
						frame = (await createView(factory)).render(120).join("\n");
					},
				},
				model: { provider: "any", api: "any", id, contextWindow: 200_000 },
				getContextUsage: () => undefined,
				sessionManager: session,
			} as unknown as ExtensionCommandContext;
			await extension.runCommand(view, context);

			return /System Prompt \.+ +(\S+)/.exec(frame)?.[1];
		};
		const expected = (family: ModelFamily) => `${textTokens(prompt.trimEnd(), family)}`;

		assert.equal(await shownTokens("claude-test"), expected("anthropic"));
		assert.equal(await shownTokens("gpt-test"), expected("openai"));
		assert.equal(await shownTokens("qwen-test"), expected("generic"));
	});
}
