// oneAIDA — Sleep Interface & Consumer Drift Tracker (v1)
// Tracks how Sleep black-boxes (Steward, Council, Socrates, Librarian, Diary, Journal)
// consume Awake manifests/references and evolve room records across sessions.

export const SLEEP_CONSUMERS = [
  "crawler",
  "steward",
  "librarian",
  "socrates",
  "council",
  "diary",
  "journal",
];

export function createSleepInterface({ storage, sessionLogs = [] } = {}) {
  const runs = [];
  const savedSessionLogs = [...sessionLogs];

  return {
    recordSessionLog(sessionLog) {
      savedSessionLogs.push(structuredClone(sessionLog));
      return { totalSavedLogs: savedSessionLogs.length };
    },

    async runConsumer({ consumer, manifest, roomId, priorRoom, nextRoom, inspectedOriginalIds = [], notes = "", deviationFlag = null }) {
      if (!SLEEP_CONSUMERS.includes(consumer)) {
        throw new Error(`Unknown sleep consumer: ${consumer}`);
      }

      const runRecord = {
        runId: `sleep_${Date.now()}_${consumer}`,
        timestamp: new Date().toISOString(),
        consumer,
        manifestVersion: manifest?.manifestVersion ?? 1,
        syncBookmark: manifest?.syncBookmark ?? null,
        roomId,
        usedSummaryOnly: inspectedOriginalIds.length === 0,
        inspectedOriginalIds,
        before: {
          revision: priorRoom?.revision ?? null,
          short: priorRoom?.short ?? null,
          long: priorRoom?.long ?? null,
          openQuestionsCount: priorRoom?.openQuestions?.length ?? 0,
        },
        after: {
          revision: nextRoom?.revision ?? null,
          short: nextRoom?.short ?? null,
          long: nextRoom?.long ?? null,
          openQuestionsCount: nextRoom?.openQuestions?.length ?? 0,
        },
        notes,
        deviationFlag,
      };

      runs.push(runRecord);
      if (storage?.writeSleepRun) {
        await storage.writeSleepRun(runRecord);
      }
      return runRecord;
    },

    listRuns(roomId = null) {
      const filtered = roomId ? runs.filter((r) => r.roomId === roomId) : runs;
      return structuredClone(filtered);
    },

    compareSessions(baselineSessionId, candidateSessionId) {
      const base = savedSessionLogs.find((s) => s.sessionId === baselineSessionId);
      const cand = savedSessionLogs.find((s) => s.sessionId === candidateSessionId);
      if (!base || !cand) {
        return { ok: false, reason: "missing_session_log", baselineSessionId, candidateSessionId };
      }
      return {
        ok: true,
        baselineTurnCount: base.turns.length,
        candidateTurnCount: cand.turns.length,
        baselineSessionTokens: base.tokenSnapshot?.sessionTokens ?? 0,
        candidateSessionTokens: cand.tokenSnapshot?.sessionTokens ?? 0,
        tokenDelta: (cand.tokenSnapshot?.sessionTokens ?? 0) - (base.tokenSnapshot?.sessionTokens ?? 0),
      };
    },
  };
}
