const $ = s => document.querySelector(s);
const brl = v => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const cfg = () => ({ url: localStorage.getItem('apiUrl'), token: localStorage.getItem('apiToken') });

const API_ANTIGA = 'A API está desatualizada. Cole o Code.gs atual no Apps Script e atualize a implantação.';
const ERROS = {
  'acao desconhecida': API_ANTIGA,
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
  if (lista.value?.some(it => !('categoriaId' in it))) { // editar aqui apagaria a categoria
    mostrarErro(API_ANTIGA);
    return;
  }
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
  const n = resumo?.semCategoria;
  $('#avisoSemCategoria').hidden = !n;
  $('#avisoSemCategoria').textContent = n === 1
    ? '1 lançamento deste mês está sem categoria.' : `${n} lançamentos deste mês estão sem categoria.`;
}

function renderLista(itens) {
  $('#lista').replaceChildren(...itens.map(it => {
    const tr = document.createElement('tr');
    tr.className = it.tipo;
    for (const v of [it.data, it.descricao, it.categoria || 'Sem categoria', it.conta, brl(it.valor)]) {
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
  const { tipo, categoriaId } = formEditar.elements;
  tipo.onchange = () => preencherCategorias(categoriaId, tipo.value, it);
  categoriaId.value = ''; // não herda a escolha da edição anterior
  preencherCategorias(categoriaId, it.tipo, it);
  for (const campo of formEditar.querySelectorAll('[name]:not([name=categoriaId])')) campo.value = it[campo.name];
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

// ---------- categorias ----------
let categorias = []; // inclui as arquivadas
const formNovo = $('#novo');

/**
 * Oferece "Sem categoria" e as categorias ativas do tipo, mantendo a escolha se ainda couber.
 * `lancamento`, na edição, garante que a categoria atual apareça mesmo arquivada.
 */
function preencherCategorias(select, tipo, lancamento) {
  const opcoes = categorias.filter(c => c.id && c.tipo === tipo && !c.arquivada);
  const oferecida = id => opcoes.some(c => c.id === id);
  const atual = lancamento?.categoriaId;
  // A planilha pode ter sido editada à mão: o tipo que vale é o da categoria, não o do lançamento.
  const tipoAtual = categorias.find(c => c.id === atual)?.tipo ?? lancamento?.tipo;
  if (atual && tipoAtual === tipo && !oferecida(atual)) opcoes.push({ id: atual, nome: lancamento.categoria });
  const escolhida = oferecida(select.value) ? select.value : atual;
  select.replaceChildren(new Option('Sem categoria', ''), ...opcoes.map(c => new Option(c.nome, c.id)));
  select.value = oferecida(escolhida) ? escolhida : '';
}

const atualizarNovo = () => preencherCategorias(formNovo.elements.categoriaId, formNovo.elements.tipo.value);
formNovo.elements.tipo.onchange = atualizarNovo;

async function carregarCategorias() {
  categorias = await api('categories', { incluirArquivadas: true });
  atualizarNovo();
  renderCategorias();
}
const iniciarCategorias = () => carregarCategorias().catch(e => mostrarErro(e.message));

function renderCategorias() {
  const grupos = [
    ['Despesas', categorias.filter(c => c.tipo === 'despesa' && !c.arquivada)],
    ['Receitas', categorias.filter(c => c.tipo === 'receita' && !c.arquivada)],
    ['Sem tipo (preencha na planilha)', categorias.filter(c => !['despesa', 'receita'].includes(c.tipo) && !c.arquivada)],
    ['Arquivadas', categorias.filter(c => c.arquivada)],
  ];
  $('#listaCategorias').replaceChildren(...grupos.filter(([, cats]) => cats.length).flatMap(([titulo, cats]) => {
    const h3 = Object.assign(document.createElement('h3'), { textContent: titulo });
    const ul = document.createElement('ul');
    ul.append(...cats.map(linhaCategoria));
    return [h3, ul];
  }));
}

function linhaCategoria(cat) {
  const li = document.createElement('li');
  const nome = document.createElement('span');
  nome.textContent = cat.arquivada ? `${cat.nome} (${cat.tipo || 'sem tipo'})` : cat.nome;
  const renomear = botao('Renomear', `Renomear ${cat.nome}`, () => li.replaceChildren(formRenomear(cat, li)));
  const acao = cat.arquivada ? 'Reativar' : 'Arquivar';
  const arquivar = botao(acao, `${acao} ${cat.nome}`,
    () => alterarCategoria('updateCategory', { id: cat.id, arquivada: !cat.arquivada }));
  li.append(nome, renomear, arquivar);
  return li;
}

function formRenomear(cat, li) {
  const form = document.createElement('form');
  const campo = Object.assign(document.createElement('input'), { value: cat.nome, required: true });
  campo.setAttribute('aria-label', `Novo nome de ${cat.nome}`);
  const cancelar = botao('Cancelar', 'Cancelar', () => li.replaceWith(linhaCategoria(cat)));
  cancelar.type = 'button';
  form.append(campo, Object.assign(document.createElement('button'), { textContent: 'Salvar' }), cancelar);
  form.onsubmit = e => {
    e.preventDefault();
    alterarCategoria('updateCategory', { id: cat.id, nome: campo.value });
  };
  setTimeout(() => campo.select());
  return form;
}

/** Grava a mudança e recarrega categorias e lançamentos. Devolve se a gravação deu certo. */
async function alterarCategoria(action, item) {
  const travar = sim => { for (const b of $('#categorias').querySelectorAll('button')) b.disabled = sim; };
  let gravou = false;
  $('#erroCategorias').textContent = '';
  travar(true);
  try {
    await api(action, { item });
    gravou = true;
    await carregarCategorias();
    carregar();
  } catch (err) {
    $('#erroCategorias').textContent = (gravou ? 'Categoria salva, mas a lista não foi atualizada. ' : '') + err.message;
  } finally { travar(false); }
  return gravou;
}

$('#novaCategoria').addEventListener('submit', async e => {
  e.preventDefault();
  const form = e.target;
  if (await alterarCategoria('addCategory', Object.fromEntries(new FormData(form)))) form.elements.nome.value = '';
});
$('#btnCategorias').onclick = () => { $('#erroCategorias').textContent = ''; renderCategorias(); $('#categorias').showModal(); };
$('#fecharCategorias').onclick = () => $('#categorias').close();

formNovo.addEventListener('submit', async e => {
  e.preventDefault();
  const item = Object.fromEntries(new FormData(e.target));
  status('Salvando…');
  try { await api('add', { item }); e.target.reset(); setHoje(); atualizarNovo(); carregar(); }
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
  carregar(); iniciarCategorias();
});
$('#mes').onchange = () => carregar();

function mesAtual() { return new Date().toISOString().slice(0, 7); }
function setHoje() { $('#novo [name=data]').value = new Date().toISOString().slice(0, 10); }
$('#mes').value = mesAtual();
setHoje();
carregar();
iniciarCategorias();
