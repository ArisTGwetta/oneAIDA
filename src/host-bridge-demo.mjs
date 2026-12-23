// oneAIDA â€” Host Bridge End-to-End Smoke Test & Presenter Subscriber Demo
// Run from Visual Studio / PowerShell: node .\host-bridge-demo.mjs
// Zero paid API calls, zero DOM.

import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { createHostBridge } from "./host-bridge.mjs";
import { DEFAULT_LEASE_WINDOW_MS } from "./awake-controller-spec.mjs";

const FIXTURE_PATH = path.resolve("../fixtures/fixture-prior-night.json");

function createMemoryStorage(fixture) {
  const entities = structuredClone(fixture.entities);
  const crawlerLog = [];
  const manifests = [];
  const sleepRuns = [];

  return {
    crawlerLog,
    manifests,
    sleepRuns,
    storage: {
      async readEntity(entityId) {
        const entity = entities[entityId];
        if (!entity) throw new Error(`Missing entity: ${entityId}`);
        const { privateRoles, ...publicEntity } = entity;
        return structuredClone(publicEntity);
      },
      async readRoom(entityId, roomId) {
        const room = entities[entityId]?.rooms?.[roomId];
        if (!room) throw new Error(`Missing room: ${entityId}/${roomId}`);
        return structuredClone(room);
      },
      async readHeader(roomId) {
        const room = entities.aida?.rooms?.[roomId];
        return room ? { roomId, revision: room.revision } : null;
      },
      async writeRoom(entityId, roomId, nextState) {
        const current = entities[entityId]?.rooms?.[roomId];
        if (!current) throw new Error(`Missing room: ${entityId}/${roomId}`);
        entities[entityId].rooms[roomId] = {
          ...structuredClone(nextState),
          revision: current.revision + 1,
        };
        return entities[entityId].rooms[roomId];
      },
      async writeManifest(manifest) {
        manifests.push(structuredClone(manifest));
        return manifest;
      },
      async writeSleepRun(runRecord) {
        sleepRuns.push(structuredClone(runRecord));
        return runRecord;
      },
    },
    crawler: {
      async append(entry) {
        crawlerLog.push(structuredClone(entry));
        return entry;
      },
    },
  };
}

async function run() {
  const raw = await fs.readFile(FIXTURE_PATH, "utf8");
  const fixture = JSON.parse(raw);
  const board = createMemoryStorage(fixture);

  let fakeNow = Date.parse("2026-12-23T14:45:00.000Z");
  const snapshots = [];

  const toolMenu = {
    list() {
      return [{ id: "calculator", title: "Calculator", description: "Simple addition" }];
    },
    async invoke(toolId, inputs, scope) {
      if (toolId === "calculator") {
        return {
          ok: true,
          toolId,
          scope,
          receipt: { toolId, scope, outcome: "completed" },
          result: { value: (inputs?.a ?? 0) + (inputs?.b ?? 0) },
        };
      }
      return { ok: false, reason: "tool_unavailable", toolId };
    },
  };

  const model = {
    async respond(payload) {
      const msg = String(payload.message || "").toLowerCase();
      if (msg.includes("coffee")) {
        return {
          reply: "I checked my tool menu and don't have a coffee makerâ€”want me to note an alternative?",
          emotion: "curious",
        };
      }
      if (msg.includes("glass bell")) {
        return {
          reply: "Logging an open question on whether you're buying the glass bell dome now or considering it.",
          emotion: "calm",
          openQuestions: ["Are you buying the glass bell dome now, or just thinking about it?"],
        };
      }
      return { reply: `Ack: ${payload.message}`, emotion: "happy" };
    },
  };

  const bridge = createHostBridge({
    storage: board.storage,
    crawler: board.crawler,
    model,
    toolMenu,
    emotionAdapter: {
      render(cue) {
        return { cue, assetHint: `faces/${cue}.png`, rendered: true };
      },
    },
    now: () => fakeNow,
    leaseWindowMs: DEFAULT_LEASE_WINDOW_MS,
    sessionId: "sess_vs_demo_01",
    onStateChange(snap) {
      snapshots.push({
        status: snap.status,
        activeRoom: snap.activeRoom,
        emotion: snap.emotion?.cue,
        turns: snap.evidenceTurns?.length ?? 0,
      });
    },
  });

  await bridge.wake({ entityId: "aida", roomId: "home", mode: "permanent" });
  await bridge.sendMessage("Can you bring me coffee?");

  await bridge.enterRoom({
    roomId: "moon-garden",
    parentContext: { from: "home", note: "Affordable gifts for lovers and dreamers." },
  });

  fakeNow += 30_000;
  await bridge.sendMessage("Maybe buying a glass bell dome for the greenhouse.");

  const calc = await bridge.runTool("calculator", { a: 37, b: 5 });
  assert.equal(calc.ok, true);
  assert.equal(calc.result.value, 42);

  await bridge.returnHome({ approvedReceipt: { room: "moon-garden", progressed: true } });
  const view = await bridge.stageForSleep();
  const manifest = view.lastManifest;
  assert.equal(manifest.containsTranscript, false);
  
  await bridge.runSleepConsumer({
    consumer: "steward",
    manifest,
    roomId: "moon-garden",
    priorRoom: { revision: 1, short: "Prior short", long: "Prior long", openQuestions: [] },
    nextRoom: {
      revision: 2,
      short: "Glass bell dome raised; intent pending clarification.",
      long: "Prior long",
      openQuestions: [{ id: "q_1" }],
    },
    inspectedOriginalIds: ["ex_demo_1"],
    notes: "Smoke check via host-bridge",
  });

  const exported = bridge.exportSessionLog();
  const snap = bridge.getSnapshot();
  const locked = bridge.lock();

  assert.equal(locked.status, "locked");
  assert.equal(exported.turns.length, 2);
  assert.equal(board.sleepRuns.length, 1);

  const lastTokens = exported.turns.at(-1).tokens;
  console.log("PASS: host-bridge end-to-end smoke test completed.");
  console.log("- State snapshots emitted:", snapshots.length);
  console.log("- Evidence turns captured:", exported.turns.length);
  console.log("- Last turn 4-horizon tokens:", lastTokens);
  console.log("- Sleep consumer runs recorded:", board.sleepRuns.length);
  console.log("- Final snapshot before lock:", {
    status: snap.status,
    activeRoom: snap.activeRoom,
    emotion: snap.emotion?.cue,
  });
}

run().catch((err) => {
  console.error("FAIL:", err);
  process.exit(1);
});
