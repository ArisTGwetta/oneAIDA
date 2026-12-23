// oneAIDA — Step 4 LLM Handshake (swappable transport check, zero stored secrets)
export async function runLlmHandshake({ entity, token, gateState, endpoint = "", model = "" } = {}) {
  if (!token) {
    return { ok: false, mode: "missing-token", detail: "no Drive token" };
  }
  if (entity === "felicity" && !gateState?.llmAssembled) {
    return { ok: false, mode: "locked", detail: "3-PIN sequence incomplete" };
  }

  // Optional live ping if a loopback/proxy endpoint is configured; otherwise report assembled-ready.
  if (endpoint) {
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ entity, model, probe: true }),
      });
      if (!res.ok) {
        return { ok: false, mode: "http-error", detail: `HTTP ${res.status}` };
      }
      return { ok: true, mode: "live", detail: model || "connected" };
    } catch (err) {
      return { ok: false, mode: "unreachable", detail: err.message || "probe failed" };
    }
  }

  return {
    ok: true,
    mode: "staged",
    detail: entity === "felicity" ? "assembled (awaiting bridge)" : "ready",
  };
}
