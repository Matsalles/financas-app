/**
 * API de finanças (Google Apps Script Web App).
 * Implantar como: Executar como "Eu", Acesso "Qualquer pessoa".
 * Token: Configurações do projeto > Propriedades do script > API_TOKEN.
 *
 * Todas as chamadas são POST com Content-Type text/plain (evita preflight CORS,
 * que o Apps Script não suporta). Corpo: JSON {token, action, ...}.
 */
const SHEET_TX = 'Lancamentos';
const SHEET_CAT = 'Categorias';
const SHEET_CONTA = 'Contas';
const TX_HEADERS = ['id', 'data', 'descricao', 'categoria', 'tipo', 'valor', 'conta', 'criadoEm', 'categoriaId', 'contaId'];
const CAT_HEADERS = ['nome', 'tipo', 'orcamentoMensal', 'id', 'arquivada'];
const CONTA_HEADERS = ['nome', 'id', 'arquivada'];
const TIPOS = ['receita', 'despesa'];
const SEM_CATEGORIA = 'Sem categoria';

function doGet() {
  return json_({ ok: true, msg: 'API ativa. Use POST.' });
}

function doPost(e) {
  try {
    const req = JSON.parse(e.postData.contents || '{}');
    const token = PropertiesService.getScriptProperties().getProperty('API_TOKEN');
    if (!token || req.token !== token) return json_({ ok: false, error: 'unauthorized' });

    // Uma trava só: a planilha é preparada (migrada, se preciso) e usada sem outra chamada no meio.
    return json_({ ok: true, data: withLock_(() => { prepararPlanilha_(); return executar_(req); }) });
  } catch (err) {
    return json_({ ok: false, error: String(err) });
  }
}

function executar_(req) {
  switch (req.action) {
    case 'list':           return listTx_(req.mes);
    case 'summary':        return summary_(req.mes);
    case 'add':            return addTx_(req.item);
    case 'update':         return updateTx_(req.item);
    case 'delete':         return deleteTx_(req.id);
    case 'categories':     return listCat_(req.incluirArquivadas);
    case 'addCategory':    return addCat_(req.item);
    case 'updateCategory': return updateCat_(req.item);
    case 'accounts':       return listContas_(req.incluirArquivadas);
    case 'addAccount':     return addConta_(req.item);
    case 'updateAccount':  return updateConta_(req.item);
    default:               throw 'acao desconhecida';
  }
}

/** Rode uma vez pelo editor para criar as abas. Rodar de novo não apaga nada. */
function setup() {
  withLock_(prepararPlanilha_);
}

// ---------- operações ----------
function listTx_(mes) { // mes opcional: 'AAAA-MM'
  const cats = porId_(readCats_());
  const contas = porId_(readContas_());
  const rows = readSheet_(SHEET_TX, TX_HEADERS).map(lido => {
    const r = { ...lido, conta: contas.get(lido.contaId)?.nome ?? lido.conta };
    const cat = cats.get(r.categoriaId);
    if (cat) return { ...r, categoria: cat.nome };
    return semCategoria_(r.categoria) ? { ...r, categoria: '', categoriaId: '' } : r;
  });
  return mes ? rows.filter(r => String(r.data).slice(0, 7) === mes) : rows;
}

/** Soma em centavos para não acumular erro de ponto flutuante. */
function totais_(lancamentos) {
  const centavos = { receita: 0, despesa: 0 };
  lancamentos.forEach(tx => {
    // A planilha pode ser editada à mão: aponta o lançamento com data, tipo ou valor inválido.
    try { validate_(tx); } catch (err) { throw `lançamento "${tx.descricao}" (${tx.data}): ${err}`; }
    centavos[tx.tipo] += Math.round(tx.valor * 100);
  });
  return {
    receitas: centavos.receita / 100,
    despesas: centavos.despesa / 100,
    resultado: (centavos.receita - centavos.despesa) / 100,
  };
}

/** Resumo do mês ('AAAA-MM'). */
function summary_(mes) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(mes || '')) throw 'mês inválido (AAAA-MM)';
  const lancamentos = listTx_(mes);
  return {
    ...totais_(lancamentos),
    semCategoria: lancamentos.filter(tx => !tx.categoriaId).length,
  };
}

