import { resolve } from 'node:path';
import { defineConfig } from 'electron-vite';

/**
 * One build for the three Electron targets.
 *
 * The renderer has three entry points (the robot overlay and the two dialogs). They share the
 * design system and core modules, which Vite splits into common chunks automatically.
 * `livekit-client` is imported dynamically, so it lands in its own chunk that loads only when a
 * conversation starts.
 */
export default defineConfig({
  main: {
    build: { rollupOptions: { input: { index: resolve('src/main/index.ts') } } },
  },
  preload: {
    build: { rollupOptions: { input: { index: resolve('src/preload/index.ts') } } },
  },
  renderer: {
    root: 'src/renderer',
    build: {
      rollupOptions: {
        input: {
          robot: resolve('src/renderer/robot.html'),
          'sign-in': resolve('src/renderer/sign-in.html'),
          'model-config': resolve('src/renderer/model-config.html'),
        },
      },
    },
  },
});
