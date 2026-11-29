// Serves ./dist under /ai/ to reproduce the GitHub Pages project-site layout.
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = express();
app.use('/ai', express.static(path.join(ROOT, 'dist'), { extensions: ['html'] }));
app.get('/', (req, res) => res.redirect('/ai/'));
app.listen(process.env.PORT || 3200, '0.0.0.0', () => {
  console.log('[dist] http://0.0.0.0:' + (process.env.PORT || 3200) + '/ai/');
});
