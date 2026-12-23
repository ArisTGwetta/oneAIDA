// oneAIDA — Thin UI-to-Controller Host Bridge (v1)
// Connects any swappable presentation host (canonical startup, mobile drawers, CLI, Live2D)
// to the headless Awake controller, Evidence Drawer recorder, Tool Menu, and Sleep Interface.
// No DOM manipulation here — hosts subscribe via onStateChange(snapshot).

import { createAwakeController, DEFAULT_LEASE_WINDOW_MS } from "./awake-controller-spec.mjs";
import { createEvidenceDrawerRecorder, createTokenLedger } from "./evidence-trace.mjs";
import { createSleepInterface } from "./sleep-interface.mjs";

export function createHostBridge({
  storage,
  crawler,
  model,
  toolMenu,
  emotionAdapter = { render: (cue) => ({ cue, rendered: true }) },
  now = () => Date.now(),
  leaseWindowMs = DEFAULT_LEASE_WINDOW_MS,
  sessionId = `sess_${Date.now()}`,
  onStateChange = () => {},
}) {
  const tokenLedger = createTokenLedger();
  const evidence = createEvidenceDrawerRecorder({ tokenLedger, sessionId });
  const sleepInterface = createSleepInterface({ storage });

  let currentView = {
    status: "locked",
    entityId: null,
    activeRoom: null,
    mode: "permanent",
    emotion: { cue: "neutral" },
    menu: [],
    worktable: null,
    openQuestions: [],
    lastTokens: null,
    staleWarning: null,
    evidenceTurns: [],
    sleepRuns: [],
  };

  function emit(patch = {}) {
    currentView = {
      ...currentView,
      ...patch,
      evidenceTurns: evidence.listTurns(),
      sleepRuns: sleepInterface.listRuns(),
    };
    onStateChange(structuredClone(currentView));
    return structuredClone(currentView);
  }

  const controller = createAwakeController({
    storage,
    crawler,
    model,
    toolMenu,
    now,
    leaseWindowMs,
    traceSink: ({ turnId, scope, stale, payload, response }) => {
      const recorded = evidence.record({
        turnId,
        scope,
        stale,
        payload,
        response,
        beforeRoom: payload?.room,
        afterRoom: payload?.room,
        receipts: [],
      });
      const emotionState = emotionAdapter.render(response?.emotion || "neutral");
      emit({
        emotion: emotionState,
        lastTokens: recorded.tokens,
        staleWarning: stale ? payload?.staleWarning || { detected: true } : null,
      });
    },
  });

  return {
    async wake({ entityId = "aida", roomId = "home", mode = "permanent" } = {}) {
      const loaded = await controller.load({ entityId, roomId, mode });
      const emotionState = emotionAdapter.render("hello");
      return emit({
        status: "awake",
        entityId: loaded.entityId,
        activeRoom: loaded.roomId,
        mode: loaded.mode,
        menu: loaded.menu,
        openQuestions: loaded.state.openQuestions || [],
        emotion: emotionState,
        worktable: null,
        staleWarning: null,
      });
    },

    async enterRoom({ roomId, parentContext = null }) {
      const entered = await controller.enter({ roomId, parentContext });
      const room = await storage.readRoom(currentView.entityId, roomId);
      return emit({
        activeRoom: entered.roomId,
        menu: entered.menu,
        openQuestions: room.openQuestions || [],
        worktable: null,
      });
    },

    async sendMessage(message) {
      const response = await controller.send(message);
      const room = await storage.readRoom(currentView.entityId, currentView.activeRoom);
      emit({
        openQuestions: room.openQuestions || [],
      });
      return response;
    },

    async runTool(toolId, inputs) {
      const result = await controller.invoke(toolId, inputs);
      emit({
        menu: toolMenu.list(currentView.activeRoom),
        worktable: result.ok ? { toolId, result: result.result, receipt: result.receipt } : null,
      });
      return result;
    },

    async returnHome({ approvedReceipt = null } = {}) {
      const left = await controller.leave({ approvedReceipt });
      return emit({
        activeRoom: "home",
        menu: toolMenu.list("home"),
        worktable: null,
        lastReceipt: left.returnedReceipt,
      });
    },

    async stageForSleep() {
      const manifest = await controller.stage();
      return emit({ status: "staged", lastManifest: manifest });
    },

    async runSleepConsumer(params) {
      const run = await sleepInterface.runConsumer(params);
      emit({});
      return run;
    },

    lock() {
      controller.lock();
      return emit({
        status: "locked",
        entityId: null,
        activeRoom: null,
        menu: [],
        worktable: null,
        openQuestions: [],
        staleWarning: null,
      });
    },

    exportSessionLog() {
      return evidence.exportSessionLog();
    },

    getSnapshot() {
      return structuredClone(currentView);
    },
  };
}
