const { test, describe, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { usarPlanilha, chamarOk, recusa, celulas } = require('./apoio');

beforeEach(() => usarPlanilha({}));

const cadastrar = nome => chamarOk('addAccount', { item: { nome } });
const alterar = item => chamarOk('updateAccount', { item });
const contas = opcoes => chamarOk('accounts', opcoes);
const nomes = opcoes => contas(opcoes).map(c => c.nome);

describe('cadastrar conta', () => {
  test('a conta ganha identificador e aparece na lista', () => {
    const banco = cadastrar(' Banco ');
    const cartao = cadastrar('Cartão de crédito');
    assert.ok(banco.id);
    assert.deepEqual(contas(), [
      { nome: 'Banco', id: banco.id, arquivada: false, saldo: 0 },
      { nome: 'Cartão de crédito', id: cartao.id, arquivada: false, saldo: 0 },
    ]);
  });

  test('recusa item ausente, nome vazio e nome repetido', () => {
    cadastrar('Banco');
    recusa('addAccount', {}, 'item ausente');
    recusa('addAccount', { item: { nome: ' ' } }, 'nome da conta ausente');
    recusa('addAccount', { item: { nome: 'banco ' } }, 'já existe uma conta com esse nome');
    assert.deepEqual(nomes(), ['Banco']);
  });
});

describe('renomear e arquivar conta', () => {
  test('renomear troca só o nome', () => {
    const { id } = cadastrar('Banco');
    cadastrar('Carteira');
    alterar({ id, nome: 'Banco Azul' });
    assert.deepEqual(nomes(), ['Banco Azul', 'Carteira']);
    assert.equal(contas()[0].id, id);
  });

  test('recusa nome de outra conta e id inexistente', () => {
    const { id } = cadastrar('Banco');
    cadastrar('Carteira');
    recusa('updateAccount', { item: { id, nome: 'carteira' } }, 'já existe uma conta com esse nome');
    recusa('updateAccount', { item: { id: 'nao-existe', nome: 'X' } }, 'conta não encontrada');
    recusa('updateAccount', {}, 'item ausente');
    alterar({ id, nome: 'BANCO' });
    assert.deepEqual(nomes(), ['BANCO', 'Carteira']);
  });

  test('arquivada some da lista de escolha e pode ser reativada', () => {
    const { id } = cadastrar('Banco');
    cadastrar('Carteira');
    alterar({ id, arquivada: true });
    assert.deepEqual(nomes(), ['Carteira']);
    assert.deepEqual(nomes({ incluirArquivadas: true }), ['Banco', 'Carteira']);
    alterar({ id, arquivada: false });
    assert.deepEqual(nomes(), ['Banco', 'Carteira']);
  });
});

const compra = { data: '2026-03-10', descricao: 'Compra', tipo: 'despesa', valor: 100 };
const lancar = dados => chamarOk('add', { item: { ...compra, ...dados } });
const listar = () => chamarOk('list');

describe('conta do lançamento', () => {
  test('lançamento exige uma conta da lista, e a recusa não grava nada', () => {
    cadastrar('Banco');
    recusa('add', { item: compra }, 'conta ausente');
    recusa('add', { item: { ...compra, contaId: '' } }, 'conta ausente');
    recusa('add', { item: { ...compra, conta: ' ' } }, 'conta ausente');
    recusa('add', { item: { ...compra, contaId: 'nao-existe' } }, 'conta não encontrada');
    recusa('add', { item: { ...compra, conta: 'Outro banco', categoria: 'Nova' } }, 'conta não encontrada');
    assert.deepEqual(listar(), []);
    assert.deepEqual(nomes(), ['Banco']);
    assert.deepEqual(chamarOk('categories'), []);
  });

  test('a conta pode ser indicada pelo id ou pelo nome', () => {
    const { id } = cadastrar('Banco');
    lancar({ contaId: id });
    lancar({ conta: ' banco' });
    assert.deepEqual(listar().map(l => [l.contaId, l.conta]), [[id, 'Banco'], [id, 'Banco']]);
  });

  test('editar troca ou mantém a conta, mas não a retira', () => {
    const banco = cadastrar('Banco');
    const carteira = cadastrar('Carteira');
    const { id } = lancar({ contaId: banco.id });
    chamarOk('update', { item: { ...compra, id, valor: 90 } });
    assert.equal(listar()[0].contaId, banco.id);
    chamarOk('update', { item: { ...compra, id, contaId: carteira.id } });
    assert.deepEqual([listar()[0].contaId, listar()[0].conta], [carteira.id, 'Carteira']);
    recusa('update', { item: { ...compra, id, contaId: '' } }, 'conta ausente');
    assert.equal(listar()[0].contaId, carteira.id);
  });

  test('renomear a conta atualiza o nome no histórico e na planilha', () => {
    const { id } = cadastrar('Banco');
    cadastrar('Carteira');
    lancar({ contaId: id });
    lancar({ conta: 'Carteira' });
    alterar({ id, nome: 'Banco Azul' });
    assert.deepEqual(listar().map(l => l.conta), ['Banco Azul', 'Carteira']);
    const [cabecalho, ...linhas] = celulas('Lancamentos');
    assert.deepEqual(linhas.map(l => l[cabecalho.indexOf('conta')]), ['Banco Azul', 'Carteira']);
  });

  test('conta arquivada não recebe lançamento novo, mas o antigo ainda pode ser editado', () => {
    const { id } = cadastrar('Banco');
    const lancamento = lancar({ contaId: id });
    alterar({ id, arquivada: true });
    recusa('add', { item: { ...compra, contaId: id } }, 'conta arquivada');
    chamarOk('update', { item: { ...lancamento, valor: 90 } });
    assert.deepEqual(listar().map(l => [l.conta, l.valor]), [['Banco', 90]]);
  });
});

describe('migrar planilha sem contas cadastradas', () => {
  const TX = ['id', 'data', 'descricao', 'categoria', 'tipo', 'valor', 'conta', 'criadoEm', 'categoriaId'];
  const CAT = ['nome', 'tipo', 'orcamentoMensal', 'id', 'arquivada'];
  const CONTA = ['nome', 'id', 'arquivada'];
  const criadoEm = '2026-03-01T12:00:00.000Z';
  const anterior = () => ({
    Lancamentos: [
      [...TX, 'minha coluna'],
      ['a', '2026-03-01', 'Feira', 'Mercado', 'despesa', 80, 'Banco', criadoEm, 'cat-1', 'nota 1'],
      ['b', '2026-03-02', 'Padaria', 'Mercado', 'despesa', 20, 'banco ', criadoEm, 'cat-1', ''],
      ['c', '2026-03-03', 'Café', 'Mercado', 'despesa', 5, 'Carteira', criadoEm, 'cat-1', 'nota 3'],
      ['d', '2026-03-04', 'Avulso', '', 'despesa', 3, '', criadoEm, '', ''],
    ],
    Categorias: [CAT, ['Mercado', 'despesa', '', 'cat-1', false]],
  });
  const coluna = titulo => {
    const [cabecalho, ...linhas] = celulas('Lancamentos');
    return linhas.map(l => l[cabecalho.indexOf(titulo)]);
  };

  test('cadastra as contas usadas e liga cada lançamento à sua, sem perder dados', () => {
    usarPlanilha(anterior());
    const id = Object.fromEntries(contas().map(c => [c.nome, c.id]));
    assert.deepEqual(Object.keys(id), ['Banco', 'Carteira']);
    assert.deepEqual(listar().map(l => [l.id, l.descricao, l.valor, l.categoriaId, l.conta, l.contaId]), [
      ['a', 'Feira', 80, 'cat-1', 'Banco', id.Banco],
      ['b', 'Padaria', 20, 'cat-1', 'Banco', id.Banco],
      ['c', 'Café', 5, 'cat-1', 'Carteira', id.Carteira],
      ['d', 'Avulso', 3, '', '', ''],
    ]);
    assert.deepEqual(coluna('minha coluna'), ['nota 1', '', 'nota 3', '']);
  });

  test('migra também o formato mais antigo, sem categoriaId', () => {
    const semId = anterior();
    semId.Lancamentos = semId.Lancamentos.map(l => l.toSpliced(8, 1));
    usarPlanilha(semId);
    assert.deepEqual(listar().map(l => [l.categoria, l.conta]),
      [['Mercado', 'Banco'], ['Mercado', 'Banco'], ['Mercado', 'Carteira'], ['', '']]);
    assert.deepEqual(coluna('minha coluna'), ['nota 1', '', 'nota 3', '']);
  });

  test('funciona quando as colunas vazias foram apagadas da planilha', () => {
    usarPlanilha({ ...anterior(), Lancamentos: anterior().Lancamentos.map(l => l.slice(0, 9)) }, { Lancamentos: 9 });
    assert.equal(listar().length, 4);
    assert.deepEqual(nomes(), ['Banco', 'Carteira']);
  });

  test('migra uma vez só: novas chamadas não mudam a planilha', () => {
    usarPlanilha(anterior());
    const foto = () => ['Lancamentos', 'Categorias', 'Contas'].map(celulas);
    listar();
    const antes = foto();
    listar();
    contas();
    assert.deepEqual(foto(), antes);
  });

  test('conta e lançamento escritos à mão ganham identificador', () => {
    usarPlanilha({
      Lancamentos: [[...TX, 'contaId'], ['x', '2026-03-05', 'À mão', '', 'despesa', 30, 'carteira', '', '', '']],
      Contas: [CONTA, ['Banco', 'conta-1', false], ['Carteira', '', ''], ['Cópia', 'conta-1', false]],
    });
    const [banco, carteira, copia] = contas();
    assert.equal(banco.id, 'conta-1');
    assert.ok(carteira.id);
    assert.ok(copia.id && copia.id !== 'conta-1');
    assert.equal(listar()[0].contaId, carteira.id);
  });

  test('usa uma aba "Contas" que o Usuário deixou vazia', () => {
    usarPlanilha({ ...anterior(), Contas: [] });
    assert.deepEqual(nomes(), ['Banco', 'Carteira']);
    assert.deepEqual(celulas('Contas')[0].slice(0, 3), CONTA);
  });

  test('aba "Contas" com menos colunas também é recusada com mensagem clara', () => {
    usarPlanilha({ Contas: [['minha lista']] }, { Contas: 1 });
    recusa('list', {}, 'a aba "Contas" já existe com outro conteúdo; renomeie-a na planilha');
  });

  test('não mexe numa aba "Contas" que o Usuário já tinha com outro conteúdo', () => {
    const minhas = [['Conta de luz', 'Vencimento', 'Valor'], ['Enel', 'dia 10', 200]];
    usarPlanilha({ ...anterior(), Contas: minhas });
    recusa('list', {}, 'a aba "Contas" já existe com outro conteúdo; renomeie-a na planilha');
    assert.deepEqual(celulas('Contas').map(l => l.slice(0, 3)), minhas);
    assert.deepEqual(celulas('Lancamentos')[0].slice(0, 10), anterior().Lancamentos[0]);
  });
});

describe('Saldo de cada conta', () => {
  const saldos = () => contas({ incluirArquivadas: true }).map(c => [c.nome, c.saldo]);

  test('soma Receitas e subtrai Despesas de todos os meses', () => {
    cadastrar('Banco');
    cadastrar('Cartão de crédito');
    cadastrar('Carteira');
    lancar({ conta: 'Banco', tipo: 'receita', valor: 5000, data: '2026-02-05' });
    lancar({ conta: 'Banco', valor: 1200.5 });
    lancar({ conta: 'Banco', valor: 99.5, data: '2025-12-31' });
    lancar({ conta: 'Cartão de crédito', valor: 300 });
    assert.deepEqual(saldos(), [['Banco', 3700], ['Cartão de crédito', -300], ['Carteira', 0]]);
  });

  test('centavos não acumulam erro de arredondamento', () => {
    cadastrar('Banco');
    lancar({ conta: 'Banco', valor: 0.1 });
    lancar({ conta: 'Banco', valor: 0.2 });
    assert.deepEqual(saldos(), [['Banco', -0.3]]);
  });

  test('acompanha edição, troca de conta e exclusão', () => {
    const banco = cadastrar('Banco');
    const carteira = cadastrar('Carteira');
    const { id } = lancar({ contaId: banco.id });
    chamarOk('update', { item: { ...compra, id, valor: 40, contaId: carteira.id } });
    assert.deepEqual(saldos(), [['Banco', 0], ['Carteira', -40]]);
    chamarOk('delete', { id });
    assert.deepEqual(saldos(), [['Banco', 0], ['Carteira', 0]]);
  });

  test('arquivar e renomear mantêm o histórico e o saldo', () => {
    const { id } = cadastrar('Banco');
    lancar({ contaId: id });
    const antes = listar();
    alterar({ id, arquivada: true });
    assert.deepEqual(listar(), antes);
    assert.deepEqual(contas({ incluirArquivadas: true }), [{ nome: 'Banco', id, arquivada: true, saldo: -100 }]);
    alterar({ id, nome: 'Banco Azul' });
    assert.deepEqual(saldos(), [['Banco Azul', -100]]);
  });

  test('lançamento inválido na planilha é apontado só na conta dele', () => {
    usarPlanilha({
      Lancamentos: [
        ['id', 'data', 'descricao', 'categoria', 'tipo', 'valor', 'conta', 'criadoEm'],
        ['1', '2026-03-31', 'Mercado', '', 'despesa', 'R$ 150', 'Banco', ''],
        ['2', '2026-03-31', 'Café', '', 'despesa', 5, 'Carteira', ''],
      ],
    });
    assert.deepEqual(contas().map(({ nome, saldo, erro }) => ({ nome, saldo, erro })), [
      { nome: 'Banco', saldo: null, erro: 'lançamento "Mercado" (2026-03-31): valor inválido' },
      { nome: 'Carteira', saldo: -5, erro: undefined },
    ]);
  });
});
