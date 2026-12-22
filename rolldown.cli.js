import { readFileSync } from 'node:fs';
const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
export default { input: 'electron/brain.js', platform: 'node', transform: { define: { __VERSION__: JSON.stringify(version) } }, output: { file: 'dist-cli/brain.mjs', format: 'esm', minify: true, codeSplitting: false } };
