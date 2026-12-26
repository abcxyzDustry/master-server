'use strict';

function extractServerKey(body = {}) {
  const serverId = String(body.serverId || body.id || '').trim();
  const address = String(body.address || body.publicUrl || '').trim();
  return {
    serverId: serverId || address,
    address,
  };
}

function normalizeServerRecord(body = {}, existing = null, nowMs = Date.now()) {
  const address = String(body.address || body.publicUrl || existing?.address || '').trim();
  const serverId = String(
    body.serverId || body.id || existing?.serverId || existing?.id || address || `srv-${nowMs.toString(36)}`
  ).trim();
  const matchMode = String(body.matchMode || existing?.matchMode || '2v2').trim();
  const mode = String(body.mode || existing?.mode || (matchMode === 'survival' ? 'survival' : 'pvp')).trim();
  const teamSize = Math.max(1, Math.min(5, Number(body.teamSize ?? existing?.teamSize ?? 2) || 2));
  const maxPlayers = Math.max(2, Math.min(64, Number(body.maxPlayers ?? existing?.maxPlayers ?? 4) || 4));
  const players = Math.max(0, Math.min(maxPlayers, Number(body.players ?? existing?.players ?? 0) || 0));
  const mapPreset = String(body.mapPreset || existing?.mapPreset || 'random').trim();
  const mapName = String(body.mapName || existing?.mapName || 'Bản đồ ngẫu nhiên').trim();
  const wsPort = Number(body.wsPort ?? existing?.wsPort ?? 0) || undefined;
  const rooms = body.rooms !== undefined ? body.rooms : existing?.rooms;
  const lastSeenDate = new Date(nowMs);

  const record = {
    serverId,
    id: serverId,
    address,
    name: String(body.name || existing?.name || 'Máy Chủ Đế Chế Thiết Giáp').trim(),
    host: String(body.host || existing?.host || 'Dedicated Server').trim(),
    mode,
    matchMode,
    teamSize,
    mapPreset,
    mapName,
    mapSeed: Number(body.mapSeed ?? existing?.mapSeed ?? 0) || 0,
    players,
    maxPlayers,
    playerNames: Array.isArray(body.playerNames)
      ? body.playerNames.map(String)
      : (Array.isArray(existing?.playerNames) ? existing.playerNames : []),
    status: String(body.status || existing?.status || (players >= maxPlayers ? 'Đầy' : 'Đang mở')).trim(),
    phase: String(body.phase || existing?.phase || 'waiting').trim(),
    weatherEnabled:
      body.weatherEnabled !== undefined ? Boolean(body.weatherEnabled) : (existing?.weatherEnabled ?? true),
    allowAdminCommands:
      body.allowAdminCommands !== undefined ? Boolean(body.allowAdminCommands) : (existing?.allowAdminCommands ?? false),
    gameVersion: String(body.gameVersion || existing?.gameVersion || 'v57').trim(),
    isDefault: Boolean(body.isDefault ?? existing?.isDefault ?? false),
    createdAt: Number(existing?.createdAt || nowMs),
    lastHeartbeat: nowMs,
    lastSeen: lastSeenDate,
  };

  if (wsPort) {
    record.wsPort = wsPort;
  }
  if (rooms !== undefined) {
    record.rooms = rooms;
  }

  return record;
}

function toPublicServer(doc) {
  if (!doc) return null;
  const { _id, ...rest } = doc;
  return {
    ...rest,
    id: rest.id || rest.serverId,
    serverId: rest.serverId || rest.id,
    lastSeen: rest.lastSeen instanceof Date ? rest.lastSeen.toISOString() : rest.lastSeen,
  };
}

function matchesFilters(entry, modeFilter, mapPresetFilter) {
  if (modeFilter) {
    const f = modeFilter.toLowerCase();
    if (
      String(entry.matchMode || '').toLowerCase() !== f &&
      String(entry.mode || '').toLowerCase() !== f
    ) {
      return false;
    }
  }
  if (mapPresetFilter) {
    if (String(entry.mapPreset || '').toLowerCase() !== mapPresetFilter.toLowerCase()) {
      return false;
    }
  }
  return true;
}

module.exports = {
  extractServerKey,
  normalizeServerRecord,
  toPublicServer,
  matchesFilters,
};
