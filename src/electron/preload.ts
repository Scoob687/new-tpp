import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('newTppDesktop', {
  isElectron: true,
  exportPdf: (defaultFilename: string, opts?: { landscape?: boolean; zeroMargins?: boolean }) =>
    ipcRenderer.invoke('export-pdf', defaultFilename, opts),
  printPage: (opts?: { landscape?: boolean }) => ipcRenderer.invoke('print-page', opts),
});
