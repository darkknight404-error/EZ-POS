const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('ezposNative', {
  platform: 'windows',
  version: '2.16.5',
  printTcp: (ip, port, dataBase64) =>
    ipcRenderer.invoke('ezpos:printTcp', { ip, port, dataBase64 }),
  scanLan: (port = 9100) =>
    ipcRenderer.invoke('ezpos:scanLan', { port }),
});
