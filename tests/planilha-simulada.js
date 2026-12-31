/**
 * Carrega apps-script/Code.gs com os serviços do Google simulados em memória.
 * Só simula o que o script usa; ao usar um método novo no Code.gs, inclua-o aqui.
 *
 * Diferenças da planilha real:
 * - só texto 'AAAA-MM-DD' é convertido; o Sheets também converte números ("001" vira 1),
 *   outras datas ("01/02") e fórmulas ("=1+1");
 * - planilha e script usam o mesmo fuso; no Google são configurações separadas.
 */
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { randomUUID } = require('node:crypto');

const ARQUIVO = path.join(__dirname, '..', 'apps-script', 'Code.gs');
const CODIGO = fs.readFileSync(ARQUIVO, 'utf8');
const FUSO = 'America/Sao_Paulo';
const DESLOCAMENTO = '-03:00'; // do FUSO acima; mude os dois juntos

function formatarData(data, fuso, formato) {
  if (formato !== 'yyyy-MM-dd') throw new Error(`formato não simulado: ${formato}`);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: fuso, year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(data);
}

/** Como o Google Sheets, transforma texto 'AAAA-MM-DD' em data (meia-noite no fuso da planilha). */
function valorDaCelula(valor) {
  if (typeof valor !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(valor)) return valor;
  const data = new Date(`${valor}T00:00:00${DESLOCAMENTO}`);
  const existe = !isNaN(data) && formatarData(data, FUSO, 'yyyy-MM-dd') === valor;
  return existe ? data : valor;
}

function criarAba(colunas = 26) {
  const linhas = [];
  return {
    getLastRow: () => linhas.length,
    appendRow(valores) { linhas.push(valores.map(valorDaCelula)); },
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
            valoresDaLinha.forEach((v, c) => { destino[coluna - 1 + c] = valorDaCelula(v); });
          });
          return this;
        },
        setFontWeight() { return this; },
      };
    },
  };
}

function criarServicosGoogle(token, abasIniciais, colunas) {
  const abas = new Map(Object.entries(abasIniciais).map(([nome, linhas]) => {
    const aba = criarAba(colunas?.[nome]);
    linhas.forEach(linha => aba.appendRow(linha));
    return [nome, aba];
  }));
  let travado = false;
  const planilha = {
    getSheetByName: nome => abas.get(nome) ?? null,
    insertSheet(nome) { abas.set(nome, criarAba()); return abas.get(nome); },
  };
  return {
    SpreadsheetApp: { getActiveSpreadsheet: () => planilha, flush() {} },
    PropertiesService: {
      getScriptProperties: () => ({ getProperty: nome => (nome === 'API_TOKEN' ? token : null) }),
    },
    Session: { getScriptTimeZone: () => FUSO },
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
 * `celulas(aba)` lê a aba como o Usuário a vê, incluindo colunas que a API não conhece.
 */
function criarApi({ token, abas = {}, colunas }) {
  const servicos = criarServicosGoogle(token, abas, colunas);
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
