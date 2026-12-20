// What the file window may ask the app for: the folder it is in, the places it
// can start from, and every action on a file. The window holds no file logic of
// its own, so there is one implementation of each action and not two.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("explorerBridge", {
  do: (command) => ipcRenderer.invoke("explorer:do", command),
  places: () => ipcRenderer.invoke("explorer:places"),
});
