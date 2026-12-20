// The one thing the drawing page may ask the app for: save this picture, as
// a PNG or a JPEG, through the save dialog.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("studioSave", (payload) =>
  ipcRenderer.invoke("studio:save", payload),
);
contextBridge.exposeInMainWorld("studioOnSaved", (handler) => {
  if (typeof handler !== "function") return;
  ipcRenderer.on("studio:saved", (_event, file) => handler(file));
});
