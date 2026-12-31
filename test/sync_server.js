// Test helper: serves test data on 127.0.0.1 and prints the sync link.
const sync = require('../electron/sync');
let data = [];
process.stdin.on('data', d => data.push(d)).on('end', async () => {
  console.log(await sync.start(Buffer.concat(data), s => console.log(s), ['127.0.0.1']));
});
