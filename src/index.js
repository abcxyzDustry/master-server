'use strict';

const express = require('express');
const cors = require('cors');

const { loadConfig } = require('./config');
const { connectDb, getServersCollection, pingDb, closeDb } = require('./db');
const { extractServerKey, normalizeServerRecord, toPublicServer, matchesFilters } = require('./serverModel');

const STARTED_AT_MS = Date.now();

function buildActiveQuery(ttlMs) {
  return {
    lastSeen: { $gte: new Date(Date.now() - ttlMs) },
  };
}

function createApp(config) {
  const app = express();

  app.disable('x-powered-by');

  // Full CORS support including Private Network Access for HTTPS web clients talking to LAN servers.
  app.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Allow-Private-Network', 'true');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.use(
    cors({
      origin: '*',
      methods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
    })
  );

  app.use(express.json({ limit: config.bodyLimit }));

  // Health check endpoints (/, /health, /api/health)
  app.get(['/', '/health', '/api/health'], async (_req, res, next) => {
    try {
      const col = getServersCollection();
      const [dbOk, serverCount] = await Promise.all([
        pingDb(),
        col.countDocuments(buildActiveQuery(config.ttlMs)),
      ]);
      res.status(dbOk ? 200 : 503).json({
        ok: dbOk,
        service: config.serviceName,
        database: dbOk ? 'connected' : 'disconnected',
        serverCount,
        pruneTtlSeconds: config.ttlSeconds,
        uptimeSeconds: Math.floor((Date.now() - STARTED_AT_MS) / 1000),
      });
    } catch (err) {
      next(err);
    }
  });

  // List active game servers (filtered by TTL and optional ?mode= / ?mapPreset=)
  app.get('/api/servers', async (req, res, next) => {
    try {
      const col = getServersCollection();
      const modeFilter = String(req.query.mode || '').trim();
      const mapPresetFilter = String(req.query.mapPreset || '').trim();

      const docs = await col
        .find(buildActiveQuery(config.ttlMs))
        .sort({ players: -1, lastHeartbeat: -1 })
        .toArray();

      const servers = docs
        .map(toPublicServer)
        .filter((entry) => matchesFilters(entry, modeFilter, mapPresetFilter));

      res.status(200).json({
        ok: true,
        service: config.serviceName,
        count: servers.length,
        servers,
      });
    } catch (err) {
      next(err);
    }
  });

  // Register or upsert a game server by serverId / id / address
  app.post('/api/servers/register', async (req, res, next) => {
    try {
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const col = getServersCollection();
      const { serverId, address } = extractServerKey(body);

      let existing = null;
      if (serverId) {
        existing = await col.findOne({ serverId });
      }
      if (!existing && address) {
        existing = await col.findOne({ address });
      }

      const record = normalizeServerRecord(body, existing);
      await col.replaceOne({ serverId: record.serverId }, record, { upsert: true });
      const count = await col.countDocuments(buildActiveQuery(config.ttlMs));

      res.status(200).json({
        ok: true,
        server: toPublicServer(record),
        count,
      });
    } catch (err) {
      next(err);
    }
  });

  // Heartbeat: refresh lastSeen / lastHeartbeat, players, rooms, status, etc.
  app.post('/api/servers/heartbeat', async (req, res, next) => {
    try {
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const { serverId, address } = extractServerKey(body);
      if (!serverId && !address) {
        res.status(400).json({ ok: false, error: 'Missing server id or address' });
        return;
      }

      const col = getServersCollection();
      let existing = null;
      if (serverId) {
        existing = await col.findOne({ serverId });
      }
      if (!existing && address) {
        existing = await col.findOne({ address });
      }

      if (!existing && !body.address && !body.publicUrl && !body.name) {
        res.status(404).json({ ok: false, error: 'Server not registered' });
        return;
      }

      const updated = normalizeServerRecord(body, existing);
      await col.replaceOne({ serverId: updated.serverId }, updated, { upsert: true });

      res.status(200).json({
        ok: true,
        server: toPublicServer(updated),
      });
    } catch (err) {
      next(err);
    }
  });

  // Unregister via POST body (used by server-java MasterReporter on shutdown)
  app.post('/api/servers/unregister', async (req, res, next) => {
    try {
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const col = getServersCollection();
      const serverId = String(body.serverId || body.id || '').trim();
      const address = String(body.address || body.publicUrl || '').trim();

      let removed = false;
      if (serverId) {
        const result = await col.deleteOne({ serverId });
        removed = result.deletedCount > 0;
      }
      if (!removed && address) {
        const result = await col.deleteOne({ address });
        removed = result.deletedCount > 0;
      }

      const count = await col.countDocuments(buildActiveQuery(config.ttlMs));
      res.status(200).json({ ok: true, removed, count });
    } catch (err) {
      next(err);
    }
  });

  // Unregister via RESTful DELETE /api/servers/:id
  app.delete('/api/servers/:id', async (req, res, next) => {
    try {
      const id = String(req.params.id || '').trim();
      if (!id) {
        res.status(400).json({ ok: false, error: 'Missing server id' });
        return;
      }

      const col = getServersCollection();
      const result = await col.deleteOne({
        $or: [{ serverId: id }, { id }, { address: id }],
      });

      const count = await col.countDocuments(buildActiveQuery(config.ttlMs));
      res.status(200).json({
        ok: true,
        removed: result.deletedCount > 0,
        count,
      });
    } catch (err) {
      next(err);
    }
  });

  // 404 fallback
  app.use((_req, res) => {
    res.status(404).json({ ok: false, error: 'Unknown endpoint' });
  });

  // Centralized error handler (handles invalid JSON, body-too-large, and DB errors)
  app.use((err, _req, res, _next) => {
    if (err && err.type === 'entity.too.large') {
      res.status(413).json({ ok: false, error: 'Body too large' });
      return;
    }
    if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
      res.status(400).json({ ok: false, error: 'Invalid JSON' });
      return;
    }
    const message = err instanceof Error ? err.message : 'Internal server error';
    console.error('[MasterServer] Error:', message);
    res.status(500).json({ ok: false, error: message });
  });

  return app;
}

async function start() {
  const config = loadConfig(process.argv);

  try {
    await connectDb(config);
  } catch (err) {
    console.error('[MasterServer] Failed to connect to MongoDB:', err instanceof Error ? err.message : err);
    process.exit(1);
  }

  const app = createApp(config);
  const httpServer = app.listen(config.port, config.host, () => {
    console.log('=================================================================');
    console.log(' IRON EMPIRE (ĐẾ CHẾ THIẾT GIÁP) - MASTER SERVER (Node.js + MongoDB)');
    console.log(` Service      : ${config.serviceName}`);
    console.log(` Bound Port   : ${config.host}:${config.port}`);
    console.log(` Database     : ${config.mongodbDb} (collection: ${config.collectionName})`);
    console.log(` Health Check : http://${config.host}:${config.port}/api/health`);
    console.log(` Server List  : http://${config.host}:${config.port}/api/servers`);
    console.log(` Stale TTL    : ${config.ttlSeconds}s (MongoDB TTL index + query filter)`);
    console.log('=================================================================');
  });

  let shuttingDown = false;
  async function shutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[MasterServer] Received ${signal}, shutting down gracefully...`);
    httpServer.close(async () => {
      try {
        await closeDb();
      } catch (err) {
        console.error('[MasterServer] Error closing MongoDB connection:', err);
      }
      process.exit(0);
    });
  }

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

if (require.main === module) {
  start();
}

module.exports = {
  createApp,
  start,
};
