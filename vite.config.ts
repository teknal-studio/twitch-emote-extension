import { defineConfig } from 'vitest/config';
import preact from '@preact/preset-vite';

export default defineConfig({
  plugins: [preact()],
  build: {
    rollupOptions: {
      input: { popup: 'popup.html', background: 'src/background/index.ts' },
      output: { entryFileNames: '[name].js' },
    },
  },
  test: { environment: 'jsdom' },
});
