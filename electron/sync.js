// One-time sync server. Data is AES-256-GCM encrypted; the key only travels inside the QR code.
const http = require('http'), crypto = require('crypto'), os = require('os');
let server, timer;

function addresses() {
  const list = Object.values(os.networkInterfaces()).flat()
    .filter(n => n && n.family === 'IPv4' && !n.internal).map(n => n.address);
  return list.sort((a, b) => b.startsWith('192.168.') - a.startsWith('192.168.'));
}
function stop() { clearTimeout(timer); if (server) { server.close(); server = null; } }

function start(data, onDone, hosts = addresses()) {
  stop();
  if (!hosts.length) return Promise.reject(new Error('This computer is not connected to a network.'));
  const key = crypto.randomBytes(32), token = crypto.randomBytes(16).toString('hex'), iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([iv, cipher.update(data), cipher.final(), cipher.getAuthTag()]).toString('base64');
  return new Promise((ok, no) => {
    const s = http.createServer((q, r) => {
      if (q.method !== 'GET' || q.url !== '/' + token) { r.writeHead(404); return r.end(); }
      r.writeHead(200, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store', Connection: 'close' });
      r.end(body, () => { if (server === s) { stop(); onDone('sent'); } });
    });
    s.on('error', no);
    s.listen(0, '0.0.0.0', () => {
      server = s;
      timer = setTimeout(() => { stop(); onDone('expired'); }, 5 * 60 * 1000);
      const link = 'chatshelf://sync?' + new URLSearchParams({
        h: hosts.join(','), p: s.address().port, t: token, k: key.toString('base64url')
      });
      ok(link);
    });
  });
}
module.exports = { start, stop };
