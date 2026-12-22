import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { writeFileSync } from 'node:fs';

const BUILD_ID = process.env.RENDER_GIT_COMMIT?.slice(0, 12) || Date.now().toString(36);

export default defineConfig({
  plugins: [react(), tailwindcss(), {
    name: 'nexora-version',
    apply: 'build',
    writeBundle(o: any) { writeFileSync(`${o.dir}/version.json`, JSON.stringify({ id: BUILD_ID })); },
  }],
  define: { __BUILD_ID__: JSON.stringify(BUILD_ID) },
  server: { port: 5173, proxy: { '/v1': { target: 'http://localhost:8080', ws: true, changeOrigin: false } } },
  build: {
    target: 'es2022', sourcemap: false, chunkSizeWarningLimit: 700,
    rollupOptions: { output: { manualChunks: (id) => (/libsignal|curve25519|protobuf/.test(id) ? 'signal' : /libsodium/.test(id) ? 'sodium' : /node_modules\/(react|react-dom|scheduler)\//.test(id) ? 'react' : undefined) } },
  },
  test: { environment: 'node', testTimeout: 60000, hookTimeout: 60000, fileParallelism: false },
} as any);
