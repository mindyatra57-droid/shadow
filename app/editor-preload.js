// What the editor window may ask the app for: open a file, save the text it is
// holding, and reload it from disk.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("editorBridge", {
  do: (command) => ipcRenderer.invoke("editor:do", command),
});
