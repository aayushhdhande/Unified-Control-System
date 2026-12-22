import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

function precacheManifestPlugin() {
  return {
    name: 'precache-manifest',
    generateBundle(_options: unknown, bundle: Record<string, { fileName: string }>) {
      const assets = Object.keys(bundle)
        .filter((file) => file.startsWith('assets/') && /\.(js|css|woff2?)$/i.test(file))
        .sort()
        .map((file) => `./${file}`);

      this.emitFile({
        type: 'asset',
        fileName: 'precache-manifest.json',
        source: JSON.stringify({ assets }, null, 2),
      });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), precacheManifestPlugin()],
  server: {
    host: '0.0.0.0',
    port: 5173,
    proxy: {
      '/api': 'http://127.0.0.1:3847',
      '/ws': {
        target: 'ws://127.0.0.1:3847',
        ws: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
});
