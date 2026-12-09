import { app, BrowserWindow, ipcMain, dialog } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import http from 'node:http';
import express from 'express';
import { TppDatabase } from '../server/db';
import { createApiApp } from '../server/app';

let mainWindow: BrowserWindow | null = null;
let server: http.Server | null = null;

async function startEmbeddedServer(): Promise<number> {
  const userDataDir = app.getPath('userData');
  const dbPath = path.join(userDataDir, 'new-tpp.db');
  const db = new TppDatabase(dbPath);
  await db.init();

  const expressApp = createApiApp(db);

  if (app.isPackaged) {
    const distDir = path.join(__dirname, '../dist');
    expressApp.use(express.static(distDir));
    expressApp.get('*', (req, res, next) => {
      if (req.path.startsWith('/api')) return next();
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  return new Promise((resolve) => {
    server = expressApp.listen(0, '127.0.0.1', () => {
      const addr = server!.address();
      const port = typeof addr === 'object' && addr ? addr.port : 4123;
      resolve(port);
    });
  });
}

async function createWindow() {
  const isDev = !app.isPackaged && process.env.VITE_DEV_SERVER_URL;
  const port = await startEmbeddedServer();

  mainWindow = new BrowserWindow({
    width: 1400,
    height: 920,
    minWidth: 1100,
    minHeight: 720,
    title: 'New TPP — Golf Tournament Pairing & Scoring',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  if (isDev && process.env.VITE_DEV_SERVER_URL) {
    await mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else if (!app.isPackaged) {
    await mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
    // Inject API base port for local dev Electron
    await mainWindow.webContents.executeJavaScript(`window.__NEW_TPP_API_BASE__ = 'http://127.0.0.1:${port}';`);
  } else {
    await mainWindow.loadURL(`http://127.0.0.1:${port}`);
  }
}

ipcMain.handle(
  'export-pdf',
  async (
    _event,
    defaultFilename: string,
    opts?: { landscape?: boolean; zeroMargins?: boolean }
  ) => {
    if (!mainWindow) return { ok: false, canceled: true };
    const { filePath, canceled } = await dialog.showSaveDialog(mainWindow, {
      title: 'Save Report as PDF',
      defaultPath: defaultFilename || 'new-tpp-report.pdf',
      filters: [{ name: 'PDF Document', extensions: ['pdf'] }],
    });
    if (canceled || !filePath) return { ok: false, canceled: true };

    const marginVal = opts?.zeroMargins ? 0 : 0.35;
    const pdfBuffer = await mainWindow.webContents.printToPDF({
      printBackground: true,
      landscape: Boolean(opts?.landscape),
      pageSize: 'Letter',
      margins: { top: marginVal, bottom: marginVal, left: marginVal, right: marginVal },
    });
    fs.writeFileSync(filePath, pdfBuffer);
    return { ok: true, filePath };
  }
);

ipcMain.handle('print-page', async (_event, opts?: { landscape?: boolean }) => {
  if (!mainWindow) return;
  mainWindow.webContents.print({
    printBackground: true,
    landscape: Boolean(opts?.landscape),
  });
});

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (server) server.close();
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});
