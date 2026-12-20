// The one thing the drawing page may ask the app for: save this picture.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("studioSave", (dataUrl) =>
  ipcRenderer.invoke("studio:save", dataUrl),
);
contextBridge.exposeInMainWorld("studioOnSaved", (handler) => {
  if (typeof handler !== "function") return;
  ipcRenderer.on("studio:saved", (_event, file) => handler(file));
});
