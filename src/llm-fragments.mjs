// src/llm-fragments.mjs
const PROVIDER_FILES = {
  openai: "llm-fragments.json",
};

export function normalizeOrder(raw) {
  return String(raw || "").replace(/0/g, "").trim();
}

export async function fetchFragmentsJson({ token, provider = "openai" }) {
  const filename = PROVIDER_FILES[provider];
  if (!filename) throw new Error(`Unknown provider: ${provider}`);

  const q = encodeURIComponent(`name = '${filename}' and trashed = false`);
  const listRes = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)&pageSize=5`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  if (!listRes.ok) throw new Error(`Drive search failed (${listRes.status})`);
  const { files = [] } = await listRes.json();
  if (!files.length) throw new Error(`Missing ${filename} in Drive`);

  const fileRes = await fetch(
    `https://www.googleapis.com/drive/v3/files/${files[0].id}?alt=media`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  if (!fileRes.ok) throw new Error(`Drive read failed (${fileRes.status})`);
  return fileRes.json();
}

export function assembleKeyFromFragments(fragmentsData, rawOrder) {
  const order = normalizeOrder(rawOrder);
  if (!order) throw new Error("Order PIN is empty after stripping zeroes.");

  // Pull the base container (routes["123"] or first available route)
  const route = fragmentsData?.routes?.["123"] || Object.values(fragmentsData?.routes || {})[0];
  if (!route?.segments) throw new Error("No segments found in fragments file.");

  const parts = order.split("").map((d) => {
    const seg = route.segments[d];
    if (!seg) throw new Error(`Missing segment "${d}"`);
    return seg;
  });

  return {
    provider: route.provider || "openai",
    order,
    apiKey: `${route.prefix || ""}${parts.join("")}`,
  };
}

export async function pingOpenAI(apiKey) {
  const res = await fetch("https://api.openai.com/v1/models", {
    headers: { Authorization: `Bearer ${apiKey}` },
  });
  if (!res.ok) throw new Error(`OpenAI handshake failed (${res.status})`);
  return true;
}