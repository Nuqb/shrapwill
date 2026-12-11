// Serves the keyframe prototype page on localhost. No dependencies.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const port = Number(process.env.PORT) || 5199;
const page = new URL('./index.html', import.meta.url);

createServer(async (req, res) => {
  if (req.url !== '/' && req.url !== '/index.html') {
    res.writeHead(404).end();
    return;
  }
  try {
    const body = await readFile(page);
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    res.end(body);
  } catch (error) {
    res.writeHead(500).end(String(error));
  }
}).listen(port, '127.0.0.1', () => {
  console.log(`Keyframe prototype at http://localhost:${port}`);
});
