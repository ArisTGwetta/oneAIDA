// oneAIDA — Black-Box Tool Menu & Catalog Contract (v1)
// Room state stores only permitted tool IDs; actual schemas, availability,
// missing-input discovery, and execution live behind this boundary.

export function createToolMenu(bindings = new Map()) {
  const registry = new Map(bindings);

  function getBinding(toolId, scopeId) {
    const binding = registry.get(toolId);
    if (!binding) return null;
    if (typeof binding.allowed === "function" && binding.allowed(scopeId) !== true) {
      return null;
    }
    return binding;
  }

  return {
    register(toolId, binding) {
      registry.set(toolId, binding);
    },

    unregister(toolId) {
      return registry.delete(toolId);
    },

    list(scopeId) {
      const items = [];
      for (const [toolId, binding] of registry.entries()) {
        if (typeof binding.allowed === "function" && binding.allowed(scopeId) !== true) {
          continue;
        }
        items.push({
          id: toolId,
          title: binding.title || toolId,
          version: binding.version || 1,
          available: binding.available !== false,
          inputSchema: binding.inputSchema || { required: [], optional: [] },
          artifactKind: binding.artifactKind || "none",
        });
      }
      return items;
    },

    inspect(toolId, scopeId, partialInputs = {}) {
      const binding = getBinding(toolId, scopeId);
      if (!binding || binding.available === false) {
        return {
          status: "unavailable",
          toolId,
          scopeId,
          reason: `No active tool '${toolId}' in scope '${scopeId}'.`,
          alternatives: this.list(scopeId).map((t) => t.id),
        };
      }
      const required = binding.inputSchema?.required || [];
      const missingInputs = required.filter(
        (key) => partialInputs[key] === undefined || partialInputs[key] === null || partialInputs[key] === ""
      );
      return {
        status: missingInputs.length === 0 ? "ready" : "needs_inputs",
        toolId,
        scopeId,
        filledInputs: partialInputs,
        missingInputs,
        inputSchema: binding.inputSchema || { required: [], optional: [] },
      };
    },

    async invoke(toolId, inputs = {}, scopeId = "home") {
      const binding = getBinding(toolId, scopeId);
      if (!binding || binding.available === false) {
        return {
          ok: false,
          status: "unavailable",
          toolId,
          scopeId,
          receipt: {
            toolId,
            scopeId,
            outcome: "rejected_unavailable",
            sideEffects: false,
          },
          alternatives: this.list(scopeId).map((t) => t.id),
        };
      }

      const check = this.inspect(toolId, scopeId, inputs);
      if (check.status !== "ready") {
        return {
          ok: false,
          status: "needs_inputs",
          toolId,
          scopeId,
          missingInputs: check.missingInputs,
          receipt: {
            toolId,
            scopeId,
            outcome: "awaiting_inputs",
            sideEffects: false,
          },
        };
      }

      const output = await binding.run(inputs, { scopeId });
      return {
        ok: true,
        status: "executed",
        toolId,
        scopeId,
        output,
        artifact: binding.artifactKind ? { kind: binding.artifactKind, data: output } : null,
        receipt: {
          toolId,
          scopeId,
          outcome: "verified_success",
          sideEffects: binding.sideEffects === true,
        },
      };
    },
  };
}
