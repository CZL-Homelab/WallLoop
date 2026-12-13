import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';

function dashboard(nested) {
  const label = nested ? 'B' : 'A';
  const count = nested ? 2 : 5;
  const panels = Array.from({ length: count }, (_, i) =>
    '<section id="panel-' + (i + 1) + '"><small>WALLLOOP / DEMO ' + label + '</small>' +
    '<strong>' + (i + 1) + ' / ' + count + '</strong></section>').join('');
  return `<!doctype html>
    <meta charset="utf-8">
    <title>Dashboard ${label}</title>
    <style>
      body { margin: 0; background: #1b1b35; color: white; font: 4vw system-ui; }
      main { ${nested ? 'height: 100vh; overflow-y: auto;' : ''} }
      section { height: 100vh; display: grid; place-content: center; text-align: center; }
      section:nth-child(even) { background: #302768; }
      small { color: ${nested ? '#54dbbf' : '#ad9dff'}; letter-spacing: .1em; }
      strong { font-size: 12vw; }
    </style>
    <main class="scroll-area">${panels}</main>`;
}

export async function demo(port = 0) {
  const server = createServer((req, res) => {
    if (!['/a', '/b'].includes(req.url)) return res.writeHead(404).end();
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(dashboard(req.url === '/b'));
  });
  await new Promise((resolve, reject) => server.once('error', reject).listen(port, '127.0.0.1', resolve));
  return { server, origin: 'http://127.0.0.1:' + server.address().port };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { origin } = await demo(4173);
  console.log('Dashboard A  ' + origin + '/a\nDashboard B  ' + origin + '/b');
}
