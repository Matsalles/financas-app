const $ = s => document.querySelector(s);
const brl = v => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const cfg = () => ({ url: localStorage.getItem('apiUrl'), token: localStorage.getItem('apiToken') });

// POST com text/plain = "simple request": sem preflight CORS (Apps Script não responde OPTIONS).
async function api(action, payload = {}) {
  const { url, token } = cfg();
  if (!url || !token) { $('#config').showModal(); throw new Error('Configure URL e token'); }
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ token, action, ...payload }),
  });
  const json = await res.json();
  if (!json.ok) throw new Error(json.error);
  return json.data;
}

const status = msg => ($('#status').textContent = msg || '');

async function carregar() {
  status('Carregando…');
  try {
    const itens = await api('list', { mes: $('#mes').value });
    itens.sort((a, b) => b.data.localeCompare(a.data));
    render(itens);
    status('');
  } catch (e) { status(e.message); }
}

function render(itens) {
  let rec = 0, desp = 0;
  $('#lista').replaceChildren(...itens.map(it => {
    it.tipo === 'receita' ? (rec += +it.valor) : (desp += +it.valor);
    const tr = document.createElement('tr');
    tr.className = it.tipo;
    for (const v of [it.data, it.descricao, it.categoria, it.conta, brl(it.valor)]) {
      const td = document.createElement('td'); td.textContent = v; tr.append(td); // textContent evita XSS
    }
    tr.lastChild.className = 'num';
    const del = document.createElement('button');
    del.textContent = '✕'; del.title = 'Excluir';
    del.onclick = async () => { if (confirm('Excluir?')) { await api('delete', { id: it.id }); carregar(); } };
    const td = document.createElement('td'); td.append(del); tr.append(td);
    return tr;
  }));
  $('#totReceita').textContent = brl(rec);
  $('#totDespesa').textContent = brl(desp);
  $('#totSaldo').textContent = brl(rec - desp);
}

async function carregarCategorias() {
  try {
    const cats = await api('categories');
    $('#cats').replaceChildren(...cats.map(c => Object.assign(document.createElement('option'), { value: c.nome })));
  } catch { /* opcional */ }
}

$('#novo').addEventListener('submit', async e => {
  e.preventDefault();
  const item = Object.fromEntries(new FormData(e.target));
  status('Salvando…');
  try { await api('add', { item }); e.target.reset(); setHoje(); carregar(); }
  catch (err) { status(err.message); }
});

$('#btnConfig').onclick = () => {
  $('#cfgUrl').value = cfg().url || '';
  $('#cfgToken').value = cfg().token || '';
  $('#config').showModal();
};
$('#config').addEventListener('close', () => {
  if ($('#config').returnValue !== 'ok') return;
  localStorage.setItem('apiUrl', $('#cfgUrl').value.trim());
  localStorage.setItem('apiToken', $('#cfgToken').value.trim());
  carregar(); carregarCategorias();
});
$('#mes').onchange = carregar;

function setHoje() { $('#novo [name=data]').value = new Date().toISOString().slice(0, 10); }
$('#mes').value = new Date().toISOString().slice(0, 7);
setHoje();
carregar();
carregarCategorias();
