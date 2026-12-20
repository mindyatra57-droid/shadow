// What the terminal window may ask the app for: run a command, approve one it
// asked about, stop it, and hear what it printed while it runs.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("terminalBridge", {
  do: (command) => ipcRenderer.invoke("terminal:do", command),
  onData: (handler) => {
    if (typeof handler !== "function") return;
    ipcRenderer.on("terminal:data", (_event, payload) => handler(payload?.text || ""));
  },
  onState: (handler) => {
    if (typeof handler !== "function") return;
    ipcRenderer.on("terminal:state", (_event, payload) => handler(payload));
  },
  onDone: (handler) => {
    if (typeof handler !== "function") return;
    ipcRenderer.on("terminal:done", (_event, payload) => handler(payload));
  },
});
