import assert from "node:assert/strict";
import { test } from "node:test";

import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";

import {
	CONTEXT_COMMAND_DESCRIPTION,
	getContextArgumentCompletions,
	parseContextCommand,
	reportCommandMessage,
	reportCompactionInProgress,
	reportConfigDefaults,
	reportUnsupportedPi,
	reportViewUnavailable,
	resolveRequestSnapshot,
} from "../src/command.ts";
import { CompactionState } from "../src/compaction.ts";
import { MIN_PI_VERSION } from "../src/pi-version.ts";
import { ProbeFilter } from "../src/probe/filter.ts";
import { SilentProbe } from "../src/probe/silent-probe.ts";
import { ProbeTrigger } from "../src/probe/trigger.ts";
import { type RequestSnapshot, SnapshotStore } from "../src/snapshot.ts";
import { readProbeToken } from "../src/probe/token.ts";
// Never read the developer's global settings during unit tests
import "./harness/settings.ts";

/** Collect what a command reports through the TUI notification path. */
function createNotifyingContext(): {
	context: ExtensionCommandContext;
	notified: Array<{ message: string; type: string }>;
} {
	const notified: Array<{ message: string; type: string }> = [];
	const context = {
		hasUI: true,
		ui: { notify: (message: string, type: string) => notified.push({ message, type }) },
	} as unknown as ExtensionCommandContext;

	return { context, notified };
}

test("parseContextCommand defaults to Usage and accepts the explicit grammar", () => {
	assert.deepEqual(parseContextCommand(""), { type: "view", view: "usage" });
	assert.deepEqual(parseContextCommand(" Usage "), { type: "view", view: "usage" });
	assert.deepEqual(parseContextCommand("injections"), { type: "view", view: "injections" });
	assert.deepEqual(parseContextCommand(" CONFIG "), { type: "config" });
	assert.equal(parseContextCommand("runtime").type, "invalid");
	assert.equal(parseContextCommand("runtime on").type, "invalid");
	assert.equal(parseContextCommand("runtime off").type, "invalid");
	assert.deepEqual(parseContextCommand("usage extra"), {
		type: "invalid",
		message: "Usage: /context [usage|injections|config]",
	});
});

test("command registration and completions expose the supported grammar", () => {
	assert.equal(
		CONTEXT_COMMAND_DESCRIPTION,
		"[usage|injections|config] - Inspect context usage, injections",
	);
	assert.deepEqual(
		getContextArgumentCompletions("")?.map((item) => item.value),
		["usage", "injections", "config"],
	);
	assert.deepEqual(
		getContextArgumentCompletions("inj")?.map((item) => [item.value, item.description]),
		[["injections", "Explore the latest request's injections"]],
	);
	assert.deepEqual(
		getContextArgumentCompletions(" C")?.map((item) => item.value),
		["config"],
	);
	assert.equal(getContextArgumentCompletions("run"), null);
	assert.equal(getContextArgumentCompletions("unknown"), null);
});

test("reportCommandMessage sanitizes and caps untrusted message text", () => {
	const { context, notified } = createNotifyingContext();

	reportCommandMessage(context, 'Ignoring unknown key "\u001b[31mred\u0007"', "warning");
	reportCommandMessage(context, "x".repeat(600), "error");

	assert.deepEqual(notified[0], { message: 'Ignoring unknown key "red"', type: "warning" });
	assert.equal(notified[1]?.message.length, 500);
	assert.ok(notified[1]?.message.endsWith("\u2026"));
});

test("reportConfigDefaults keeps emoji intact at the message limit", () => {
	const { context, notified } = createNotifyingContext();
	const prefix = "Created default configuration: ";
	const directory = `/home/${`${"x".repeat(100)}/`.repeat(4)}`;
	const boundary = directory + "x".repeat(498 - prefix.length - directory.length);

	reportConfigDefaults(context, { type: "created", filePath: "/home/😀/pi-context-view.json" });
	reportConfigDefaults(context, { type: "created", filePath: `${boundary}😀/pi-context-view.json` });
	reportConfigDefaults(context, { type: "created", filePath: `${boundary.slice(0, -1)}😀/pi-context-view.json` });

	assert.equal(notified[0]?.message, `${prefix}/home/😀/pi-context-view.json`);
	assert.equal(notified[1]?.message, `${prefix}${boundary}…`);
	assert.equal(notified[2]?.message, `${prefix}${boundary.slice(0, -1)}😀…`);
});

