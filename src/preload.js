'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('vv', {
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (patch) => ipcRenderer.invoke('settings:set', patch),
  getKey: () => ipcRenderer.invoke('key:get'),
  setKey: (key) => ipcRenderer.invoke('key:set', key),
  getUsage: () => ipcRenderer.invoke('usage:get'),
  addUsage: (n) => ipcRenderer.invoke('usage:add', n),
  loadScenes: () => ipcRenderer.invoke('scenes:load'),
  openExternal: (url) => ipcRenderer.invoke('open:external', url),
  toggleFullscreen: () => ipcRenderer.send('window:fullscreen'),
});
