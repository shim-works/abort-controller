import { defineConfig } from 'tsup';

export default defineConfig([
  { entry: ['src/index.ts', 'src/ponyfill.ts'], format: ['cjs', 'esm'], dts: true, clean: true },
  // dist/index.global.js: a <script> build, lowered to ES5 by `npm run build`.
  { entry: { index: 'src/index.ts' }, format: ['iife'], globalName: 'shimAbort', target: 'es2020', dts: false, clean: false },
]);
