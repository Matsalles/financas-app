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
  const mes = ($('#mes').value ||= mesAtual()); // o campo pode ser limpo; o resumo exige um mês
  const [lista, resumo] = await Promise.allSettled([api('list', { mes }), api('summary', { mes })]);
  if (mes !== $('#mes').value) return; // trocou de mês enquanto carregava
  if (lista.status === 'fulfilled') {
    renderLista(lista.value.sort((a, b) => b.data.localeCompare(a.data)));
  }
  renderResumo(resumo.value);
  status((lista.reason ?? resumo.reason)?.message);
}

/** Sem resumo (a chamada falhou), mostra "–" em vez de totais desatualizados. */
function renderResumo(resumo) {
  $('#totReceita').textContent = resumo ? brl(resumo.receitas) : '–';
  $('#totDespesa').textContent = resumo ? brl(resumo.despesas) : '–';
  $('#totResultado').textContent = resumo ? brl(resumo.resultado) : '–';
}

function renderLista(itens) {
  $('#lista').replaceChildren(...itens.map(it => {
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

function mesAtual() { return new Date().toISOString().slice(0, 7); }
function setHoje() { $('#novo [name=data]').value = new Date().toISOString().slice(0, 10); }
$('#mes').value = mesAtual();
setHoje();
carregar();
carregarCategorias();
