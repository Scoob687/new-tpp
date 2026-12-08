import path from 'node:path';
import express from 'express';
import { TppDatabase } from './db';
import { createApiApp } from './app';

async function main() {
  const dbPath =
    process.env.NEW_TPP_DB_PATH ||
    path.resolve(process.cwd(), 'data', 'new-tpp.db');
  const port = Number(process.env.PORT || 4123);

  const db = new TppDatabase(dbPath);
  await db.init();

  const app = createApiApp(db);

  // When running standalone on a home server, serve built static UI if present
  const distDir = path.resolve(process.cwd(), 'dist');
  app.use(express.static(distDir));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api')) return next();
    res.sendFile(path.join(distDir, 'index.html'), (err) => {
      if (err) res.status(404).send('UI not built yet. Run npm run build first.');
    });
  });

  app.listen(port, '0.0.0.0', () => {
    console.log(`New TPP server listening on http://0.0.0.0:${port} (DB: ${dbPath})`);
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
