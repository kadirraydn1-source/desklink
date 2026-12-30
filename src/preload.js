const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desklink', {
  getConfig: () => ipcRenderer.invoke('config:get'),
  saveConfig: (partial) => ipcRenderer.invoke('config:save', partial),
  getAppVersion: () => ipcRenderer.invoke('app:version'),
  getSystemStats: () => ipcRenderer.invoke('system:stats'),
  getScreenSources: () => ipcRenderer.invoke('screen:sources'),
  getScreenSize: () => ipcRenderer.invoke('screen:size'),
  setInputAllowed: (allow) => ipcRenderer.send('input:allow', allow),
  sendInputEvent: (evt) => ipcRenderer.send('input:event', evt),
  execShell: (cmd) => ipcRenderer.invoke('shell:exec', cmd),
  listProcesses: () => ipcRenderer.invoke('process:list'),
  killProcess: (pid) => ipcRenderer.invoke('process:kill', pid),
  systemPower: (action) => ipcRenderer.invoke('system:power', action),
  readClipboard: () => ipcRenderer.invoke('clipboard:read'),
  writeClipboard: (text) => ipcRenderer.invoke('clipboard:write', text),
  saveReceivedFile: (payload) => ipcRenderer.invoke('file:save', payload),
  revealFile: (filePath) => ipcRenderer.send('file:reveal', filePath),
  checkForUpdates: () => ipcRenderer.invoke('update:check'),
  downloadUpdate: () => ipcRenderer.invoke('update:download'),
  installUpdate: () => ipcRenderer.send('update:install'),
  onUpdateStatus: (cb) => ipcRenderer.on('update:status', (_e, data) => cb(data))
});
