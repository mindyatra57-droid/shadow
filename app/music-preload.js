// What the music page may ask the app for: the library it remembers, saving a
// change, and a folder to add.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("musicLoad", () => ipcRenderer.invoke("music:load"));
contextBridge.exposeInMainWorld("musicSave", (data) => ipcRenderer.invoke("music:save", data));
contextBridge.exposeInMainWorld("musicPickFolder", () => ipcRenderer.invoke("music:pick"));
