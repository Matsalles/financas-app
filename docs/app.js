const $ = s => document.querySelector(s);
const brl = v => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const cfg = () => ({ url: localStorage.getItem('apiUrl'), token: localStorage.getItem('apiToken') });

const ERROS = {
  unauthorized: 'Token inválido. Confira o token em Configurações (⚙).',
  'id não encontrado': 'Lançamento não encontrado na planilha. Ele pode ter sido excluído ou estar sem id.',
};

// POST com text/plain = "simple request": sem preflight CORS (Apps Script não responde OPTIONS).
async function api(action, payload = {}) {
  const { url, token } = cfg();
  if (!url || !token) { $('#config').showModal(); throw new Error('Configure URL e token'); }
  let json;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ token, action, ...payload }),
    });
    json = await res.json();
  } catch { throw new Error('Não foi possível falar com a API. Verifique a internet e a URL em Configurações (⚙).'); }
  if (!json.ok) throw new Error(ERROS[json.error] || json.error);
  return json.data;
}

const status = msg => ($('#status').textContent = msg || '');
function mostrarErro(msg) {
  status(msg);
  $('#status').scrollIntoView({ block: 'nearest' }); // a lista pode estar rolada
}

// avisoSeFalhar: o que já deu certo antes de recarregar, para a falha da lista não parecer falha da operação.
async function carregar(avisoSeFalhar = '') {
  status('Carregando…');
  const mes = ($('#mes').value ||= mesAtual()); // o campo pode ser limpo; o resumo exige um mês
  const [lista, resumo] = await Promise.allSettled([api('list', { mes }), api('summary', { mes })]);
  if (mes !== $('#mes').value) return; // trocou de mês enquanto carregava
  if (lista.status === 'fulfilled') {
    renderLista(lista.value.sort((a, b) => b.data.localeCompare(a.data)));
  }
  renderResumo(resumo.value);
  const erro = lista.reason ?? resumo.reason;
  if (erro) mostrarErro(avisoSeFalhar + erro.message); else status('');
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
    const td = document.createElement('td');
    td.className = 'acoes';
    td.append(botao('✎', `Editar ${it.descricao}`, () => abrirEdicao(it)),
      botao('✕', `Excluir ${it.descricao}`, () => excluir(it)));
    tr.append(td);
    return tr;
  }));
}

function botao(texto, titulo, onclick) {
  const b = Object.assign(document.createElement('button'), { textContent: texto, title: titulo, onclick });
  b.setAttribute('aria-label', titulo);
  return b;
}

async function excluir(it) {
  if (!confirm(`Excluir "${it.descricao}" (${brl(it.valor)})?`)) return;
  status('Excluindo…');
  try { await api('delete', { id: it.id }); carregar('Lançamento excluído, mas a tela não foi toda atualizada. '); }
  catch (err) { mostrarErro(err.message); }
}

const formEditar = $('#formEditar');
let idEmEdicao;
let salvando = false;

function setSalvando(valor) {
  salvando = valor;
  for (const b of formEditar.querySelectorAll('button')) b.disabled = valor;
}

function abrirEdicao(it) {
  idEmEdicao = it.id;
  for (const campo of formEditar.querySelectorAll('[name]')) campo.value = it[campo.name];
  $('#erroEditar').textContent = '';
  $('#editar').showModal();
}

formEditar.addEventListener('submit', async e => {
  e.preventDefault();
  if (salvando) return;
  const item = { ...Object.fromEntries(new FormData(formEditar)), id: idEmEdicao };
  setSalvando(true);
  $('#erroEditar').textContent = '';
  try {
    await api('update', { item });
    $('#editar').close();
    carregar('Lançamento salvo, mas a tela não foi toda atualizada. ');
  } catch (err) {
    if ($('#editar').open) $('#erroEditar').textContent = err.message;
    else mostrarErro(err.message);
  } finally { setSalvando(false); }
});
$('#cancelarEdicao').onclick = () => $('#editar').close();
$('#editar').addEventListener('cancel', e => { if (salvando) e.preventDefault(); });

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
$('#mes').onchange = () => carregar();

function mesAtual() { return new Date().toISOString().slice(0, 7); }
function setHoje() { $('#novo [name=data]').value = new Date().toISOString().slice(0, 10); }
$('#mes').value = mesAtual();
setHoje();
carregar();
carregarCategorias();
