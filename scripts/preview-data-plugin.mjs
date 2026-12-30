// Puts the preview's two data files (see build-data.mjs) into the preview build, and
// serves them while developing. The hosted build never uses this.

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'preview-data');
const FILES = ['seed.json', 'library.json'];

export function previewData() {
  return {
    name: 'preview-data',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const name = FILES.find((f) => req.url?.split('?')[0] === `/data/${f}`);
        if (!name || !existsSync(join(dir, name))) return next();
        res.setHeader('content-type', 'application/json');
        res.end(readFileSync(join(dir, name)));
      });
    },
    generateBundle() {
      for (const name of FILES) {
        const file = join(dir, name);
        if (!existsSync(file)) this.error(`preview-data/${name} is missing. Run "npm run data" first.`);
        this.emitFile({ type: 'asset', fileName: `data/${name}`, source: readFileSync(file) });
      }
    },
  };
}
