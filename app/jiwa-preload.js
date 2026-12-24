const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("pilot", {
  transcript: (fn) => ipcRenderer.on("shadow:transcript", (_, text) => fn(text)),
  send: (op, data) => ipcRenderer.invoke("shadow:action", op, data),
  watch: (fn) => ipcRenderer.on("shadow:event", (_, data) => fn(data)),
});
