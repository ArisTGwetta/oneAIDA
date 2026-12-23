// oneAIDA — Drive Layout Bootstrap & Logical-to-Drive Asset Translator
import { ensureFolder, findFileByName, readJsonFile, writeJsonFile } from "./drive-adapter.mjs";

export const DEFAULT_OPAQUE_DEV_FOLDER = "hfwuilankjkfnaoihre001nsjklah";

export async function bootstrapWorkspace(accessToken, { devFolderName = DEFAULT_OPAQUE_DEV_FOLDER } = {}) {
  const root = await ensureFolder(accessToken, "oneAIDA");
  const common = await ensureFolder(accessToken, "common", root.id);
  const aida = await ensureFolder(accessToken, "aida", root.id);
  const aidaFaces = await ensureFolder(accessToken, "Faces", aida.id);
  const aidaRooms = await ensureFolder(accessToken, "Rooms", aida.id);
  const aidaLogs = await ensureFolder(accessToken, "Logs", aida.id);

  const devRoot = await ensureFolder(accessToken, "DevTest", root.id);
  const devVault = await ensureFolder(accessToken, devFolderName, devRoot.id);

  let mapFile = await findFileByName(accessToken, "asset-map.json", common.id);
  const initialMap = {
    version: 1,
    entities: {
      aida: { rootId: aida.id, facesFolderId: aidaFaces.id, roomsFolderId: aidaRooms.id, logsFolderId: aidaLogs.id, assets: {} },
      felicity: { rootId: devVault.id, assets: {} },
    },
  };

  if (!mapFile) {
    mapFile = await writeJsonFile(accessToken, {
      name: "asset-map.json",
      parentId: common.id,
      data: initialMap,
    });
  }

  return { root, common, mapFileId: mapFile.id, aidaFacesFolderId: aidaFaces.id, devVaultFolderId: devVault.id };
}

export function createDriveTranslator({ accessToken, mapFileId, commonFolderId }) {
  let cache = null;

  async function load() {
    if (!cache) cache = await readJsonFile(accessToken, mapFileId);
    return cache;
  }

  return {
    async getMap() {
      return load();
    },
    async resolve(entity, logicalKey) {
      const map = await load();
      const entry = map?.entities?.[entity]?.assets?.[logicalKey];
      if (!entry) throw new Error(`Unmapped asset: ${entity}.${logicalKey}`);
      return entry;
    },
    async bind(entity, logicalKey, entry) {
      const map = await load();
      map.entities[entity] ??= { assets: {} };
      map.entities[entity].assets ??= {};
      map.entities[entity].assets[logicalKey] = entry;
      await writeJsonFile(accessToken, {
        name: "asset-map.json",
        parentId: commonFolderId,
        data: map,
        existingFileId: mapFileId,
      });
      return entry;
    },
  };
}
