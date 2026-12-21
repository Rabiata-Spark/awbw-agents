// Builds the two browser artifacts into dist/:
//   play.html               the offline practice board, one self-contained page
//   awbw-connector.user.js  the userscript that plays the heuristic bot's turn on AWBW game pages
import { build } from 'esbuild';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const bundle = async entry => {
  const result = await build({ entryPoints: [entry], bundle: true, format: 'iife', target: 'es2022', write: false, legalComments: 'none' });
  return result.outputFiles[0].text;
};

mkdirSync('dist', { recursive: true });

const page = readFileSync('src/sparring/index.html', 'utf8');
const marker = '/*BUNDLE*/';
if (!page.includes(marker)) throw new Error('src/sparring/index.html has no ' + marker + ' marker');
const sparring = (await bundle('src/sparring/main.ts')).replaceAll('</script', '<\\/script');
writeFileSync('dist/play.html', page.replace(marker, () => sparring));

const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
const header = `// ==UserScript==
// @name         AWBW Agents - heuristic bot
// @description  Lets a clearly labelled bot account play its turn in casual AWBW games.
// @version      ${version}
// @match        https://awbw.amarriner.com/game.php*
// @grant        none
// @run-at       document-idle
// ==/UserScript==
`;
writeFileSync('dist/awbw-connector.user.js', header + (await bundle('src/userscript/main.ts')));

console.log('Built dist/play.html and dist/awbw-connector.user.js');
