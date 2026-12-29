import { build } from 'esbuild';

await build({ entryPoints: ['relay/worker.js'], bundle: true, format: 'esm',
  platform: 'browser', target: 'es2022', outfile: 'dist/relay/worker.js' });
