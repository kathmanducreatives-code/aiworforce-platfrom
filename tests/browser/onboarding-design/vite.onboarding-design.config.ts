// Vite for the ONBOARDING PROTOTYPE only (development; never part of the app build). No Supabase client, no
// provider and no model is imported; index.html's CSP also blocks any request that leaves this machine.
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react-swc';
import path from 'path';
const root = path.resolve(__dirname, '../../..');
export default defineConfig({
  root, plugins: [react()],
  cacheDir: process.env.ONBOARDING_CACHE ?? path.resolve(root, 'node_modules/.vite-onboarding-design'),
  server: { host: '127.0.0.1', port: Number(process.env.ONBOARDING_DESIGN_PORT ?? 8121), strictPort: true, fs: { allow: [root, path.resolve(root, '../agentory-integrated-pd/node_modules')] } },
  resolve: { alias: { '@': path.resolve(root, 'src') }, dedupe: ['react', 'react-dom'] },
});
