import { defineConfig } from 'electron-vite';
export default defineConfig({
  main: {
    build: {
      rollupOptions: {
        input: {
          capture: 'src/probes/capture-main.ts',
          'reading-measurement': 'src/probes/reading-measurement-main.ts',
        },
        output: {entryFileNames: '[name].js'},
      },
    },
  },
});
