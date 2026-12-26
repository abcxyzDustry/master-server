'use strict';

const { MongoClient } = require('mongodb');

let client = null;
let db = null;
let serversCollection = null;
let connected = false;

async function ensureIndexes(database, collection, ttlSeconds) {
  await collection.createIndex({ serverId: 1 }, { unique: true, name: 'idx_serverId_unique' });
  await collection.createIndex({ address: 1 }, { name: 'idx_address' });

  try {
    await collection.createIndex(
      { lastSeen: 1 },
      { expireAfterSeconds: ttlSeconds, name: 'idx_lastSeen_ttl' }
    );
  } catch (err) {
    // If TTL index already exists with a different expireAfterSeconds value, update it via collMod.
    if (err && (err.code === 85 || err.codeName === 'IndexOptionsConflict')) {
      await database.command({
        collMod: collection.collectionName,
        index: {
          name: 'idx_lastSeen_ttl',
          expireAfterSeconds: ttlSeconds,
        },
      });
    } else {
      throw err;
    }
  }
}

async function connectDb(config) {
  if (connected && serversCollection) {
    return serversCollection;
  }

  client = new MongoClient(config.mongodbUri, {
    maxPoolSize: 20,
    minPoolSize: 1,
    serverSelectionTimeoutMS: 10_000,
    connectTimeoutMS: 10_000,
  });

  await client.connect();
  db = client.db(config.mongodbDb);
  serversCollection = db.collection(config.collectionName);

  await ensureIndexes(db, serversCollection, config.ttlSeconds);
  connected = true;

  return serversCollection;
}

function getServersCollection() {
  if (!serversCollection || !connected) {
    throw new Error('MongoDB is not connected');
  }
  return serversCollection;
}

function isDbConnected() {
  return connected;
}

async function pingDb() {
  if (!db || !connected) return false;
  try {
    await db.command({ ping: 1 });
    return true;
  } catch {
    return false;
  }
}

async function closeDb() {
  connected = false;
  serversCollection = null;
  db = null;
  if (client) {
    const activeClient = client;
    client = null;
    await activeClient.close();
  }
}

module.exports = {
  connectDb,
  getServersCollection,
  isDbConnected,
  pingDb,
  closeDb,
};
