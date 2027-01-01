import { defineConfig } from 'vite';
export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    outDir: 'dist-native',
    copyPublicDir: false,
    lib: {
      entry: 'src/mount.ts',
      formats: ['es'],
      fileName: () => {
        return 'scene.js';
      },
      cssFileName: 'scene',
    },
    rollupOptions: { output: { chunkFileNames: 'chunks/[name]-[hash].js' } },
  },
});
