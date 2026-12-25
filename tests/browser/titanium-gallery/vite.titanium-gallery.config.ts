// Vite for the REFINED TITANIUM COMPONENT GALLERY only (development; not part of the app build).
// Renders the real shared primitives and materials on the real ambient background. No data, no network.
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react-swc';
import path from 'path';
const root = path.resolve(__dirname, '../../..');
export default defineConfig({
  root, plugins: [react()],
  cacheDir: path.resolve(root, 'node_modules/.vite-titanium-gallery'),
  server: { host: '127.0.0.1', port: Number(process.env.TITANIUM_GALLERY_PORT ?? 5194), strictPort: true },
  resolve: { alias: [{ find: /^@\//, replacement: path.resolve(root, 'src') + '/' }], dedupe: ['react', 'react-dom'] },
});
