// oneAIDA — Entity Theme & Route Manifest (plug-and-play UI config)
export const ENTITY_THEMES = {
  aida: {
    id: "aida",
    label: "AIDA",
    accent: "#5ba4ff",
    accentSoft: "rgba(91, 164, 255, 0.18)",
    bgGlow: "radial-gradient(circle at 50% 25%, rgba(59, 130, 246, 0.22), #0b0f17 65%)",
    ring: "#3b82f6",
    sleepingText: "AIDA is dreaming while assembling...",
    awakeText: "AIDA is awake.",
  },
  felicity: {
    id: "felicity",
    label: "Felicity (DevTest)",
    accent: "#f87171",
    accentSoft: "rgba(248, 113, 113, 0.18)",
    bgGlow: "radial-gradient(circle at 50% 25%, rgba(220, 38, 38, 0.22), #120b0d 65%)",
    ring: "#ef4444",
    sleepingText: "Felicity is assembling in DevTest vault...",
    awakeText: "Felicity is awake.",
  },
};

export function applyEntityTheme(entityId = "aida") {
  const theme = ENTITY_THEMES[entityId] || ENTITY_THEMES.aida;
  const root = document.documentElement;
  root.style.setProperty("--accent", theme.accent);
  root.style.setProperty("--accent-soft", theme.accentSoft);
  root.style.setProperty("--bg-glow", theme.bgGlow);
  root.style.setProperty("--ring", theme.ring);
  return theme;
}