test("reportCommandMessage preserves the limit and unchanged text", () => {
	const { context, notified } = createNotifyingContext();

	reportCommandMessage(context, "plain text", "info");
	reportCommandMessage(context, "x".repeat(500), "info");
	reportCommandMessage(context, "x".repeat(501), "info");
	reportCommandMessage(context, "😀".repeat(250), "info");
	reportCommandMessage(context, "😀".repeat(5000), "info");
	reportCommandMessage(context, "-999999", "info");
	reportCommandMessage(context, "9".repeat(10000), "info");

	assert.equal(notified[0]?.message, "plain text");
	assert.equal(notified[1]?.message, "x".repeat(500));
	assert.equal(notified[2]?.message, `${"x".repeat(499)}…`);
	assert.equal(notified[3]?.message, "😀".repeat(250));
	assert.equal(notified[4]?.message, `${"😀".repeat(249)}…`);
	assert.equal(notified[5]?.message, "-999999");
	assert.equal(notified[6]?.message, `${"9".repeat(499)}…`);
});

test("reportViewUnavailable names the refused view instead of the whole command", () => {
	const { context, notified } = createNotifyingContext();

	reportViewUnavailable(context, "usage");
	reportViewUnavailable(context, "injections");

	// Only views are refused; /context config needs no UI and runs in every mode
	assert.deepEqual(notified, [
		{ message: "/context usage needs a UI that can show custom views.", type: "warning" },
		{ message: "/context injections needs a UI that can show custom views.", type: "warning" },
	]);
});

test("reportCompactionInProgress names the refused view", () => {
	const { context, notified } = createNotifyingContext();

	reportCompactionInProgress(context, "usage");
	reportCompactionInProgress(context, "injections");

	assert.deepEqual(notified, [
		{ message: "/context usage is unavailable while compaction is in progress.", type: "warning" },
		{ message: "/context injections is unavailable while compaction is in progress.", type: "warning" },
	]);
});

test("reportUnsupportedPi names the required and the running Pi version", () => {
	const { context, notified } = createNotifyingContext();

	reportUnsupportedPi(context, "1.2.0");

	assert.deepEqual(notified, [{
		message: `/context requires Pi ${MIN_PI_VERSION} or newer. This is Pi 1.2.0. Nothing was captured.`,
		type: "error",
	}]);
});

test("reportConfigDefaults reports every write outcome with its own severity", () => {
	const { context, notified } = createNotifyingContext();
	const filePath = "/agent/extensions/pi-context-view.json";

	reportConfigDefaults(context, { type: "created", filePath });
	reportConfigDefaults(context, { type: "completed", filePath });
	reportConfigDefaults(context, { type: "unchanged", filePath });
	// OS error text is untrusted, so it must reach the terminal sanitized
	reportConfigDefaults(context, { type: "failed", filePath, reason: "EACCES: \u001b[31mdenied\u0007" });

	assert.deepEqual(notified, [
		{ message: `Created default configuration: ${filePath}`, type: "info" },
		{ message: `Configuration already exists. Added missing defaults: ${filePath}`, type: "info" },
		{ message: `Configuration already has every setting. Left unchanged: ${filePath}`, type: "info" },
		{ message: `Cannot write default configuration to ${filePath}: EACCES: denied`, type: "error" },
	]);
});

test("resolveRequestSnapshot sends the synthetic prompt inside the probe token scope", async () => {
	const probe = new SilentProbe(new ProbeFilter());
	const compaction = new CompactionState();
	let sentContent: string | undefined;
	let tokenDuringSend: string | undefined;
	const pi = {
		getSettings: () => ({}),
		sendUserMessage: (content: string) => {
			sentContent = content;
			tokenDuringSend = readProbeToken();
			// No agent lifecycle follows in this harness; end the attempt at once
			probe.fail("startup", "No agent run in this harness.");
		},
	} as unknown as ExtensionAPI;
	const context = {
		model: { provider: "anthropic", id: "test-model" },
		hasPendingMessages: () => false,
		getContextUsage: () => undefined,
		modelRegistry: { hasConfiguredAuth: () => true },
		ui: { setWorkingVisible: () => undefined },
		waitForIdle: async () => undefined,
	} as unknown as ExtensionCommandContext;

	const store = new SnapshotStore();
	const trigger = new ProbeTrigger({ pi, probe, snapshots: store, compaction });
	const result = await resolveRequestSnapshot(store, trigger, context, true);

	assert.equal(sentContent, "", "the probe prompt carries no instructions of its own");
	assert.equal(probe.claimInput({ source: "extension" }, tokenDuringSend), true,
		"the send must carry this attempt's token");
	assert.equal(readProbeToken(), undefined, "the token must not outlive the send");
	assert.equal(result.type, "missing");
});

