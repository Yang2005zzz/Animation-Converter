'use strict';

const path = require('path');
const { app, BrowserWindow, dialog, ipcMain, shell } = require('electron');
const { startServer } = require('./server');

let serverHandle = null;
let mainWindow = null;

function ownerWindow(event) {
  return BrowserWindow.fromWebContents(event.sender) || mainWindow;
}

function firstSelectedPath(result) {
  return result.canceled || result.filePaths.length === 0 ? '' : result.filePaths[0];
}

function registerDialogHandlers() {
  ipcMain.handle('dialog:open-model', async (event) => {
    const result = await dialog.showOpenDialog(ownerWindow(event), {
      title: '选择当前模型',
      properties: ['openFile'],
      filters: [
        { name: 'Blockbench 模型', extensions: ['bbmodel'] },
        { name: 'JSON 文件', extensions: ['json'] },
        { name: '所有文件', extensions: ['*'] },
      ],
    });
    return firstSelectedPath(result);
  });

  ipcMain.handle('dialog:open-animation', async (event) => {
    const result = await dialog.showOpenDialog(ownerWindow(event), {
      title: '选择动作文件',
      properties: ['openFile'],
      filters: [
        { name: '动作 JSON', extensions: ['json'] },
        { name: '所有文件', extensions: ['*'] },
      ],
    });
    return firstSelectedPath(result);
  });

  ipcMain.handle('dialog:save-output', async (event, suggestedPath) => {
    const result = await dialog.showSaveDialog(ownerWindow(event), {
      title: '选择输出模型',
      defaultPath: suggestedPath || path.join(app.getPath('documents'), 'converted.bbmodel'),
      filters: [
        { name: 'Blockbench 模型', extensions: ['bbmodel'] },
        { name: 'JSON 文件', extensions: ['json'] },
      ],
    });
    return result.canceled ? '' : result.filePath;
  });
}

async function createWindow() {
  if (!serverHandle) {
    serverHandle = await startServer({ open: false });
  }

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 620,
    title: 'Animation Converter',
    backgroundColor: '#f4f6f8',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'desktop-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  await mainWindow.loadURL(serverHandle.url);
}

app.whenReady()
  .then(async () => {
    registerDialogHandlers();
    await createWindow();
  })
  .catch((error) => {
    dialog.showErrorBox('Animation Converter', error.stack || error.message);
    app.quit();
  });

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow().catch((error) => {
      dialog.showErrorBox('Animation Converter', error.stack || error.message);
    });
  }
});

app.on('before-quit', () => {
  if (serverHandle?.server?.listening) {
    serverHandle.server.close();
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