function addTx_(item) {
  validate_(item);
  const sh = ensureSheet_(SHEET_TX, TX_HEADERS);
  // A Conta vem antes: categoriaDoItem_ pode cadastrar uma Categoria, e a recusa não deve gravar nada.
  const row = { ...item, ...contaDoItem_(item), ...categoriaDoItem_(item), id: Utilities.getUuid(), criadoEm: new Date().toISOString() };
  sh.appendRow(TX_HEADERS.map(h => row[h] ?? ''));
  return row;
}

function updateTx_(item) {
  validate_(item);
  const sh = ensureSheet_(SHEET_TX, TX_HEADERS);
  const idx = findRow_(sh, item.id);
  const current = sh.getRange(idx, 1, 1, TX_HEADERS.length).getValues()[0];
  const atual = coluna => current[TX_HEADERS.indexOf(coluna)];
  const novo = {
    ...item,
    ...contaDoItem_(item, atual('contaId')), // antes da Categoria, como em addTx_
    ...categoriaDoItem_(item, atual('categoriaId')),
  };
  const merged = TX_HEADERS.map((h, i) => (h in novo && h !== 'criadoEm' ? novo[h] : current[i]));
  sh.getRange(idx, 1, 1, TX_HEADERS.length).setValues([merged]);
  return novo;
}

function deleteTx_(id) {
  const sh = ensureSheet_(SHEET_TX, TX_HEADERS);
  sh.deleteRow(findRow_(sh, id));
  return id;
}

// ---------- categorias ----------
function listCat_(incluirArquivadas) {
  return readCats_().filter(c => c.nome && (incluirArquivadas || !c.arquivada));
}

function addCat_(item) {
  if (!item) throw 'item ausente';
  if (!TIPOS.includes(item.tipo)) throw 'tipo deve ser receita ou despesa';
  const nome = nomeLivreDeCategoria_(readCats_(), item.nome, item.tipo);
  return gravarCategoriaNova_(nome, item.tipo);
}

/** Renomeia (nome) e/ou arquiva e reativa (arquivada). O tipo não muda. */
function updateCat_(item) {
  return updateCadastro_(SHEET_CAT, CAT_HEADERS, 'categoria', readCats_(), item, nomeLivreDeCategoria_);
}

/**
 * Altera uma Categoria ou uma Conta. `coluna` é o nome dela em Lancamentos ('categoria' ou 'conta');
 * `nomeLivre` recebe os outros itens, o nome pedido e o tipo, e devolve o nome a gravar.
 */
function updateCadastro_(aba, headers, coluna, itens, item, nomeLivre) {
  if (!item) throw 'item ausente';
  const alvo = itens.find(i => i.id && i.id === item.id);
  if (!alvo) throw `${coluna} não encontrada`;
  if ('nome' in item) {
    alvo.nome = nomeLivre(itens.filter(i => i !== alvo), item.nome, alvo.tipo);
    gravarColuna_(aba, headers, 'nome', itens.map(i => i.nome));
    copiarNomeParaLancamentos_(coluna, alvo);
  }
  if ('arquivada' in item) {
    alvo.arquivada = item.arquivada === true;
    gravarColuna_(aba, headers, 'arquivada', itens.map(i => i.arquivada));
  }
  return alvo;
}

/** O vínculo é pelo id; o nome ao lado do Lançamento só facilita a leitura da planilha. */
function copiarNomeParaLancamentos_(coluna, { id, nome }) {
  const rows = readSheet_(SHEET_TX, TX_HEADERS);
  if (!rows.some(r => r[`${coluna}Id`] === id)) return;
  gravarColuna_(SHEET_TX, TX_HEADERS, coluna, rows.map(r => (r[`${coluna}Id`] === id ? nome : r[coluna])));
}

/**
 * Categoria a gravar num Lançamento. `categoriaId` manda; sem ele, vale o nome em `categoria`;
 * sem nenhum dos dois, fica a atual. Uma Categoria arquivada só é aceita se já era a do Lançamento.
 */
