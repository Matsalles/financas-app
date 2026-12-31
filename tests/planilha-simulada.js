/**
 * Carrega apps-script/Code.gs com os serviços do Google simulados em memória.
 * Só simula o que o script usa; ao usar um método novo no Code.gs, inclua-o aqui.
 *
 * Diferenças da planilha real:
 * - só texto 'AAAA-MM-DD' é convertido; o Sheets também converte números ("001" vira 1),
 *   outras datas ("01/02") e fórmulas ("=1+1").
 */
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { randomUUID } = require('node:crypto');

const ARQUIVO = path.join(__dirname, '..', 'apps-script', 'Code.gs');
const CODIGO = fs.readFileSync(ARQUIVO, 'utf8');
const FUSO = 'America/Sao_Paulo';

function formatarData(data, fuso, formato) {
  if (formato !== 'yyyy-MM-dd') throw new Error(`formato não simulado: ${formato}`);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: fuso, year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(data);
}

/** Deslocamento do fuso em relação a UTC naquela data, como '-03:00'. */
function deslocamento(data, fuso) {
  const partes = new Intl.DateTimeFormat('en-US', { timeZone: fuso, timeZoneName: 'longOffset' }).formatToParts(data);
  return partes.find(p => p.type === 'timeZoneName').value.replace('GMT', '') || 'Z';
}

/** Como o Google Sheets, transforma texto 'AAAA-MM-DD' em data (meia-noite no fuso da planilha). */
function valorDaCelula(valor, fuso) {
  if (typeof valor !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(valor)) return valor;
  const utc = new Date(`${valor}T00:00:00Z`);
  if (isNaN(utc)) return valor;
  const data = new Date(`${valor}T00:00:00${deslocamento(utc, fuso)}`);
  return formatarData(data, fuso, 'yyyy-MM-dd') === valor ? data : valor;
}

function criarAba(fuso, colunas = 26) {
  const linhas = [];
  return {
    getLastRow: () => linhas.length,
    appendRow(valores) { linhas.push(valores.map(v => valorDaCelula(v, fuso))); },
    deleteRow(linha) { linhas.splice(linha - 1, 1); },
    setFrozenRows() {},
    getMaxColumns: () => colunas,
    insertColumnsAfter(coluna, quantidade) {
      colunas += quantidade;
      for (const linha of linhas) {
        while (linha.length < coluna) linha.push('');
        linha.splice(coluna, 0, ...Array(quantidade).fill(''));
      }
    },
    getRange(linha, coluna, qtdLinhas, qtdColunas) {
      if (coluna + qtdColunas - 1 > colunas) throw new Error('intervalo fora da planilha');
      return {
        getValues: () => Array.from({ length: qtdLinhas }, (_, l) =>
          Array.from({ length: qtdColunas }, (_, c) => linhas[linha - 1 + l]?.[coluna - 1 + c] ?? '')),
        setValues(valores) {
          valores.forEach((valoresDaLinha, l) => {
            const destino = (linhas[linha - 1 + l] ??= []);
            valoresDaLinha.forEach((v, c) => { destino[coluna - 1 + c] = valorDaCelula(v, fuso); });
          });
          return this;
        },
        setFontWeight() { return this; },
      };
    },
  };
}

function criarServicosGoogle({ token, abas: abasIniciais, colunas, fusoPlanilha, fusoScript }) {
  const abas = new Map(Object.entries(abasIniciais).map(([nome, linhas]) => {
    const aba = criarAba(fusoPlanilha, colunas?.[nome]);
    linhas.forEach(linha => aba.appendRow(linha));
    return [nome, aba];
  }));
  let travado = false;
  const planilha = {
    getSpreadsheetTimeZone: () => fusoPlanilha,
    getSheetByName: nome => abas.get(nome) ?? null,
    insertSheet(nome) { abas.set(nome, criarAba(fusoPlanilha)); return abas.get(nome); },
  };
  return {
    SpreadsheetApp: { getActiveSpreadsheet: () => planilha, flush() {} },
    PropertiesService: {
      getScriptProperties: () => ({ getProperty: nome => (nome === 'API_TOKEN' ? token : null) }),
    },
    // O Code.gs não usa; fica para os testes de fuso falharem se alguém voltar a usar o fuso do script.
    Session: { getScriptTimeZone: () => fusoScript },
    Utilities: { getUuid: randomUUID, formatDate: formatarData },
    LockService: {
      getScriptLock: () => ({
        waitLock() { if (travado) throw new Error('trava não liberada'); travado = true; },
        releaseLock() { travado = false; },
      }),
    },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput: texto => ({ getContent: () => texto, setMimeType() { return this; } }),
    },
  };
}

/**
 * Cria uma API com planilha simulada e devolve uma função que envia o corpo por doPost
 * e devolve a resposta já lida. `token` é o API_TOKEN configurado no script.
 * `abas` é o conteúdo inicial, como { NomeDaAba: [cabeçalhos, ...linhas] }; sem ele, a planilha
 * começa vazia. Use só para dados que a API não gravaria, como os digitados direto na planilha.
 * `colunas` é a largura das abas iniciais ({ NomeDaAba: 8 }), para simular colunas vazias apagadas.
 * `fusoPlanilha` e `fusoScript` são configurações separadas no Google e podem ser diferentes.
 * `celulas(aba)` lê a aba como o Usuário a vê, incluindo colunas que a API não conhece.
 */
function criarApi({ token, abas = {}, colunas, fusoPlanilha = FUSO, fusoScript = FUSO }) {
  const servicos = criarServicosGoogle({ token, abas, colunas, fusoPlanilha, fusoScript });
  const { doPost } = vm.compileFunction(`${CODIGO}\nreturn { doPost };`, Object.keys(servicos), {
    filename: ARQUIVO,
  })(...Object.values(servicos));
  const enviar = corpo =>
    JSON.parse(doPost({ postData: { contents: JSON.stringify(corpo) } }).getContent());
  enviar.celulas = nome => {
    const aba = servicos.SpreadsheetApp.getActiveSpreadsheet().getSheetByName(nome);
    return aba.getRange(1, 1, aba.getLastRow(), aba.getMaxColumns()).getValues();
  };
  return enviar;
}

module.exports = { criarApi };
