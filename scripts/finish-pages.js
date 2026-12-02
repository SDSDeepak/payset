// Adds the landing page and GitHub Pages helpers to the static build in pages-dist/.
import fs from 'node:fs';
fs.copyFileSync('landing.html', 'pages-dist/landing.html');
fs.writeFileSync('pages-dist/.nojekyll', '');
console.log('pages-dist ready: index.html, landing.html, assets/');