function categoriaDoItem_(item, idAtual = '') {
  const cats = readCats_();
  let cat;
  if ('categoriaId' in item || !('categoria' in item)) {
    const id = 'categoriaId' in item ? item.categoriaId : idAtual;
    if (!id) return { categoria: '', categoriaId: '' };
    cat = cats.find(c => c.id === id);
    if (!cat) throw 'categoria não encontrada';
    if (cat.tipo !== item.tipo) throw 'a categoria é de outro tipo';
  } else {
    if (semCategoria_(item.categoria)) return { categoria: '', categoriaId: '' };
    cat = acharCategoria_(cats, item.categoria, item.tipo)
      ?? gravarCategoriaNova_(String(item.categoria).trim(), item.tipo);
  }
  if (cat.arquivada && cat.id !== idAtual) throw 'categoria arquivada';
  return { categoria: cat.nome, categoriaId: cat.id };
}

function gravarCategoriaNova_(nome, tipo) {
  const cat = { nome, tipo, orcamentoMensal: '', id: Utilities.getUuid(), arquivada: false };
  ensureSheet_(SHEET_CAT, CAT_HEADERS).appendRow(CAT_HEADERS.map(h => cat[h]));
  return cat;
}

function nomeLivreDeCategoria_(outras, nome, tipo) {
  const limpo = String(nome ?? '').trim();
  if (!limpo) throw 'nome da categoria ausente';
  if (semCategoria_(limpo)) throw `"${SEM_CATEGORIA}" é um nome reservado`;
  if (acharCategoria_(outras, limpo, tipo)) throw 'já existe uma categoria com esse nome';
  return limpo;
}

function readCats_() {
  return readSheet_(SHEET_CAT, CAT_HEADERS).map(c =>
    ({ ...c, nome: String(c.nome).trim(), tipo: chave_(c.tipo), arquivada: c.arquivada === true }));
}

const chave_ = texto => String(texto ?? '').trim().toLowerCase();
const semCategoria_ = nome => ['', chave_(SEM_CATEGORIA)].includes(chave_(nome));
const porId_ = itens => new Map(itens.filter(c => c.id).map(c => [c.id, c]));
const acharCategoria_ = (cats, nome, tipo) =>
  cats.find(c => chave_(c.nome) === chave_(nome) && c.tipo === tipo);

// ---------- contas ----------
/**
 * Contas com o Saldo: Receitas menos Despesas de todos os meses. Um Lançamento inválido na planilha
 * deixa só a Conta dele sem Saldo (null), com o motivo em `erro`.
 */
function listContas_(incluirArquivadas) {
  const lancamentos = listTx_();
  return readContas_().filter(c => c.nome && (incluirArquivadas || !c.arquivada)).map(c => {
    try {
      return { ...c, saldo: totais_(lancamentos.filter(tx => tx.contaId === c.id)).resultado };
    } catch (erro) {
      return { ...c, saldo: null, erro: String(erro) };
    }
  });
}

function addConta_(item) {
  if (!item) throw 'item ausente';
  return gravarContaNova_(nomeLivreDeConta_(readContas_(), item.nome));
}

/** Renomeia (nome) e/ou arquiva e reativa (arquivada). */
function updateConta_(item) {
  return updateCadastro_(SHEET_CONTA, CONTA_HEADERS, 'conta', readContas_(), item, nomeLivreDeConta_);
}

/**
 * Conta a gravar num Lançamento, que é obrigatória. `contaId` manda; sem ele, vale o nome em `conta`;
 * sem nenhum dos dois, fica a atual. Uma Conta arquivada só é aceita se já era a do Lançamento.
 */
function contaDoItem_(item, idAtual = '') {
  const contas = readContas_();
  const porNome = !('contaId' in item) && 'conta' in item;
  const id = 'contaId' in item ? item.contaId : idAtual;
  if (!(porNome ? chave_(item.conta) : id)) throw 'conta ausente';
  const conta = porNome ? acharConta_(contas, item.conta) : contas.find(c => c.id === id);
  if (!conta) throw 'conta não encontrada';
  if (conta.arquivada && conta.id !== idAtual) throw 'conta arquivada';
  return { conta: conta.nome, contaId: conta.id };
}

