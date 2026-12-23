// oneAIDA — Headless Awake Controller Skeleton (v1)
// No DOM, no credentials, no LLM packaging calls.

export const DEFAULT_LEASE_WINDOW_MS = 5 * 60 * 1000;

export function createAwakeController({
  storage,
  crawler,
  model,
  toolMenu,
  traceSink = () => {},
  now = () => Date.now(),
  leaseWindowMs = DEFAULT_LEASE_WINDOW_MS,
}) {
  let session = null;

  async function ensureFreshRevision(scopeKey) {
    if (!session || session.activeScope !== scopeKey) return false;
    const idleMs = now() - session.lastInteractionAt;
    if (idleMs <= leaseWindowMs) {
      return false; // Fast-path: trust local working state for single user
    }
    const remote = await storage.readHeader(scopeKey);
    if (remote && remote.revision !== session.state.revision) {
      session.conflict = {
        localRevision: session.state.revision,
        remoteRevision: remote.revision,
        detectedAt: new Date(now()).toISOString(),
      };
      return true;
    }
    return false;
  }

  return {
    async load({ entityId, roomId = "home", mode = "permanent" }) {
      const entity = await storage.readEntity(entityId);
      const room = await storage.readRoom(entityId, roomId);
      const menu = toolMenu.list(roomId);
      session = {
        entityId,
        activeScope: roomId,
        mode,
        entity,
        state: structuredClone(room),
        touchedRooms: new Set([roomId]),
        lastInteractionAt: now(),
        conflict: null,
      };
      return { entityId, roomId, mode, menu, state: session.state };
    },

    async enter({ roomId, parentContext = null }) {
      if (!session) throw new Error("Controller not loaded");
      const room = await storage.readRoom(session.entityId, roomId);
      session.activeScope = roomId;
      session.touchedRooms.add(roomId);
      session.state = structuredClone(room);
      session.inheritedContext = parentContext;
      session.lastInteractionAt = now();
      return { roomId, menu: toolMenu.list(roomId), inherited: parentContext };
    },

    async send(message) {
      if (!session) throw new Error("Controller not loaded");
      const stale = await ensureFreshRevision(session.activeScope);
      const availableTools = toolMenu.list(session.activeScope);
      const payload = {
        entity: session.entity,
        inheritedContext: session.inheritedContext || null,
        room: session.state,
        availableTools,
        message,
        staleWarning: stale ? session.conflict : null,
      };

      const response = await model.respond(payload);
      const exchangeId = `ex_${now()}`;

      if (session.mode === "permanent") {
        await crawler.append({
          id: exchangeId,
          entityId: session.entityId,
          roomId: session.activeScope,
          user: message,
          assistant: response.reply,
          timestamp: new Date(now()).toISOString(),
        });
      }

      session.state.recent.push({ id: exchangeId, user: message, assistant: response.reply });
      if (Array.isArray(response.openQuestions) && response.openQuestions.length > 0) {
        session.state.openQuestions = [
          ...(session.state.openQuestions || []),
          ...response.openQuestions.map((q) => ({
            id: `q_${now()}`,
            text: q,
            sourceExchangeId: exchangeId,
            status: "open",
          })),
        ];
      }

      session.lastInteractionAt = now();
      traceSink({ turnId: exchangeId, scope: session.activeScope, stale, payload, response });
      return response;
    },

    async invoke(toolId, inputs) {
      if (!session) throw new Error("Controller not loaded");
      const result = await toolMenu.invoke(toolId, inputs, session.activeScope);
      return result;
    },

    async leave({ approvedReceipt = null } = {}) {
      if (!session) throw new Error("Controller not loaded");
      const exitedRoom = session.activeScope;
      await storage.writeRoom(session.entityId, exitedRoom, session.state);
      session.activeScope = "home";
      session.inheritedContext = null;
      session.lastInteractionAt = now();
      return { exitedRoom, returnedReceipt: approvedReceipt };
    },

    async stage() {
      if (!session) throw new Error("Controller not loaded");
      // Zero LLM calls: deterministic manifest of touched rooms and pinned revisions.
      const manifest = {
        manifestVersion: 1,
        entityId: session.entityId,
        generatedAt: new Date(now()).toISOString(),
        touchedRooms: [...session.touchedRooms],
        syncBookmark: session.state.recent.at(-1)?.id || null,
        continuation: session.state.continuation || null,
        containsTranscript: false,
      };
      await storage.writeManifest(manifest);
      return manifest;
    },

    lock() {
      session = null;
      return { locked: true };
    },
  };
}
