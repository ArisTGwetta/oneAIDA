// oneAIDA — Sequential PIN Route Gate (Web Crypto SHA-256, zero plain-text keys)
export async function sha256Hex(input) {
  const bytes = new TextEncoder().encode(String(input ?? ""));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function createRouteGate(hashConfig = {}) {
  // Expected shape stored in Drive (NOT in public repo):
  // {
  //   aida: { step1Hash: "<sha256>" },
  //   felicity: { step1Hash: "<sha256>", step2Hash: "<sha256>", step3Hash: "<sha256>" }
  // }
  let state = { unlockedEntity: null, step: 0, llmAssembled: false };

  return {
    getState() {
      return { ...state };
    },
    reset() {
      state = { unlockedEntity: null, step: 0, llmAssembled: false };
      return this.getState();
    },
    async verifyAida(pin) {
      const expected = hashConfig?.aida?.step1Hash;
      if (!expected) throw new Error("Missing aida.step1Hash in Drive route config.");
      const actual = await sha256Hex(pin);
      if (actual !== expected) return { ok: false, reason: "Invalid PIN" };
      state = { unlockedEntity: "aida", step: 1, llmAssembled: false };
      return { ok: true, state: this.getState() };
    },
    async verifyFelicityStep(pin) {
      const f = hashConfig?.felicity;
      if (!f?.step1Hash || !f?.step2Hash || !f?.step3Hash) {
        throw new Error("Missing felicity step hashes (step1Hash..step3Hash) in Drive route config.");
      }
      const nextStep = state.unlockedEntity === "felicity" ? state.step + 1 : 1;
      const expected = f[`step${nextStep}Hash`];
      const actual = await sha256Hex(pin);
      if (actual !== expected) {
        this.reset();
        return { ok: false, reason: `Invalid PIN at step ${nextStep}; sequence reset.` };
      }
      state = {
        unlockedEntity: nextStep === 3 ? "felicity" : "felicity",
        step: nextStep,
        llmAssembled: nextStep === 3,
      };
      return { ok: true, completed: nextStep === 3, state: this.getState() };
    },
  };
}
