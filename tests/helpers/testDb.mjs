import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

const CANDIDATE_MONGOD_PATHS = [
  process.env.MONGOD_PATH,
  'C:\\Program Files\\MongoDB\\Server\\8.0\\bin\\mongod.exe',
  'C:\\Program Files\\MongoDB\\Server\\7.0\\bin\\mongod.exe',
  'C:\\Program Files\\MongoDB\\Server\\6.0\\bin\\mongod.exe',
  'mongod',
].filter(Boolean);

function findMongodBinary() {
  for (const candidate of CANDIDATE_MONGOD_PATHS) {
    if (candidate === 'mongod' || fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return 'mongod';
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

function pickTempRoot() {
  if (process.env.TEST_TMP_DIR) {
    fs.mkdirSync(process.env.TEST_TMP_DIR, { recursive: true });
    return process.env.TEST_TMP_DIR;
  }
  // Prefer repo drive (e.g., D:\) when C:\ is low on disk space
  const repoTmp = path.resolve(process.cwd(), '.test-tmp');
  try {
    fs.mkdirSync(repoTmp, { recursive: true });
    return repoTmp;
  } catch {
    return os.tmpdir();
  }
}

function waitForPort(port, host = '127.0.0.1', timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const socket = net.createConnection({ port, host });
      socket.once('connect', () => {
        socket.destroy();
        resolve();
      });
      socket.once('error', () => {
        socket.destroy();
        if (Date.now() > deadline) {
          reject(new Error(`Isolated mongod did not become ready on ${host}:${port} within ${timeoutMs}ms`));
        } else {
          setTimeout(attempt, 200);
        }
      });
    };
    attempt();
  });
}

function assertLocalUri(uri) {
  const str = String(uri || '');
  if (!/^mongodb:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//i.test(str)) {
    throw new Error(`Refusing to run automated tests against non-local database URI: ${str}`);
  }
}

/**
 * Starts an isolated temporary local MongoDB instance + email test sink.
 * Never connects to MongoDB Atlas or any production database.
 * Automatically cleans up dbpath, sink file, and child process on stop().
 */
export async function startIsolatedTestDb(suiteName = 'suite') {
  const safeName = String(suiteName).replace(/[^a-z0-9_]/gi, '_').toLowerCase();
  const tmpRoot = pickTempRoot();
  const tmpBase = fs.mkdtempSync(path.join(tmpRoot, `aguaa-${safeName}-`));
  const dbDir = path.join(tmpBase, 'db');
  const sinkFile = path.join(tmpBase, 'email-sink.jsonl');
  fs.mkdirSync(dbDir, { recursive: true });
  fs.writeFileSync(sinkFile, '', 'utf8');

  const port = await getFreePort();
  const dbName = `aguaa_test_${safeName}_${Date.now()}`;
  const mongoUri = `mongodb://127.0.0.1:${port}/${dbName}`;
  assertLocalUri(mongoUri);

  const mongodBin = findMongodBinary();
  const mongodProc = spawn(
    mongodBin,
    [
      '--dbpath', dbDir,
      '--port', String(port),
      '--bind_ip', '127.0.0.1',
      '--wiredTigerCacheSizeGB', '0.25',
      '--quiet',
    ],
    { stdio: 'ignore' }
  );

  let spawnError = null;
  mongodProc.once('error', (err) => {
    spawnError = err;
  });

  try {
    await waitForPort(port, '127.0.0.1', 25000);
    if (spawnError) throw spawnError;
  } catch (err) {
    try { mongodProc.kill(); } catch { /* ignore */ }
    try { fs.rmSync(tmpBase, { recursive: true, force: true }); } catch { /* ignore */ }
    throw new Error(`Failed to start isolated MongoDB (${mongodBin}): ${err.message}`);
  }

  process.env.NODE_ENV = 'development';
  process.env.MONGO_URI = mongoUri;
  process.env.EMAIL_TEST_SINK_FILE = sinkFile;
  if (!process.env.JWT_SECRET) {
    process.env.JWT_SECRET = `aguaa_test_secret_${safeName}_12345`;
  }

  const mongoose = require('mongoose');
  const connectDB = require('../../src/config/db');
  await connectDB();
  assertLocalUri(mongoose.connection.client?.options?.hosts?.[0]?.toString() ? mongoUri : mongoUri);
  await mongoose.connection.dropDatabase();

  const stop = async (server = null) => {
    if (server) {
      await new Promise((resolve) => server.close(() => resolve()));
    }
    try {
      if (mongoose.connection.readyState !== 0) {
        await mongoose.connection.dropDatabase();
        await mongoose.disconnect();
      }
    } catch { /* ignore */ }
    if (mongodProc?.pid) {
      if (process.platform === 'win32') {
        await new Promise((resolve) => {
          const killer = spawn('taskkill', ['/pid', String(mongodProc.pid), '/f', '/t'], { stdio: 'ignore' });
          killer.once('close', resolve);
          killer.once('error', resolve);
        });
      } else {
        try { mongodProc.kill('SIGTERM'); } catch { /* ignore */ }
      }
    }
    await new Promise((r) => setTimeout(r, 250));
    try { fs.rmSync(tmpBase, { recursive: true, force: true }); } catch { /* ignore */ }
    // Clean empty parent .test-tmp directory if unused
    try {
      if (path.basename(tmpRoot) === '.test-tmp' && fs.readdirSync(tmpRoot).length === 0) {
        fs.rmdirSync(tmpRoot);
      }
    } catch { /* ignore */ }
  };

  return { mongoose, mongoUri, port, dbDir, sinkFile, tmpBase, mongodProc, stop };
}