test("resolveRequestSnapshot skips the probe when compaction starts while waiting for idle", async () => {
	const probe = new SilentProbe(new ProbeFilter());
	const compaction = new CompactionState();
	const controller = new AbortController();
	let sentUserMessages = 0;
	let waitedForIdle = false;
	const pi = {
		sendUserMessage: () => {
			sentUserMessages++;
		},
	} as unknown as ExtensionAPI;
	const context = {
		waitForIdle: async () => {
			waitedForIdle = true;
			compaction.begin(controller.signal);
		},
	} as unknown as ExtensionCommandContext;

	const store = new SnapshotStore();
	const trigger = new ProbeTrigger({ pi, probe, snapshots: store, compaction });
	const result = await resolveRequestSnapshot(store, trigger, context, true);

	assert.equal(waitedForIdle, true);
	assert.equal(sentUserMessages, 0);
	assert.equal(result.type, "missing");

	const unusedAttempt = probe.start({ timeoutMs: 1_000 });
	assert.equal(unusedAttempt.started, true, "skipping compaction must not consume the runtime's probe attempt");
	probe.fail("shutdown");

	const outcome = await unusedAttempt.completion;
	assert.equal(outcome.status === "failed" ? outcome.cause : undefined, "shutdown");
});

/** A published snapshot with no changes; only its identity matters to snapshot resolution. */
function requestSnapshot(id: number, origin: RequestSnapshot["origin"]): RequestSnapshot {
	return {
		id, origin, leafId: null,
		changes: { conversation: [], system: [] },
		guard: { status: "incomplete", reason: "No payload." },
	};
}

test("resolveRequestSnapshot returns the latest snapshot without probing", async () => {
	const store = new SnapshotStore();
	const trigger = { request: async () => assert.fail("no probe while a snapshot exists") } as unknown as ProbeTrigger;
	const context = { waitForIdle: async () => assert.fail("no wait while a snapshot exists") } as unknown as
		ExtensionCommandContext;

	store.publish(requestSnapshot(1, "synthetic-probe"));
	const probe = await resolveRequestSnapshot(store, trigger, context, true);
	store.publish(requestSnapshot(2, "real-turn"));

	const real = await resolveRequestSnapshot(store, trigger, context, true);

	assert.equal(probe.type === "snapshot" ? probe.snapshot.origin : undefined, "synthetic-probe");
	assert.equal(real.type === "snapshot" ? real.snapshot.id : undefined, 2, "a real request replaces the probe");
});

test("resolveRequestSnapshot takes a snapshot a running turn published before idle, without probing", async () => {
	const store = new SnapshotStore();
	const trigger = {
		request: async () => assert.fail("the running turn supplies the snapshot"),
	} as unknown as ProbeTrigger;
	const context = {
		waitForIdle: async () => store.publish(requestSnapshot(1, "real-turn")),
	} as unknown as ExtensionCommandContext;

	const result = await resolveRequestSnapshot(store, trigger, context, true);

	assert.equal(result.type === "snapshot" ? result.snapshot.origin : undefined, "real-turn");
});

test("resolveRequestSnapshot asks ProbeTrigger once the store is empty and reports a failure", async () => {
	const store = new SnapshotStore();
	let probed = 0;
	const failing = {
		request: async () => {
			probed++;
			return { status: "failed", cause: "virtual-model", reason: "fixture-probe-failure" };
		},
	} as unknown as ProbeTrigger;
	const context = { waitForIdle: async () => undefined } as unknown as ExtensionCommandContext;

	const missing = await resolveRequestSnapshot(store, failing, context, true);
	assert.equal(probed, 1);
	assert.equal(missing.type, "missing");

	const capturing = {
		request: async () => {
			store.publish(requestSnapshot(1, "synthetic-probe"));
			return { status: "captured" };
		},
	} as unknown as ProbeTrigger;
	const probe = await resolveRequestSnapshot(store, capturing, context, true);
	assert.equal(probe.type === "snapshot" ? probe.snapshot.origin : undefined, "synthetic-probe",
		"the probe snapshot is read from the store");
});

test("resolveRequestSnapshot falls back without asking ProbeTrigger when autoProbing is off", async () => {
	const store = new SnapshotStore();
	const trigger = { request: async () => assert.fail("autoProbing is off") } as unknown as ProbeTrigger;
	const context = { waitForIdle: async () => undefined } as unknown as ExtensionCommandContext;

	const unprobed = await resolveRequestSnapshot(store, trigger, context, false);
	assert.equal(unprobed.type, "unprobed");

	store.publish(requestSnapshot(1, "real-turn"));
	const real = await resolveRequestSnapshot(store, trigger, context, false);
	assert.equal(real.type === "snapshot" ? real.snapshot.origin : undefined, "real-turn",
		"a captured request is still shown");
});
