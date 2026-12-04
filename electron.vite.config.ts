import { defineConfig } from 'electron-vite';
export default defineConfig({
  main: {
    build: {
      rollupOptions: {
        input: {
          capture: 'src/probes/capture-main.ts',
          'reading-measurement': 'src/probes/reading-measurement-main.ts',
          'live-reading': 'src/main/live-reading-main.ts',
        },
        output: {entryFileNames: '[name].js'},
      },
    },
  },
});
