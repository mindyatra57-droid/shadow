// The owner panel reads its own records through this one door, and nothing else.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("shadowOwner", {
  read: () => ipcRenderer.invoke("ownerPanel:read"),
});
