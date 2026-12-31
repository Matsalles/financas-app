const { test, describe, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { criarApi } = require('./planilha-simulada');

const TOKEN = 'token-de-teste';

let chamar;
const usarPlanilha = (abas, colunas) => {
  const enviar = criarApi({ token: TOKEN, abas, colunas });
  chamar = (action, dados = {}) => enviar({ token: TOKEN, action, ...dados });
  chamar.celulas = enviar.celulas;
};
beforeEach(() => {
  usarPlanilha({});
  chamarOk('addAccount', { item: { nome: 'Banco' } });
});

function chamarOk(action, dados) {
  const resposta = chamar(action, dados);
  assert.equal(resposta.ok, true, resposta.error);
  return resposta.data;
}
const recusa = (action, dados, erro) =>
  assert.deepEqual(chamar(action, dados), { ok: false, error: erro });

const cadastrar = (nome, tipo = 'despesa') => chamarOk('addCategory', { item: { nome, tipo } });
const alterar = item => chamarOk('updateCategory', { item });
const categorias = opcoes => chamarOk('categories', opcoes);
const nomes = opcoes => categorias(opcoes).map(c => c.nome);
const lancar = dados => chamarOk('add', {
  item: { data: '2026-03-10', descricao: 'Compra', tipo: 'despesa', valor: 100, conta: 'Banco', ...dados },
});
const resumir = () => chamarOk('summary', { mes: '2026-03' });
const listar = () => chamarOk('list', { mes: '2026-03' });

describe('cadastrar categoria', () => {
  test('a categoria ganha identificador e aparece na lista', () => {
    const criada = cadastrar(' Alimentação ');
    cadastrar('Salário', 'receita');
    assert.ok(criada.id);
    assert.deepEqual(categorias().map(({ nome, tipo, arquivada }) => ({ nome, tipo, arquivada })), [
      { nome: 'Alimentação', tipo: 'despesa', arquivada: false },
      { nome: 'Salário', tipo: 'receita', arquivada: false },
    ]);
    assert.equal(categorias()[0].id, criada.id);
  });

  test('o mesmo nome pode existir em tipos diferentes, mas não no mesmo tipo', () => {
    cadastrar('Outros');
    cadastrar('Outros', 'receita');
    recusa('addCategory', { item: { nome: 'outros', tipo: 'despesa' } }, 'já existe uma categoria com esse nome');
    assert.equal(categorias().length, 2);
  });

  test('recusa nome vazio, nome reservado e tipo desconhecido', () => {
    recusa('addCategory', {}, 'item ausente');
    recusa('addCategory', { item: { nome: ' ', tipo: 'despesa' } }, 'nome da categoria ausente');
    recusa('addCategory', { item: { nome: 'Sem categoria', tipo: 'despesa' } }, '"Sem categoria" é um nome reservado');
    recusa('addCategory', { item: { nome: 'Lazer', tipo: 'x' } }, 'tipo deve ser receita ou despesa');
    assert.deepEqual(categorias(), []);
  });
});

describe('renomear categoria', () => {
  test('o histórico acompanha o nome novo sem mudar valores nem vínculo', () => {
    const { id } = cadastrar('Mercado');
    lancar({ categoriaId: id, valor: 100 });
    lancar({ categoriaId: id, valor: 50 });
    const totais = resumir();
    alterar({ id, nome: 'Supermercado' });
    assert.deepEqual(resumir(), totais);
    lancar({ categoriaId: id, valor: 25 });

    assert.deepEqual(listar().map(l => [l.categoriaId, l.categoria, l.valor]), [
      [id, 'Supermercado', 100], [id, 'Supermercado', 50], [id, 'Supermercado', 25],
    ]);
    assert.deepEqual(nomes(), ['Supermercado']);
  });

  test('a planilha mostra o nome novo ao lado do lançamento', () => {
    const { id } = cadastrar('Mercado');
    lancar({ categoriaId: id });
    lancar({ descricao: 'Avulso' });
    alterar({ id, nome: 'Supermercado' });
    assert.deepEqual(chamar.celulas('Lancamentos').slice(1).map(l => l[3]), ['Supermercado', '']);
  });

  test('recusa nome de outra categoria do mesmo tipo e id inexistente', () => {
    const { id } = cadastrar('Mercado');
    cadastrar('Lazer');
    recusa('updateCategory', { item: { id, nome: 'lazer' } }, 'já existe uma categoria com esse nome');
    recusa('updateCategory', { item: { id: 'nao-existe', nome: 'X' } }, 'categoria não encontrada');
    recusa('updateCategory', {}, 'item ausente');
    alterar({ id, nome: 'MERCADO' });
    assert.deepEqual(nomes(), ['MERCADO', 'Lazer']);
  });
});

describe('arquivar categoria', () => {
  test('some da lista de escolha e o histórico continua igual', () => {
    const { id } = cadastrar('Academia');
    cadastrar('Lazer');
    lancar({ categoriaId: id });
    const antes = [listar(), resumir()];
    alterar({ id, arquivada: true });

    assert.deepEqual(nomes(), ['Lazer']);
    assert.deepEqual(nomes({ incluirArquivadas: true }), ['Academia', 'Lazer']);
    assert.deepEqual([listar(), resumir()], antes);
  });

  test('não recebe lançamento novo, mas o antigo ainda pode ser editado', () => {
    const { id } = cadastrar('Academia');
    const lancamento = lancar({ categoriaId: id });
    alterar({ id, arquivada: true });

    recusa('add', { item: { ...lancamento } }, 'categoria arquivada');
    chamarOk('update', { item: { ...lancamento, valor: 90 } });
    assert.deepEqual(listar().map(l => [l.categoria, l.valor]), [['Academia', 90]]);
  });

  test('pode ser reativada', () => {
    const { id } = cadastrar('Academia');
    alterar({ id, arquivada: true });
    alterar({ id, arquivada: false });
    assert.deepEqual(nomes(), ['Academia']);
  });
});

describe('categoria do lançamento', () => {
  test('lançamento sem categoria é aceito', () => {
    lancar({});
    lancar({ categoriaId: '' });
    lancar({ categoria: 'Sem categoria' });
    assert.deepEqual(listar().map(l => [l.categoriaId, l.categoria]), [['', ''], ['', ''], ['', '']]);
    assert.deepEqual(categorias(), []);
  });

  test('recusa categoria de outro tipo ou inexistente', () => {
    const { id } = cadastrar('Salário', 'receita');
    const item = { data: '2026-03-10', descricao: 'X', tipo: 'despesa', valor: 1, conta: 'Banco' };
    recusa('add', { item: { ...item, categoriaId: id } }, 'a categoria é de outro tipo');
    recusa('add', { item: { ...item, categoriaId: 'nao-existe' } }, 'categoria não encontrada');
    assert.deepEqual(listar(), []);
  });

  test('só com o nome, usa a categoria daquele tipo ou cadastra uma nova', () => {
    const { id } = cadastrar('Mercado');
    lancar({ categoria: 'mercado' });
    lancar({ categoria: 'Farmácia' });
    assert.equal(listar()[0].categoriaId, id);
    assert.deepEqual(nomes(), ['Mercado', 'Farmácia']);
  });

  test('editar troca, retira ou mantém a categoria', () => {
    const mercado = cadastrar('Mercado');
    const lazer = cadastrar('Lazer');
    const { id } = lancar({ categoriaId: mercado.id });
    const base = { id, data: '2026-03-10', tipo: 'despesa', valor: 100 };
    const depois = item => { chamarOk('update', { item: { ...base, ...item } }); return listar()[0].categoria; };

    assert.equal(depois({}), 'Mercado');
    assert.equal(depois({ categoriaId: lazer.id }), 'Lazer');
    assert.equal(depois({ categoria: 'Mercado' }), 'Mercado');
    assert.equal(depois({ categoriaId: '' }), '');
  });

  test('trocar o tipo exige trocar a categoria', () => {
    const { id: categoriaId } = cadastrar('Mercado');
    const { id } = lancar({ categoriaId });
    const item = { id, data: '2026-03-10', tipo: 'receita', valor: 100 };
    recusa('update', { item }, 'a categoria é de outro tipo');
    chamarOk('update', { item: { ...item, categoriaId: '' } });
    assert.equal(listar()[0].tipo, 'receita');
  });
});

describe('migrar planilha no formato antigo', () => {
  const TX = ['id', 'data', 'descricao', 'categoria', 'tipo', 'valor', 'conta', 'criadoEm'];
  const CAT = ['nome', 'tipo', 'orcamentoMensal'];
  const criadoEm = '2026-03-01T12:00:00.000Z';
  const antiga = () => ({
    Lancamentos: [
      [...TX, 'minha coluna'],
      ['a', '2026-03-01', 'Feira', 'Mercado', 'despesa', 80, 'Banco', criadoEm, 'nota 1'],
      ['b', '2026-03-02', 'Pagamento', 'Trabalho', 'receita', 5000, 'Banco', criadoEm, ''],
      ['c', '2026-03-03', 'Padaria', 'mercado ', 'despesa', 20, 'Carteira', criadoEm, 'nota 3'],
      ['d', '2026-03-04', 'Avulso', '', 'despesa', 5, '', criadoEm, ''],
    ],
    Categorias: [[...CAT, 'minha cor'], ['Mercado', 'despesa', 900, 'verde'], ['Lazer', 'despesa', 200, 'azul']],
  });
  beforeEach(() => usarPlanilha(antiga()));

  test('mantém todos os lançamentos e liga cada um à sua categoria', () => {
    assert.deepEqual(resumir(), { receitas: 5000, despesas: 105, resultado: 4895, semCategoria: 1 });
    const lancamentos = listar();
    const id = Object.fromEntries(categorias().map(c => [c.nome, c.id]));
    assert.deepEqual(lancamentos.map(l => [l.id, l.data, l.descricao, l.valor, l.conta, l.criadoEm, l.categoriaId]), [
      ['a', '2026-03-01', 'Feira', 80, 'Banco', criadoEm, id.Mercado],
      ['b', '2026-03-02', 'Pagamento', 5000, 'Banco', criadoEm, id.Trabalho],
      ['c', '2026-03-03', 'Padaria', 20, 'Carteira', criadoEm, id.Mercado],
      ['d', '2026-03-04', 'Avulso', 5, '', criadoEm, ''],
    ]);
  });

  test('mantém as categorias e orçamentos e cadastra as que só existiam nos lançamentos', () => {
    assert.deepEqual(categorias().map(c => [c.nome, c.tipo, c.orcamentoMensal]),
      [['Mercado', 'despesa', 900], ['Lazer', 'despesa', 200], ['Trabalho', 'receita', '']]);
  });

  test('preserva colunas que o Usuário acrescentou', () => {
    listar();
    const coluna = (aba, titulo) => {
      const [cabecalho, ...linhas] = chamar.celulas(aba);
      return linhas.map(l => l[cabecalho.indexOf(titulo)]);
    };
    assert.deepEqual(coluna('Lancamentos', 'minha coluna'), ['nota 1', '', 'nota 3', '']);
    assert.deepEqual(coluna('Categorias', 'minha cor').slice(0, 2), ['verde', 'azul']);
  });

  test('migra uma vez só: novas chamadas não mudam a planilha', () => {
    listar();
    const foto = () => [chamar.celulas('Lancamentos'), chamar.celulas('Categorias')];
    const antes = foto();
    listar();
    categorias();
    assert.deepEqual(foto(), antes);
  });

  test('linha escrita à mão depois da migração também é ligada à categoria', () => {
    usarPlanilha({
      Lancamentos: [[...TX, 'categoriaId'], ['x', '2026-03-05', 'À mão', 'Lazer', 'despesa', 30, '', '', '']],
      Categorias: [[...CAT, 'id', 'arquivada'], ['Lazer', 'despesa', '', 'cat-1', false]],
    });
    assert.equal(listar()[0].categoriaId, 'cat-1');
  });

  test('funciona quando as colunas vazias foram apagadas da planilha', () => {
    usarPlanilha({ Lancamentos: antiga().Lancamentos.map(l => l.slice(0, 8)), Categorias: [CAT] },
      { Lancamentos: 8, Categorias: 3 });
    assert.equal(listar().length, 4);
    assert.deepEqual(nomes(), ['Mercado', 'Trabalho']);
  });

  for (const tipo of ['', 'Despesas']) {
    test(`categoria com tipo "${tipo}" assume o tipo dos lançamentos que a usam`, () => {
      usarPlanilha({ ...antiga(), Categorias: [CAT, ['Mercado', tipo, 900]] });
      assert.deepEqual(categorias().map(c => [c.nome, c.tipo, c.orcamentoMensal]),
        [['Mercado', 'despesa', 900], ['Trabalho', 'receita', '']]);
    });
  }

  test('linha de categoria copiada à mão, com o mesmo id, vira outra categoria', () => {
    usarPlanilha({
      Lancamentos: [[...TX, 'categoriaId'], ['x', '2026-03-05', 'Feira', 'Mercado', 'despesa', 30, '', '', 'cat-1']],
      Categorias: [[...CAT, 'id', 'arquivada'],
        ['Mercado', 'despesa', '', 'cat-1', false], ['Farmácia', 'despesa', '', 'cat-1', false]],
    });
    assert.equal(listar()[0].categoria, 'Mercado');
    const [mercado, farmacia] = categorias();
    assert.equal(mercado.id, 'cat-1');
    assert.ok(farmacia.id && farmacia.id !== 'cat-1');
  });

  test('mudar maiúsculas do cabeçalho não refaz a migração', () => {
    usarPlanilha({ Categorias: [[...CAT, 'ID', 'arquivada'], ['Lazer', 'despesa', '', 'cat-1', true]] });
    assert.deepEqual(categorias({ incluirArquivadas: true }).map(c => [c.id, c.arquivada]), [['cat-1', true]]);
  });
});
