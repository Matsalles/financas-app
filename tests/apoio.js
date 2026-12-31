/** Atalhos dos testes que chamam a API já autenticada, com uma planilha simulada por teste. */
const assert = require('node:assert/strict');
const { criarApi } = require('./planilha-simulada');

const TOKEN = 'token-de-teste';

let enviar;
const usarPlanilha = (abas, colunas) => { enviar = criarApi({ token: TOKEN, abas, colunas }); };
const chamar = (action, dados = {}) => enviar({ token: TOKEN, action, ...dados });
const celulas = aba => enviar.celulas(aba);

function chamarOk(action, dados) {
  const resposta = chamar(action, dados);
  assert.equal(resposta.ok, true, resposta.error);
  return resposta.data;
}
const recusa = (action, dados, erro) =>
  assert.deepEqual(chamar(action, dados), { ok: false, error: erro });

module.exports = { usarPlanilha, chamarOk, recusa, celulas };
