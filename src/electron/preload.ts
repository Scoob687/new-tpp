import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('newTppDesktop', {
  isElectron: true,
  exportPdf: (defaultFilename: string) => ipcRenderer.invoke('export-pdf', defaultFilename),
  printPage: () => ipcRenderer.invoke('print-page'),
});
