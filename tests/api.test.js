const { test, describe, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { criarApi } = require('./planilha-simulada');

const TOKEN = 'token-de-teste';
const mercado = {
  data: '2026-03-31', descricao: 'Mercado', categoria: 'Alimentação',
  tipo: 'despesa', valor: 150.5, conta: 'Banco',
};
const salario = {
  data: '2026-04-01', descricao: 'Salário', categoria: 'Trabalho',
  tipo: 'receita', valor: 5000, conta: 'Banco',
};

let enviar; // corpo cru, para testar o token
let chamar; // ação já autenticada
beforeEach(() => {
  enviar = criarApi({ token: TOKEN });
  chamar = (action, dados = {}) => enviar({ token: TOKEN, action, ...dados });
  chamarOk('addAccount', { item: { nome: 'Banco' } });
});

function chamarOk(action, dados) {
  const resposta = chamar(action, dados);
  assert.equal(resposta.ok, true, resposta.error);
  return resposta.data;
}

const adicionar = item => chamarOk('add', { item });
const editar = item => chamarOk('update', { item });
const listar = mes => chamarOk('list', { mes });

const resumir = mes => chamarOk('summary', { mes });

const descricoes = lancamentos => lancamentos.map(l => l.descricao);

describe('token', () => {
  const recusado = { ok: false, error: 'unauthorized' };

  test('token errado ou ausente é recusado', () => {
    assert.deepEqual(enviar({ token: 'errado', action: 'list' }), recusado);
    assert.deepEqual(enviar({ action: 'list' }), recusado);
  });

  test('sem API_TOKEN configurado, toda chamada é recusada', () => {
    const semToken = criarApi({ token: null });
    assert.deepEqual(semToken({ token: null, action: 'list' }), recusado);
    assert.deepEqual(semToken({ action: 'list' }), recusado);
  });

  test('chamada com token inválido não altera os lançamentos', () => {
    const { id } = adicionar(mercado);
    const antes = listar();
    enviar({ token: 'errado', action: 'add', item: salario });
    enviar({ token: 'errado', action: 'update', item: { ...salario, id } });
    enviar({ token: 'errado', action: 'delete', id });
    assert.deepEqual(listar(), antes);
  });
});

describe('listar', () => {
  test('planilha vazia não tem lançamentos', () => {
    assert.deepEqual(listar('2026-03'), []);
  });

  test('por mês, traz só os lançamentos daquele mês', () => {
    adicionar(mercado);
    adicionar(salario);
    adicionar({ ...mercado, data: '2025-03-10', descricao: 'Ano anterior' });
    assert.deepEqual(descricoes(listar('2026-03')), ['Mercado']);
    assert.deepEqual(descricoes(listar('2026-04')), ['Salário']);
    assert.deepEqual(listar('2026-05'), []);
  });

  test('sem mês, traz todos os lançamentos', () => {
    adicionar(mercado);
    adicionar(salario);
    assert.deepEqual(descricoes(listar()), ['Mercado', 'Salário']);
  });
});

describe('adicionar', () => {
  test('grava o lançamento com id próprio e data de criação', () => {
    const criado = adicionar(mercado);
    const outro = adicionar(mercado);
    assert.ok(criado.id);
    assert.notEqual(criado.id, outro.id);
    assert.ok(!isNaN(Date.parse(criado.criadoEm)));
    assert.deepEqual(listar()[0], {
      ...mercado, id: criado.id, criadoEm: criado.criadoEm,
      categoriaId: criado.categoriaId, contaId: criado.contaId,
    });
  });

  test('valor enviado como texto pelo formulário é gravado como número', () => {
    adicionar({ ...mercado, valor: '150.50' });
    assert.equal(listar()[0].valor, 150.5);
  });

  for (const [caso, item, erro] of [
    ['sem item', undefined, 'item ausente'],
    ['data fora do formato', { ...mercado, data: '31/03/2026' }, 'data inválida (AAAA-MM-DD)'],
    ['tipo desconhecido', { ...mercado, tipo: 'outro' }, 'tipo deve ser receita ou despesa'],
    ['valor não numérico', { ...mercado, valor: 'abc' }, 'valor inválido'],
    ['valor vazio', { ...mercado, valor: '' }, 'valor inválido'],
    ['valor só com espaços', { ...mercado, valor: '  ' }, 'valor inválido'],
    ['valor null', { ...mercado, valor: null }, 'valor inválido'],
  ]) {
    test(`recusa ${caso} e não grava nada`, () => {
      assert.deepEqual(chamar('add', { item }), { ok: false, error: erro });
      assert.deepEqual(listar(), []);
    });
  }
});

describe('editar', () => {
  test('altera só o lançamento indicado e preserva a data de criação', () => {
    const criado = adicionar(mercado);
    const outro = adicionar(salario);
    const editado = { ...mercado, id: criado.id, data: '2026-04-02', descricao: 'Feira', valor: 80 };

    const resposta = editar({ ...editado, criadoEm: 'adulterado' });

    assert.equal(resposta.id, criado.id);
    assert.equal(resposta.valor, 80);
    assert.deepEqual(listar(), [
      { ...editado, criadoEm: criado.criadoEm, categoriaId: criado.categoriaId, contaId: criado.contaId }, outro,
    ]);
  });

  test('campo não enviado mantém o valor atual', () => {
    const { id } = adicionar(mercado);
    const { conta, ...semConta } = mercado;
    editar({ ...semConta, id, valor: 99 });
    const [lancamento] = listar();
    assert.equal(lancamento.conta, 'Banco');
    assert.equal(lancamento.valor, 99);
  });

  test('permite trocar tipo e categoria', () => {
    const { id } = adicionar(mercado);
    editar({ ...mercado, id, tipo: 'receita', categoria: 'Reembolso' });
    const [lancamento] = listar();
    assert.equal(lancamento.tipo, 'receita');
    assert.equal(lancamento.categoria, 'Reembolso');
  });

  test('recusa id vazio e não altera nada', () => {
    assert.deepEqual(chamar('update', { item: { ...mercado, id: '' } }),
      { ok: false, error: 'id não encontrado' });
    assert.deepEqual(listar(), []);
  });

  for (const valor of ['', '  ', null]) {
    test(`recusa valor ${JSON.stringify(valor)} e não altera nada`, () => {
      const criado = adicionar(mercado);
      assert.deepEqual(chamar('update', { item: { ...criado, valor } }), { ok: false, error: 'valor inválido' });
      assert.deepEqual(listar(), [criado]);
    });
  }

  test('recusa dado inválido ou id inexistente e não altera nada', () => {
    const criado = adicionar(mercado);
    assert.deepEqual(chamar('update', { item: { ...criado, valor: 'abc' } }),
      { ok: false, error: 'valor inválido' });
    assert.deepEqual(chamar('update', { item: { ...salario, id: 'nao-existe' } }),
      { ok: false, error: 'id não encontrado' });
    assert.deepEqual(listar(), [criado]);
  });
});

describe('data que não existe no calendário', () => {
  const recusada = { ok: false, error: 'data inválida (AAAA-MM-DD)' };

  for (const data of ['2026-02-31', '2026-04-31', '2026-13-01', '2026-00-10', '2026-01-00', '2026-02-29', '2100-02-29']) {
    test(`${data} é recusada ao adicionar e ao editar, sem gravar nada`, () => {
      const criado = adicionar(mercado);
      assert.deepEqual(chamar('add', { item: { ...mercado, data } }), recusada);
      assert.deepEqual(chamar('update', { item: { ...criado, data } }), recusada);
      assert.deepEqual(listar(), [criado]);
    });
  }

  test('29 de fevereiro é aceito em ano bissexto', () => {
    const { id } = adicionar({ ...mercado, data: '2028-02-29' });
    editar({ ...mercado, id, data: '2000-02-29' });
    assert.equal(listar()[0].data, '2000-02-29');
  });
});

describe('fusos diferentes na planilha e no script', () => {
  for (const [fusoPlanilha, fusoScript] of [
    ['America/Sao_Paulo', 'America/Los_Angeles'], // script atrás da planilha
    ['America/Sao_Paulo', 'Asia/Tokyo'],
    ['Asia/Tokyo', 'America/Sao_Paulo'],
  ]) {
    test(`planilha em ${fusoPlanilha} e script em ${fusoScript}: a data e o mês não mudam`, () => {
      enviar = criarApi({ token: TOKEN, fusoPlanilha, fusoScript });
      chamarOk('addAccount', { item: { nome: 'Banco' } });
      const { id } = adicionar(salario);
      assert.deepEqual(listar().map(l => l.data), ['2026-04-01']);
      assert.deepEqual(descricoes(listar('2026-04')), ['Salário']);
      assert.deepEqual(listar('2026-03'), []);
      assert.equal(resumir('2026-04').receitas, 5000);

      editar({ ...salario, id, data: '2026-05-01' });
      assert.deepEqual(listar('2026-05').map(l => l.data), ['2026-05-01']);
    });
  }
});

describe('valor zero', () => {
  test('enviado explicitamente, é aceito ao adicionar e ao editar', () => {
    const { id } = adicionar({ ...mercado, valor: 0 });
    adicionar({ ...mercado, valor: '0' });
    assert.deepEqual(listar().map(l => l.valor), [0, 0]);
    editar({ ...mercado, id, valor: 10 });
    editar({ ...mercado, id, valor: 0 });
    assert.equal(listar()[0].valor, 0);
  });
});

describe('excluir', () => {
  test('remove só o lançamento indicado', () => {
    const { id } = adicionar(mercado);
    adicionar(salario);
    assert.deepEqual(chamar('delete', { id }), { ok: true, data: id });
    assert.deepEqual(descricoes(listar()), ['Salário']);
  });

  test('recusa id inexistente e não remove nada', () => {
    adicionar(mercado);
    assert.deepEqual(chamar('delete', { id: 'nao-existe' }), { ok: false, error: 'id não encontrado' });
    assert.deepEqual(descricoes(listar()), ['Mercado']);
  });

  test('recusa id vazio', () => {
    assert.deepEqual(chamar('delete', { id: '' }), { ok: false, error: 'id não encontrado' });
  });
});

describe('resumo do mês', () => {
  test('soma Receitas e Despesas do mês e calcula o Resultado do mês', () => {
    adicionar({ ...salario, data: '2026-03-05' });
    adicionar(mercado);
    adicionar({ ...mercado, valor: 49.5 });
    adicionar(salario);
    adicionar({ ...mercado, data: '2025-03-10' });
    assert.deepEqual(resumir('2026-03'), { receitas: 5000, despesas: 200, resultado: 4800, semCategoria: 0 });
  });

  test('mês sem lançamentos tem tudo zerado', () => {
    adicionar(mercado);
    assert.deepEqual(resumir('2026-05'), { receitas: 0, despesas: 0, resultado: 0, semCategoria: 0 });
  });

  test('Resultado do mês fica negativo quando as Despesas passam das Receitas', () => {
    adicionar(mercado);
    assert.deepEqual(resumir('2026-03'), { receitas: 0, despesas: 150.5, resultado: -150.5, semCategoria: 0 });
  });

  test('centavos não acumulam erro de arredondamento', () => {
    adicionar({ ...mercado, valor: 0.1 });
    adicionar({ ...mercado, valor: 0.2 });
    assert.deepEqual(resumir('2026-03'), { receitas: 0, despesas: 0.3, resultado: -0.3, semCategoria: 0 });
  });

  test('conta os lançamentos do mês sem categoria, que continuam nos totais', () => {
    adicionar(mercado);
    adicionar({ ...mercado, categoria: '', valor: 10 });
    adicionar({ ...mercado, categoria: '', valor: 20 });
    adicionar({ ...mercado, categoria: '', data: '2026-04-01' });
    const { semCategoria, despesas } = resumir('2026-03');
    assert.equal(semCategoria, 2);
    assert.equal(despesas, 180.5);
  });

  test('acompanha edição e exclusão de lançamentos', () => {
    const { id } = adicionar(mercado);
    editar({ ...mercado, id, valor: 80 });
    assert.equal(resumir('2026-03').despesas, 80);
    chamarOk('delete', { id });
    assert.equal(resumir('2026-03').despesas, 0);
  });

  test('mês ausente ou fora do formato é recusado', () => {
    for (const mes of [undefined, '', '2026-13', '03/2026']) {
      assert.deepEqual(chamar('summary', { mes }), { ok: false, error: 'mês inválido (AAAA-MM)' });
    }
  });

  for (const [caso, data, valor, erro] of [
    ['valor não numérico', '2026-03-31', 'R$ 150', 'valor inválido'],
    ['valor vazio', '2026-03-31', '', 'valor inválido'],
    ['data inexistente', '2026-02-31', 150, 'data inválida (AAAA-MM-DD)'],
  ]) {
    test(`${caso} na planilha é apontado, em vez de somar errado`, () => {
      const api = criarApi({
        token: TOKEN,
        abas: {
          Lancamentos: [
            ['id', 'data', 'descricao', 'categoria', 'tipo', 'valor', 'conta', 'criadoEm'],
            ['1', data, 'Mercado', 'Alimentação', 'despesa', valor, 'Banco', ''],
          ],
        },
      });
      assert.deepEqual(api({ token: TOKEN, action: 'summary', mes: data.slice(0, 7) }),
        { ok: false, error: `lançamento "Mercado" (${data}): ${erro}` });
    });
  }
});

test('ação desconhecida é recusada', () => {
  assert.deepEqual(chamar('inexistente'), { ok: false, error: 'acao desconhecida' });
});
