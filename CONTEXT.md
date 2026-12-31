# Finanças pessoais

App pessoal para lançar e acompanhar receitas e despesas, cujos dados ficam numa planilha Google que pertence à própria pessoa.

## Language

### Pessoas e dados

**Usuário**:
A única pessoa que lança e consulta dados numa **Planilha**. Cada usuário tem a sua.
_Avoid_: cliente, conta (conta é outra coisa)

**Planilha**:
A planilha Google de um único **Usuário**, onde ficam todos os seus dados. É a fonte da verdade e pode ser editada fora do app.
_Avoid_: banco de dados, base

### Movimentações

**Lançamento**:
O registro de uma movimentação de dinheiro numa data, com descrição, **Categoria**, tipo, valor e **Conta**.
_Avoid_: transação, registro, gasto (quando se refere a receitas também)

**Receita**:
**Lançamento** que entra dinheiro.
_Avoid_: entrada, ganho

**Despesa**:
**Lançamento** que sai dinheiro.
_Avoid_: saída, gasto

**Conta**:
Onde o dinheiro de um **Lançamento** entra ou sai (ex.: um banco, uma carteira, um cartão de crédito). Vem de uma lista fixa cadastrada pelo **Usuário**.
_Avoid_: carteira (como termo genérico)

**Transferência**:
Movimentação de dinheiro entre duas **Contas** do mesmo **Usuário** (ex.: pagar a fatura). Nunca conta como **Receita** nem como **Despesa**.

### Planejamento

**Categoria**:
Classificação de um **Lançamento**. Cada categoria é de um único tipo: de **Receita** ou de **Despesa**. Pode ter **Subcategorias**, em no máximo dois níveis. Uma categoria arquivada deixa de ser oferecida para novos **Lançamentos**, mas continua no histórico e nos totais, e pode ser reativada.

**Subcategoria**:
**Categoria** que fica dentro de outra (ex.: Mercado dentro de Alimentação). Herda o tipo da categoria-mãe.

**Orçamento**:
Valor que o **Usuário** planeja gastar por mês numa **Categoria** de **Despesa** de primeiro nível, somando suas **Subcategorias**. O mesmo valor vale para todos os meses.
_Avoid_: meta, limite (limite é outra coisa)

**Limite do mês**:
Valor que o **Usuário** preenche como teto para o total de **Despesas** do mês, independente de categoria. Serve para acompanhar a evolução dos gastos ao longo do mês. Não é a soma dos **Orçamentos**.
_Avoid_: orçamento total

**Recorrência**:
Regra mensal ou anual, com data de início e, opcionalmente, de fim (por data final ou por número de parcelas), que gera **Lançamentos** sozinha, inclusive os atrasados, até o fim programado, sendo possível gerar os passados desde o início, e fica como encerrada ao terminar, com valor próprio que o **Usuário** pode editar a qualquer momento (vale dali em diante). Só existe para **Categorias** marcadas pelo **Usuário** como permitindo recorrência, como assinatura e empréstimo.
_Avoid_: lançamento recorrente, conta fixa

### Indicadores

**Resultado do mês**:
Total de **Receitas** menos total de **Despesas** de um mês.
_Avoid_: saldo, balanço

**Saldo**:
Quanto dinheiro há numa **Conta**, segundo os **Lançamentos**.
_Avoid_: resultado

**Orçado vs. realizado**:
Comparação, por **Categoria** e mês, entre o **Orçamento** e a soma das **Despesas**.

## Relationships

- Um **Usuário** tem exatamente uma **Planilha**.
- Um **Lançamento** feito pelo app pertence a uma **Conta**; um escrito na **Planilha** sem conta aparece como "Sem conta" e não entra em nenhum **Saldo**. Um nome de conta novo escrito na **Planilha** cadastra a **Conta**.
- Um **Lançamento** pertence a no máximo uma **Categoria**; sem nenhuma, aparece como "Sem categoria", que não é uma **Categoria** cadastrada.
- Uma **Categoria** de **Despesa** tem no máximo um **Orçamento**.
- O **Limite do mês** é um só por **Usuário** e não é a soma dos **Orçamentos**.
- Uma **Subcategoria** tem exatamente uma categoria-mãe.
- Uma **Recorrência** pertence a uma **Categoria** que a permite.

## Flagged ambiguities

- "Saldo" era usado no app para receitas − despesas do mês. Resolvido: isso é o **Resultado do mês**; **Saldo** fica reservado para uma **Conta**.
