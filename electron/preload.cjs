'use strict';

const { contextBridge } = require('electron');

// The page gets read-only facts about where it is running and nothing else:
// no file access, no process access and no message channel to the main process.
contextBridge.exposeInMainWorld('scholaElectron', Object.freeze({
  platform: process.platform,
  versions: Object.freeze({
    electron: process.versions.electron,
    chrome: process.versions.chrome,
  }),
}));
