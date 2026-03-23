import { defineConfig } from 'vitest/config';
import path from 'path';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    alias: {
      '@': path.resolve(__dirname, './src'),
      'libsodium-wrappers': require.resolve('libsodium-wrappers')
    },
    server: {
      deps: {
        inline: [/libsodium/]
      }
    }
  },
});
