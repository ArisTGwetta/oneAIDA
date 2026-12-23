// oneAIDA — Minimal Google Drive Adapter (drive.file scope)
const DRIVE_API = "https://www.googleapis.com/drive/v3";
const UPLOAD_API = "https://www.googleapis.com/upload/drive/v3";

function authHeaders(accessToken, extra = {}) {
  return { Authorization: `Bearer ${accessToken}`, ...extra };
}

export async function findFolder(accessToken, name, parentId = "root") {
  const q = [
    "mimeType = 'application/vnd.google-apps.folder'",
    `name = '${name.replace(/'/g, "\\'")}'`,
    `'${parentId}' in parents`,
    "trashed = false",
  ].join(" and ");

  const url = `${DRIVE_API}/files?q=${encodeURIComponent(q)}&fields=files(id,name)`;
  const res = await fetch(url, { headers: authHeaders(accessToken) });
  if (!res.ok) throw new Error(`Drive findFolder failed: ${res.status}`);
  const data = await res.json();
  return data.files?.[0] ?? null;
}

export async function ensureFolder(accessToken, name, parentId = "root") {
  const existing = await findFolder(accessToken, name, parentId);
  if (existing) return existing;

  const res = await fetch(`${DRIVE_API}/files?fields=id,name`, {
    method: "POST",
    headers: authHeaders(accessToken, { "Content-Type": "application/json" }),
    body: JSON.stringify({
      name,
      mimeType: "application/vnd.google-apps.folder",
      parents: [parentId],
    }),
  });
  if (!res.ok) throw new Error(`Drive ensureFolder failed: ${res.status}`);
  return res.json();
}

export async function findFileByName(accessToken, name, parentId) {
  const q = [
    `name = '${name.replace(/'/g, "\\'")}'`,
    `'${parentId}' in parents`,
    "trashed = false",
  ].join(" and ");

  const url = `${DRIVE_API}/files?q=${encodeURIComponent(q)}&fields=files(id,name,mimeType)`;
  const res = await fetch(url, { headers: authHeaders(accessToken) });
  if (!res.ok) throw new Error(`Drive findFileByName failed: ${res.status}`);
  const data = await res.json();
  return data.files?.[0] ?? null;
}

export async function listFiles(accessToken, folderId) {
  const q = `'${folderId}' in parents and trashed = false`;
  const url = `${DRIVE_API}/files?q=${encodeURIComponent(q)}&fields=files(id,name,mimeType)`;
  const res = await fetch(url, { headers: authHeaders(accessToken) });
  if (!res.ok) throw new Error(`Drive listFiles failed: ${res.status}`);
  const data = await res.json();
  return data.files ?? [];
}

export async function readJsonFile(accessToken, fileId) {
  const res = await fetch(`${DRIVE_API}/files/${fileId}?alt=media`, {
    headers: authHeaders(accessToken),
  });
  if (!res.ok) throw new Error(`Drive readJsonFile failed: ${res.status}`);
  return res.json();
}

export async function writeJsonFile(accessToken, { name, parentId, data, existingFileId = null }) {
  const metadata = existingFileId
    ? { name }
    : { name, parents: [parentId], mimeType: "application/json" };

  const form = new FormData();
  form.append("metadata", new Blob([JSON.stringify(metadata)], { type: "application/json" }));
  form.append("file", new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));

  const method = existingFileId ? "PATCH" : "POST";
  const url = existingFileId
    ? `${UPLOAD_API}/files/${existingFileId}?uploadType=multipart&fields=id,name`
    : `${UPLOAD_API}/files?uploadType=multipart&fields=id,name`;

  const res = await fetch(url, {
    method,
    headers: authHeaders(accessToken),
    body: form,
  });
  if (!res.ok) throw new Error(`Drive writeJsonFile failed: ${res.status}`);
  return res.json();
}

export async function uploadBinaryFile(accessToken, { name, parentId, file, mimeType }) {
  const metadata = { name, parents: [parentId], mimeType: mimeType || file.type || "application/octet-stream" };
  const form = new FormData();
  form.append("metadata", new Blob([JSON.stringify(metadata)], { type: "application/json" }));
  form.append("file", file);

  const res = await fetch(`${UPLOAD_API}/files?uploadType=multipart&fields=id,name,mimeType`, {
    method: "POST",
    headers: authHeaders(accessToken),
    body: form,
  });
  if (!res.ok) throw new Error(`Drive uploadBinaryFile failed: ${res.status}`);
  return res.json();
}

export async function fetchBlobObjectUrl(accessToken, fileId, mimeType = "image/png") {
  const res = await fetch(`${DRIVE_API}/files/${fileId}?alt=media`, {
    headers: authHeaders(accessToken),
  });
  if (!res.ok) throw new Error(`Drive fetchBlobObjectUrl failed: ${res.status}`);
  const bytes = await res.arrayBuffer();
  return URL.createObjectURL(new Blob([bytes], { type: mimeType }));
}
