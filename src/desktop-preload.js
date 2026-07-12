'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktop', {
  isDesktop: true,
  openModel: () => ipcRenderer.invoke('dialog:open-model'),
  openAnimation: () => ipcRenderer.invoke('dialog:open-animation'),
  saveOutput: (suggestedPath) => ipcRenderer.invoke('dialog:save-output', suggestedPath),
});
