// Builds one self-contained HTML file.
const fs = require('fs'), path = require('path');
const web = path.join(__dirname, '..', 'web');
const read = f => fs.readFileSync(path.join(web, f), 'utf8');
let html = read('index.html')
  .replace("script-src 'self'; style-src 'self'", "script-src 'unsafe-inline'; style-src 'unsafe-inline'")
  .replace(/<link rel="stylesheet" href="([^"]+)">/, (_, f) => `<style>${read(f)}</style>`)
  .replace(/<script src="([^"]+)"><\/script>/g, (_, f) => `<script>${read(f).replace(/<\/script/gi, '<\\/script')}</script>`);
fs.mkdirSync(path.join(__dirname, '..', 'release'), { recursive: true });
fs.writeFileSync(path.join(__dirname, '..', 'release', 'Chat Shelf.html'), html);
