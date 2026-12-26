'use strict';

require('dotenv').config();

function tryParsePort(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const n = Number.parseInt(raw.trim(), 10);
  if (Number.isInteger(n) && n >= 1 && n <= 65535) return n;
  return null;
}

function tryParsePositiveInt(raw, fallback) {
  if (raw === undefined || raw === null || raw === '') return fallback;
  const n = Number.parseInt(String(raw).trim(), 10);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

function resolvePort(argv = process.argv) {
  const joined = argv.slice(2).join(' ');
  for (const segment of joined.split(',')) {
    const tokens = segment.trim().split(/\s+/).filter(Boolean);
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      const lower = tok.toLowerCase();
      const eq = lower.indexOf('=');
      if (eq > 0) {
        const key = lower.slice(0, eq);
        if (key === '--port' || key === '-p' || key === 'port') {
          const parsed = tryParsePort(tok.slice(eq + 1));
          if (parsed !== null) return parsed;
        }
      }
      if ((lower === '--port' || lower === '-p' || lower === 'port') && i + 1 < tokens.length) {
        const parsed = tryParsePort(tokens[i + 1]);
        if (parsed !== null) return parsed;
      }
    }
  }
  return tryParsePort(process.env.PORT) ?? tryParsePort(process.env.SERVER_PORT) ?? 8090;
}

function extractDbNameFromUri(uri) {
  try {
    const parsed = new URL(uri);
    const pathname = parsed.pathname.replace(/^\/+/, '').trim();
    if (pathname) return decodeURIComponent(pathname.split('/')[0]);
  } catch {
    // ignore malformed URI; fallback below
  }
  return 'iron_empire';
}

function loadConfig(argv = process.argv) {
  const mongodbUri = (process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/iron_empire').trim();
  const mongodbDb = (process.env.MONGODB_DB || '').trim() || extractDbNameFromUri(mongodbUri);
  const ttlSeconds = tryParsePositiveInt(process.env.SERVER_TTL_SECONDS, 45);

  return {
    serviceName: 'iron-empire-master-server',
    port: resolvePort(argv),
    host: (process.env.HOST || '0.0.0.0').trim(),
    mongodbUri,
    mongodbDb,
    collectionName: 'servers',
    ttlSeconds,
    ttlMs: ttlSeconds * 1000,
    bodyLimit: '1mb',
  };
}

module.exports = {
  loadConfig,
  resolvePort,
  tryParsePort,
  extractDbNameFromUri,
};
