import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig(({ mode }) => ({
  // Relative paths, so the same build runs at a site's root or from a folder.
  base: './',
  plugins: [react(), tailwindcss()],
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