function gravarContaNova_(nome) {
  const conta = { nome, id: Utilities.getUuid(), arquivada: false };
  ensureSheet_(SHEET_CONTA, CONTA_HEADERS).appendRow(CONTA_HEADERS.map(h => conta[h]));
  return conta;
}

function nomeLivreDeConta_(outras, nome) {
  const limpo = String(nome ?? '').trim();
  if (!limpo) throw 'nome da conta ausente';
  if (acharConta_(outras, limpo)) throw 'já existe uma conta com esse nome';
  return limpo;
}

function readContas_() {
  return readSheet_(SHEET_CONTA, CONTA_HEADERS).map(c =>
    ({ ...c, nome: String(c.nome).trim(), arquivada: c.arquivada === true }));
}

const acharConta_ = (contas, nome) => contas.find(c => chave_(c.nome) === chave_(nome));

// ---------- migração ----------
/**
 * Cria as abas que faltam e completa o que foi digitado sem identificador: uma planilha inteira
 * no formato antigo ou uma linha nova escrita à mão. Só acrescenta; não apaga nem altera nomes.
 */
function prepararPlanilha_() {
  conferirAbaContas_(); // primeiro: se recusar, nada foi alterado
  // Colunas que não existiam nos formatos anteriores, na ordem em que surgiram.
  acrescentarColunas_(SHEET_TX, TX_HEADERS, ['categoriaId']);
  acrescentarColunas_(SHEET_TX, TX_HEADERS, ['contaId']);
  acrescentarColunas_(SHEET_CAT, CAT_HEADERS, ['id', 'arquivada']);
  prepararCategorias_();
  prepararContas_();
}

/** O Usuário pode já ter uma aba "Contas" dele, criada antes de o app usar esse nome. */
function conferirAbaContas_() {
  const sh = ensureSheet_(SHEET_CONTA, CONTA_HEADERS);
  if (!sh.getLastRow()) sh.appendRow(CONTA_HEADERS); // aba vazia: pode ser usada
  const largura = Math.min(sh.getMaxColumns(), CONTA_HEADERS.length);
  const cabecalho = sh.getRange(1, 1, 1, largura).getValues()[0];
  if (CONTA_HEADERS.some((h, i) => chave_(cabecalho[i]) !== chave_(h))) {
    throw `a aba "${SHEET_CONTA}" já existe com outro conteúdo; renomeie-a na planilha`;
  }
}

function prepararCategorias_() {
  const cats = readCats_();
  const rows = readSheet_(SHEET_TX, TX_HEADERS);
  const ids = porId_(cats);
  const pendentes = rows.filter(r =>
    !semCategoria_(r.categoria) && !ids.has(r.categoriaId) && TIPOS.includes(chave_(r.tipo)));

  // Categoria sem tipo válido assume o do primeiro Lançamento que a usa.
  const semTipo = cats.filter(c => c.nome && !TIPOS.includes(c.tipo));
  semTipo.forEach(c => {
    const uso = pendentes.find(r => chave_(r.categoria) === chave_(c.nome));
    if (uso && !acharCategoria_(cats, c.nome, chave_(uso.tipo))) c.tipo = chave_(uso.tipo);
  });
  if (semTipo.some(c => TIPOS.includes(c.tipo))) gravarColuna_(SHEET_CAT, CAT_HEADERS, 'tipo', cats.map(c => c.tipo));

  completarIds_(SHEET_CAT, CAT_HEADERS, cats);

  pendentes.forEach(r => {
    const tipo = chave_(r.tipo);
    let cat = acharCategoria_(cats, r.categoria, tipo);
    if (!cat) cats.push(cat = gravarCategoriaNova_(String(r.categoria).trim(), tipo));
    r.categoriaId = cat.id;
  });
  if (pendentes.length) gravarColuna_(SHEET_TX, TX_HEADERS, 'categoriaId', rows.map(r => r.categoriaId));
}

