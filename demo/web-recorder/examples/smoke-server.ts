import {createServer} from 'node:http';

// Neutral, in-memory acceptance fixture only; not a product screen or dataset.
const html = `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<title>Synthetic recorder smoke</title>
<style>
  body { margin: 0; background: #edf2f7; color: #182a3b; font: 32px system-ui, sans-serif; }
  main { margin: 120px; max-width: 1400px; }
  h1 { font-size: 56px; }
  button { font: inherit; padding: 18px 30px; cursor: pointer; }
  [role=status] { padding: 24px; border: 2px solid #52697d; }
</style>
<main>
  <h1>SYNTHETIC RECORDER SMOKE</h1>
  <p>Pipeline check only — not ultrahack behavior or a product approval.</p>
  <button type="button">Run synthetic check</button>
  <p role="status">Waiting for synthetic action</p>
  <p>No personal session. No incident data. Live replay remains separate.</p>
</main>
<script>
  document.querySelector('button').addEventListener('click', () => {
    document.querySelector('[role=status]').textContent = 'Synthetic action confirmed';
  });
</script>
</html>`;

const server = createServer((request, response) => {
  if (request.url !== '/') {
    response.writeHead(404).end('Not found');
    return;
  }
  response.writeHead(200, {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store'});
  response.end(html);
});
server.listen(4174, '127.0.0.1', () => {
  console.log('Synthetic smoke fixture: http://127.0.0.1:4174 — not a product demo. Ctrl-C to stop.');
});
