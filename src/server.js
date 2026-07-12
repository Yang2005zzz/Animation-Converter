'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const childProcess = require('child_process');
const {
  resolvePath,
  readJsonFile,
  writeJsonFile,
  getModelGroups,
  getAnimationMap,
  listAnimations,
  collectSourceBones,
  buildMapping,
  convertSelected,
  applyConvertedAnimations,
  createBackup,
  defaultPaths,
  summarizeAnimation,
} = require('./converter-core');

const HOST = process.env.HOST || '127.0.0.1';
const START_PORT = Number(process.env.PORT || 3000);
const PUBLIC_DIR = path.join(__dirname, 'public');

function sendJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(payload),
  });
  res.end(payload);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      if (!text) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(text));
      } catch (error) {
        reject(new Error(`请求 JSON 解析失败: ${error.message}`));
      }
    });
    req.on('error', reject);
  });
}

function readModelAndSource(body) {
  const modelPath = resolvePath(body.modelPath);
  const animationPath = resolvePath(body.animationPath);
  if (!modelPath || !fs.existsSync(modelPath)) throw new Error(`模型文件不存在: ${modelPath || '(空)'}`);
  if (!animationPath || !fs.existsSync(animationPath)) throw new Error(`动作文件不存在: ${animationPath || '(空)'}`);

  const model = readJsonFile(modelPath);
  const source = readJsonFile(animationPath);
  const modelGroups = getModelGroups(model);
  const animationMap = getAnimationMap(source);
  return { modelPath, animationPath, model, source, modelGroups, animationMap };
}

function selectedNamesFromBody(body, animationMap) {
  const names = Object.keys(animationMap);
  const selected = Array.isArray(body.selectedNames) && body.selectedNames.length > 0
    ? body.selectedNames
    : names;
  const missing = selected.filter((name) => !animationMap[name]);
  if (missing.length > 0) throw new Error(`动作文件里找不到动画: ${missing.join(', ')}`);
  return Array.from(new Set(selected));
}

async function handleApi(req, res, pathname) {
  const body = req.method === 'POST' ? await readBody(req) : {};

  if (pathname === '/api/defaults') {
    sendJson(res, 200, defaultPaths());
    return;
  }

  if (pathname === '/api/read') {
    const { modelGroups, animationMap, model } = readModelAndSource(body);
    sendJson(res, 200, {
      modelBones: modelGroups,
      sourceAnimations: listAnimations(animationMap),
      modelAnimations: Array.isArray(model.animations) ? model.animations.map((animation) => animation.name) : [],
    });
    return;
  }

  if (pathname === '/api/match') {
    const { modelGroups, animationMap } = readModelAndSource(body);
    const selectedNames = selectedNamesFromBody(body, animationMap);
    const sourceBones = collectSourceBones(animationMap, selectedNames);
    sendJson(res, 200, {
      selectedNames,
      sourceBones,
      modelBones: modelGroups,
      mapping: buildMapping(sourceBones, modelGroups),
    });
    return;
  }

  if (pathname === '/api/convert') {
    const { modelPath, animationPath, model, modelGroups, animationMap } = readModelAndSource(body);
    const selectedNames = selectedNamesFromBody(body, animationMap);
    const sourceBones = collectSourceBones(animationMap, selectedNames);
    const mapping = Array.isArray(body.mapping) && body.mapping.length > 0
      ? body.mapping
      : buildMapping(sourceBones, modelGroups);
    const options = {
      axisFix: body.options?.axisFix !== false,
      onlyKeyed: Boolean(body.options?.onlyKeyed),
      loop: 'source',
    };
    const convertedResults = convertSelected(animationMap, selectedNames, modelGroups, mapping, options);
    const convertedAnimations = convertedResults.map((result) => result.animation);
    const applySummary = applyConvertedAnimations(model, convertedAnimations, {
      removeDefaults: Boolean(body.options?.removeDefaults),
    });

    const outputPath = resolvePath(body.outputPath || modelPath);
    const sameFile = path.resolve(outputPath) === path.resolve(modelPath);
    let backupPath = '';
    if (!body.options?.dryRun) {
      if (sameFile) backupPath = createBackup(modelPath);
      writeJsonFile(outputPath, model, false);
      sendJson(res, 200, {
        dryRun: false,
        modelPath,
        animationPath,
        outputPath,
        backupPath,
        applySummary,
        converted: convertedAnimations.map(summarizeAnimation),
        skippedBones: convertedResults.map((result) => ({ name: result.animation.name, skippedBones: result.skippedBones })),
      });
      return;
    }

    sendJson(res, 200, {
      dryRun: true,
      outputPath,
      backupPath,
      applySummary,
      converted: convertedAnimations.map(summarizeAnimation),
      skippedBones: convertedResults.map((result) => ({ name: result.animation.name, skippedBones: result.skippedBones })),
    });
    return;
  }

  sendJson(res, 404, { error: '未知 API' });
}

function serveStatic(req, res, pathname) {
  const relative = pathname === '/' ? '/index.html' : pathname;
  const filePath = path.normalize(path.join(PUBLIC_DIR, relative));
  const relativeToPublic = path.relative(PUBLIC_DIR, filePath);
  if (relativeToPublic.startsWith('..') || path.isAbsolute(relativeToPublic)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.readFile(filePath, (error, data) => {
    if (error) {
      res.writeHead(404);
      res.end('Not Found');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    const types = {
      '.html': 'text/html; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.js': 'text/javascript; charset=utf-8',
      '.json': 'application/json; charset=utf-8',
    };
    res.writeHead(200, { 'content-type': types[ext] || 'application/octet-stream' });
    res.end(data);
  });
}

function createServer() {
  return http.createServer((req, res) => {
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (url.pathname.startsWith('/api/')) {
      handleApi(req, res, url.pathname).catch((error) => {
        sendJson(res, 500, { error: error.message });
      });
      return;
    }
    serveStatic(req, res, url.pathname);
  });
}

function listenOnAvailablePort(server, port, host = HOST) {
  return new Promise((resolve, reject) => {
    function tryPort(nextPort) {
      server.once('error', (error) => {
        if (error.code === 'EADDRINUSE' && nextPort < port + 20) {
          tryPort(nextPort + 1);
          return;
        }
        reject(error);
      });
      server.listen(nextPort, host, () => resolve(nextPort));
    }
    tryPort(port);
  });
}

function openBrowser(url) {
  if (process.env.NO_OPEN) return;
  const command = process.platform === 'win32'
    ? `start "" "${url}"`
    : process.platform === 'darwin'
      ? `open "${url}"`
      : `xdg-open "${url}"`;
  childProcess.exec(command, { windowsHide: true }, () => {});
}

async function startServer(options = {}) {
  const host = options.host || HOST;
  const startPort = Number(options.port || START_PORT);
  const server = createServer();
  const port = await listenOnAvailablePort(server, startPort, host);
  const url = `http://${host}:${port}`;
  if (options.log !== false) console.log(`Animation Converter UI: ${url}`);
  if (options.open !== false) openBrowser(url);
  return { server, host, port, url };
}

async function main() {
  await startServer();
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}

module.exports = {
  HOST,
  START_PORT,
  createServer,
  listenOnAvailablePort,
  startServer,
};
