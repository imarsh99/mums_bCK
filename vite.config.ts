import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { previewData } from './scripts/preview-data-plugin.mjs';

// Two builds come out of this:
//   the hosted build (npm run build)        an empty shell that asks for a login and then
//                                           reads the family's record from the database
//   the preview build (npm run build:preview) saves on the device, starts with invented
//                                           entries, and carries its data files with it
export default defineConfig(({ mode }) => ({
  // Relative paths, so the same build runs at a site's root or from a folder.
  base: './',
  plugins: [react(), tailwindcss(), ...(mode === 'preview' ? [previewData()] : [])],
  build: {
    // The preview is published as plain files: keep them readable and give them steady names.
    minify: mode !== 'preview',
    rollupOptions:
      mode === 'preview'
        ? {
            output: {
              entryFileNames: 'assets/app.js',
              chunkFileNames: 'assets/[name].js',
              assetFileNames: 'assets/[name][extname]',
            },
          }
        : {},
  },
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.{ts,tsx}'],
    css: false,
  },
}));
