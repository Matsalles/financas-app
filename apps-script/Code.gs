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
const TX_HEADERS = ['id', 'data', 'descricao', 'categoria', 'tipo', 'valor', 'conta', 'criadoEm'];
const CAT_HEADERS = ['nome', 'tipo', 'orcamentoMensal'];

function doGet() {
  return json_({ ok: true, msg: 'API ativa. Use POST.' });
}

function doPost(e) {
  try {
    const req = JSON.parse(e.postData.contents || '{}');
    const token = PropertiesService.getScriptProperties().getProperty('API_TOKEN');
    if (!token || req.token !== token) return json_({ ok: false, error: 'unauthorized' });

    switch (req.action) {
      case 'list':        return json_({ ok: true, data: listTx_(req.mes) });
      case 'summary':     return json_({ ok: true, data: summary_(req.mes) });
      case 'categories':  return json_({ ok: true, data: readSheet_(SHEET_CAT, CAT_HEADERS) });
      case 'add':         return json_({ ok: true, data: withLock_(() => addTx_(req.item)) });
      case 'update':      return json_({ ok: true, data: withLock_(() => updateTx_(req.item)) });
      case 'delete':      return json_({ ok: true, data: withLock_(() => deleteTx_(req.id)) });
      default:            return json_({ ok: false, error: 'acao desconhecida' });
    }
  } catch (err) {
    return json_({ ok: false, error: String(err) });
  }
}

/** Rode uma vez pelo editor para criar as abas e cabeçalhos. */
function setup() {
  ensureSheet_(SHEET_TX, TX_HEADERS);
  ensureSheet_(SHEET_CAT, CAT_HEADERS);
}

// ---------- operações ----------
function listTx_(mes) { // mes opcional: 'AAAA-MM'
  const rows = readSheet_(SHEET_TX, TX_HEADERS);
  return mes ? rows.filter(r => String(r.data).slice(0, 7) === mes) : rows;
}

/** Resumo do mês ('AAAA-MM'). Soma em centavos para não acumular erro de ponto flutuante. */
function summary_(mes) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(mes || '')) throw 'mês inválido (AAAA-MM)';
  const centavos = { receita: 0, despesa: 0 };
  listTx_(mes).forEach(tx => {
    // A planilha pode ser editada à mão: aponta o lançamento com tipo ou valor inválido.
    try { validate_(tx); } catch (err) { throw `lançamento "${tx.descricao}" (${tx.data}): ${err}`; }
    centavos[tx.tipo] += Math.round(tx.valor * 100);
  });
  return {
    receitas: centavos.receita / 100,
    despesas: centavos.despesa / 100,
    resultado: (centavos.receita - centavos.despesa) / 100,
  };
}

function addTx_(item) {
  validate_(item);
  const sh = ensureSheet_(SHEET_TX, TX_HEADERS);
  const row = { ...item, id: Utilities.getUuid(), criadoEm: new Date().toISOString() };
  sh.appendRow(TX_HEADERS.map(h => row[h] ?? ''));
  return row;
}

function updateTx_(item) {
  validate_(item);
  const sh = ensureSheet_(SHEET_TX, TX_HEADERS);
  const idx = findRow_(sh, item.id);
  const current = sh.getRange(idx, 1, 1, TX_HEADERS.length).getValues()[0];
  const merged = TX_HEADERS.map((h, i) => (h in item && h !== 'criadoEm' ? item[h] : current[i]));
  sh.getRange(idx, 1, 1, TX_HEADERS.length).setValues([merged]);
  return item;
}

function deleteTx_(id) {
  const sh = ensureSheet_(SHEET_TX, TX_HEADERS);
  sh.deleteRow(findRow_(sh, id));
  return id;
}

// ---------- utilitários ----------
function validate_(it) {
  if (!it) throw 'item ausente';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(it.data || '')) throw 'data inválida (AAAA-MM-DD)';
  if (!['receita', 'despesa'].includes(it.tipo)) throw 'tipo deve ser receita ou despesa';
  if (isNaN(Number(it.valor))) throw 'valor inválido';
  it.valor = Number(it.valor);
}

function readSheet_(name, headers) {
  const sh = ensureSheet_(name, headers);
  const last = sh.getLastRow();
  if (last < 2) return [];
  const tz = Session.getScriptTimeZone();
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
  try { return fn(); } finally { lock.releaseLock(); }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
