/**
 * Abre o site de docs/ neste computador, com o Code.gs sobre a planilha simulada.
 * Uso: npm run local. Os dados ficam só na memória e somem ao fechar.
 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { criarApi } = require('./planilha-simulada');

const DOCS = path.join(__dirname, '..', 'docs');
const PORTA = Number(process.env.PORTA || 8124);
const TOKEN = 'local'; // só vale para a planilha simulada
const TIPOS = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const enviar = criarApi({ token: TOKEN });

function responderApi(req, res) {
  let corpo = '';
  req.setEncoding('utf8');
  req.on('data', parte => { corpo += parte; });
  req.on('end', () => {
    let resposta;
    try { resposta = enviar(JSON.parse(corpo)); }
    catch (err) { resposta = { ok: false, error: String(err) }; }
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(resposta));
  });
}

http.createServer((req, res) => {
  const rota = req.url.split('?')[0];
  if (req.method === 'POST' && rota === '/api') return responderApi(req, res);
  const nome = rota === '/' ? 'index.html' : rota.slice(1);
  // Só arquivos que existem direto em docs/, lidos a cada pedido: basta recarregar a página.
  if (!fs.readdirSync(DOCS).includes(nome)) { res.writeHead(404); return res.end(); }
  const tipo = TIPOS[path.extname(nome)] ?? 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': `${tipo}; charset=utf-8`, 'Cache-Control': 'no-store' });
  res.end(fs.readFileSync(path.join(DOCS, nome)));
}).listen(PORTA, '127.0.0.1', () => {
  console.log(`Site: http://localhost:${PORTA}`);
  console.log(`Em Configurações (⚙), use a URL http://localhost:${PORTA}/api e o token ${TOKEN}`);
});
