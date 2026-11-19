import { defineConfig } from 'electron-vite';
export default defineConfig({ main: { build: { rollupOptions: { input: { capture: 'src/probes/capture-main.ts' }, output: { entryFileNames: '[name].js' } } } } });
