// What the reader, the notes screen and the cards screen may ask the app for.
// Each one asks by name; none of them reaches a file or a window directly.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("studyBridge", {
  pickPdf: () => ipcRenderer.invoke("study:pick"),
  close: () => ipcRenderer.invoke("study:close"),
  readerFind: (query) => ipcRenderer.invoke("study:readerFind", String(query || "")),
  readerCards: (payload) => ipcRenderer.invoke("study:readerCards", payload || {}),
  notesLoad: (query) => ipcRenderer.invoke("study:notesLoad", String(query || "")),
  notesSave: (note) => ipcRenderer.invoke("study:notesSave", note || {}),
  notesDelete: (at) => ipcRenderer.invoke("study:notesDelete", Number(at) || 0),
  notesCards: (payload) => ipcRenderer.invoke("study:notesCards", payload || {}),
  cardsLoad: () => ipcRenderer.invoke("study:cardsLoad"),
  cardsGrade: (grade) => ipcRenderer.invoke("study:cardsGrade", grade || {}),
  cardsMake: (payload) => ipcRenderer.invoke("study:cardsMake", payload || {}),
  cardsDelete: (at) => ipcRenderer.invoke("study:cardsDelete", Number(at) || 0),
});