/** Cadastra as Contas que só existem como nome nos Lançamentos e liga cada Lançamento à sua. */
function prepararContas_() {
  const contas = readContas_();
  completarIds_(SHEET_CONTA, CONTA_HEADERS, contas);

  const rows = readSheet_(SHEET_TX, TX_HEADERS);
  const ids = porId_(contas);
  const pendentes = rows.filter(r => chave_(r.conta) && !ids.has(r.contaId));
  pendentes.forEach(r => {
    let conta = acharConta_(contas, r.conta);
    if (!conta) contas.push(conta = gravarContaNova_(String(r.conta).trim()));
    r.contaId = conta.id;
  });
  if (pendentes.length) gravarColuna_(SHEET_TX, TX_HEADERS, 'contaId', rows.map(r => r.contaId));
}

/** Dá id a quem não tem. Id repetido vem de linha copiada à mão: a primeira fica com ele. */
function completarIds_(aba, headers, itens) {
  const semId = itens.filter((c, i) => c.nome && (!c.id || itens.findIndex(o => o.id === c.id) !== i));
  semId.forEach(c => { c.id = Utilities.getUuid(); });
  if (semId.length) gravarColuna_(aba, headers, 'id', itens.map(c => c.id));
}

/** Insere as colunas `novas` no lugar delas, empurrando as que o Usuário tiver criado ali. */
function acrescentarColunas_(name, headers, novas) {
  const sh = ensureSheet_(name, headers);
  const antes = headers.indexOf(novas[0]); // quantas colunas ficam à esquerda
  const temColuna = sh.getMaxColumns() > antes; // colunas vazias podem ter sido apagadas
  if (temColuna && chave_(sh.getRange(1, antes + 1, 1, 1).getValues()[0][0]) === chave_(novas[0])) return;
  sh.insertColumnsAfter(antes, novas.length);
  sh.getRange(1, antes + 1, 1, novas.length).setValues([novas]).setFontWeight('bold');
}

function gravarColuna_(name, headers, coluna, valores) {
  ensureSheet_(name, headers).getRange(2, headers.indexOf(coluna) + 1, valores.length, 1)
    .setValues(valores.map(v => [v]));
}

// ---------- utilitários ----------
function validate_(it) {
  if (!it) throw 'item ausente';
  if (!dataExiste_(it.data)) throw 'data inválida (AAAA-MM-DD)';
  if (!TIPOS.includes(it.tipo)) throw 'tipo deve ser receita ou despesa';
  // Number('') e Number(null) dão 0: sem esta checagem, valor vazio viraria 0.
  if (String(it.valor ?? '').trim() === '' || isNaN(Number(it.valor))) throw 'valor inválido';
  it.valor = Number(it.valor);
}

/** 'AAAA-MM-DD' que existe no calendário: Date.UTC empurra 31/02 para março, e o texto deixa de bater. */
function dataExiste_(data) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data || '')) return false;
  const [ano, mes, dia] = data.split('-').map(Number);
  return new Date(Date.UTC(ano, mes - 1, dia)).toISOString().slice(0, 10) === data;
}

function readSheet_(name, headers) {
  const sh = ensureSheet_(name, headers);
  const last = sh.getLastRow();
  if (last < 2) return [];
  // O Sheets cria a data à meia-noite do fuso da planilha, que pode ser diferente do fuso do script.
  const tz = SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone();
  return sh.getRange(2, 1, last - 1, headers.length).getValues().map(r =>
    Object.fromEntries(headers.map((h, i) => [h,
      r[i] instanceof Date ? Utilities.formatDate(r[i], tz, 'yyyy-MM-dd') : r[i]])));
}

function findRow_(sh, id) {
  const ids = sh.getRange(2, 1, Math.max(sh.getLastRow() - 1, 1), 1).getValues();
  const i = id ? ids.findIndex(r => r[0] === id) : -1; // linha criada à mão não tem id; '' acharia a primeira
  if (i < 0) throw 'id não encontrado';
  return i + 2;
}

function ensureSheet_(name, headers) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return sh;
}

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try { return fn(); } finally { SpreadsheetApp.flush(); lock.releaseLock(); } // grava antes de soltar a trava
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
