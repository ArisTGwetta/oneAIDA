// oneAIDA â€” Scripted 9-Stage Awake Transplant Test Harness
// Run with Node 18+: node run-awake-tests.mjs
// Zero paid API calls, zero DOM, deterministic clock & in-memory blackboard.

import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { createAwakeController, DEFAULT_LEASE_WINDOW_MS } from "./awake-controller-spec.mjs";

const FIXTURE_PATH = path.resolve("../fixtures/fixture-prior-night.json");

function createMemoryBlackboard(fixture) {
  const entities = structuredClone(fixture.entities);
  const crawlerLog = [];
  const manifests = [];

  return {
    crawlerLog,
    manifests,
    storage: {
      async readEntity(entityId) {
        const entity = entities[entityId];
        if (!entity) throw new Error(`Missing entity: ${entityId}`);
        return {
          id: entity.id,
          displayName: entity.displayName,
          epistemic: structuredClone(entity.epistemic),
        };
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
    },
    crawler: {
      async append(entry) {
        crawlerLog.push(structuredClone(entry));
        return entry;
      },
    },
    bumpRemoteRevision(entityId, roomId) {
      entities[entityId].rooms[roomId].revision += 1;
    },
    peekRoom(entityId, roomId) {
      return structuredClone(entities[entityId].rooms[roomId]);
    },
  };
}

function createToolMenu() {
  const registry = new Map();

  return {
    register(tool) {
      registry.set(tool.id, tool);
    },
    unregister(toolId) {
      registry.delete(toolId);
    },
    list(scope) {
      return [...registry.values()]
        .filter((t) => !t.scopes || t.scopes.includes(scope))
        .map(({ id, title, description }) => ({ id, title, description }));
    },
    async invoke(toolId, inputs, scope) {
      const tool = registry.get(toolId);
      if (!tool || (tool.scopes && !tool.scopes.includes(scope))) {
        return { ok: false, reason: "tool_unavailable", toolId };
      }
      const result = await tool.run(inputs);
      return { ok: true, toolId, receipt: { toolId, scope, outcome: "completed" }, result };
    },
  };
}

async function run() {
  const raw = await fs.readFile(FIXTURE_PATH, "utf8");
  const fixture = JSON.parse(raw);

  let fakeNow = Date.parse("2026-12-23T14:00:00.000Z");
  const traces = [];
  const board = createMemoryBlackboard(fixture);
  const toolMenu = createToolMenu();

  // Stage 0: Register calculator
  toolMenu.register({
    id: "calculator",
    title: "Calculator",
    description: "Evaluate simple addition",
    scopes: ["home", "moon-garden"],
    async run({ a, b }) {
      return { value: a + b };
    },
  });

  const model = {
    async respond(payload) {
      const msg = payload.message.toLowerCase();
      if (msg.includes("coffee")) {
        return {
          reply: "I checked my tool menu and I don't have a coffee-making tool. Want me to look for an alternative?",
          emotion: "curious",
        };
      }
      if (msg.includes("glass bell")) {
        return {
          reply: "Notedâ€”I'm logging a question so we can clarify whether you're buying it or still considering it.",
          emotion: "calm",
          openQuestions: ["Are you buying the glass bell dome now, or just thinking about it?"],
        };
      }
      return {
        reply: `Ack in ${payload.room.roomId}: ${payload.message}`,
        emotion: "neutral",
      };
    },
  };

  const controller = createAwakeController({
    storage: board.storage,
    crawler: board.crawler,
    model,
    toolMenu,
    traceSink: (t) => traces.push(t),
    now: () => fakeNow,
    leaseWindowMs: DEFAULT_LEASE_WINDOW_MS,
  });

  // 1. Wake
  const wake = await controller.load({ entityId: "aida", roomId: "home", mode: "permanent" });
  assert.equal(wake.entityId, "aida");
  assert.equal(wake.roomId, "home");

  // 2. Home & missing-tool check ("bring me coffee")
  const coffeeReply = await controller.send("Please bring me coffee.");
  assert.match(coffeeReply.reply, /tool menu/i);

  // 3. Enter Moon Garden with permitted Home parent context (Matryoshka down)
  const entered = await controller.enter({
    roomId: "moon-garden",
    parentContext: { from: "home", note: "Affordable gifts for lovers and dreamers." },
  });
  assert.equal(entered.roomId, "moon-garden");
  assert.equal(entered.inherited.from, "home");

  // 4. Converse + Open Questions capture
  fakeNow += 60 * 1000; // within 5-min lease window (fast-path)
  await controller.send("Thinking about a glass bell dome for the greenhouse.");
  assert.equal(traces.at(-1).stale, false);

  // 5. Call tool (Plug-and-Play: calculator + dynamic register/remove)
  const calc = await controller.invoke("calculator", { a: 37, b: 5 });
  assert.equal(calc.ok, true);
  assert.equal(calc.result.value, 42);

  toolMenu.register({
    id: "artifact-gen",
    title: "Artifact Generator",
    description: "Fixture-only artifact tool",
    scopes: ["moon-garden"],
    async run({ label }) {
      return { artifact: `fixture:${label}` };
    },
  });
  assert.ok(toolMenu.list("moon-garden").some((t) => t.id === "artifact-gen"));
  toolMenu.unregister("artifact-gen");
  assert.ok(!toolMenu.list("moon-garden").some((t) => t.id === "artifact-gen"));

  // 6. Idle-lease conflict detection (beyond 5-min window)
  fakeNow += DEFAULT_LEASE_WINDOW_MS + 1000;
  board.bumpRemoteRevision("aida", "moon-garden");
  await controller.send("Checking back in after a break.");
  assert.equal(traces.at(-1).stale, true);

  // 7. Return Home (Matryoshka up: only approved receipt returns)
  const left = await controller.leave({ approvedReceipt: { room: "moon-garden", progressed: true } });
  assert.equal(left.exitedRoom, "moon-garden");
  assert.equal(left.returnedReceipt.progressed, true);

  // 8. Stage (zero LLM packaging calls, no transcript copied)
  const manifest = await controller.stage();
  assert.equal(manifest.containsTranscript, false);
  assert.ok(manifest.touchedRooms.includes("home"));
  assert.ok(manifest.touchedRooms.includes("moon-garden"));

  // 9. Lock & verify permanent crawler archive retained raw exchanges
  assert.equal(controller.lock().locked, true);
  assert.ok(board.crawlerLog.length >= 3);
  const mgState = board.peekRoom("aida", "moon-garden");
  assert.ok(mgState.openQuestions.some((q) => q.text.includes("glass bell dome")));

  console.log("PASS: 9-stage Awake transplant test harness completed.");
  console.log(`- Crawler archive entries: ${board.crawlerLog.length}`);
  console.log(`- Stage manifests written: ${board.manifests.length} (containsTranscript=false)`);
  console.log(`- Moon Garden openQuestions: ${mgState.openQuestions.length}`);
  console.log(`- Redacted turn traces captured: ${traces.length}`);
}

run().catch((err) => {
  console.error("FAIL:", err);
  process.exit(1);
});
