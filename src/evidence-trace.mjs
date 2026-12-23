// oneAIDA — Evidence Trace & Local Token Estimator (v1)
// Zero extra model calls. Tracks per-turn Awake diffs and 4-horizon token estimates:
//   1. currentMessage
//   2. currentSession
//   3. currentProjectThisMonth
//   4. currentProjectLifetime

export function estimateTokensLocal(value) {
  const text = typeof value === "string" ? value : JSON.stringify(value ?? "");
  if (!text) return 0;
  // Heuristic estimate (~4 chars/token) explicitly labeled as local estimate.
  return Math.ceil(text.length / 4);
}

export function createTokenLedger({ monthKey = "2026-12", seedUsage = {} } = {}) {
  const usage = {
    monthKey,
    sessionTokens: 0,
    byRoomMonth: structuredClone(seedUsage.byRoomMonth || {}),
    byRoomLifetime: structuredClone(seedUsage.byRoomLifetime || {}),
  };

  function recordTurn({ roomId, payload, response }) {
    const inputEst = estimateTokensLocal(payload);
    const outputEst = estimateTokensLocal(response);
    const currentMessageEst = inputEst + outputEst;

    usage.sessionTokens += currentMessageEst;

    const roomMonthKey = `${roomId}:${usage.monthKey}`;
    usage.byRoomMonth[roomMonthKey] = (usage.byRoomMonth[roomMonthKey] || 0) + currentMessageEst;
    usage.byRoomLifetime[roomId] = (usage.byRoomLifetime[roomId] || 0) + currentMessageEst;

    return {
      basis: "local_estimate_no_model_call",
      currentMessage: currentMessageEst,
      currentSession: usage.sessionTokens,
      currentProjectThisMonth: usage.byRoomMonth[roomMonthKey],
      currentProjectLifetime: usage.byRoomLifetime[roomId],
    };
  }

  return { recordTurn, snapshot: () => structuredClone(usage) };
}

export function redactPayload(payload) {
  const clone = structuredClone(payload ?? {});
  if (clone.credentials) clone.credentials = "[REDACTED]";
  if (clone.authToken) clone.authToken = "[REDACTED]";
  return clone;
}

export function createEvidenceDrawerRecorder({ tokenLedger, sessionId = "sess_local" } = {}) {
  const turns = [];
  const ledger = tokenLedger || createTokenLedger();

  return {
    sessionId,
    record({ turnId, scope, stale, payload, response, beforeRoom, afterRoom, retiredExchanges = [], receipts = [] }) {
      const tokens = ledger.recordTurn({ roomId: scope, payload, response });
      const entry = {
        turnId,
        sessionId,
        scope,
        stale,
        tokens,
        whatAidaReceived: {
          entity: payload?.entity?.displayName ?? null,
          inheritedContext: payload?.inheritedContext ?? null,
          roomRevision: payload?.room?.revision ?? null,
          availableTools: payload?.availableTools ?? [],
          message: payload?.message ?? "",
        },
        whatChanged: {
          originalResponse: response?.reply ?? "",
          emotion: response?.emotion ?? null,
          memoryBeforeAfter: {
            beforeShort: beforeRoom?.short ?? null,
            afterShort: afterRoom?.short ?? null,
            beforeLong: beforeRoom?.long ?? null,
            afterLong: afterRoom?.long ?? null,
          },
          retiredExchanges,
          openQuestionsAdded: response?.openQuestions ?? [],
          receipts,
        },
        redactedRequestJson: redactPayload(payload),
      };
      turns.push(entry);
      return entry;
    },
    listTurns() {
      return structuredClone(turns);
    },
    exportSessionLog() {
      return {
        exportedAt: new Date().toISOString(),
        sessionId,
        tokenSnapshot: ledger.snapshot(),
        turns: structuredClone(turns),
      };
    },
  };
}
