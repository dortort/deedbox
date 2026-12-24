import { build } from 'vite';

const outDir = process.argv.includes('--full') ? 'dist-full' : 'dist';

await build({ root: 'app', build: { outDir: `../${outDir}/app` } });
