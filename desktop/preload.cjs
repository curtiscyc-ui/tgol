'use strict';

const { contextBridge, ipcRenderer } = require('electron');
if (location.href === 'tgol://app/index.html' && process.isMainFrame) {
  const boot = ipcRenderer.sendSync('tgol:bootstrap');
  if (boot) {
    const listeners = new Set();
    ipcRenderer.on('tgol:message', (_event, data) => {
      for (const callback of [...listeners]) callback({ data });
    });
    contextBridge.exposeInMainWorld('__desktop', true);
    contextBridge.exposeInMainWorld('__initial', boot.raw);
    contextBridge.exposeInMainWorld('__localProfilePhoto', boot.photo);
    contextBridge.exposeInMainWorld('tgolDesktop', {
      postMessage: data => {
        if (typeof data === 'string') ipcRenderer.send('tgol:operation', data);
      },
      addEventListener: (event, callback) => {
        if (event === 'message' && typeof callback === 'function') listeners.add(callback);
      },
      removeEventListener: (event, callback) => {
        if (event === 'message') listeners.delete(callback);
      },
    });
  }
}
