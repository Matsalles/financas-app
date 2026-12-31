# App de finanças (GitHub Pages + Google Apps Script)

## Arquitetura
```
Navegador (GitHub Pages, /docs)  --POST text/plain-->  Apps Script Web App  -->  Planilha Google
        token no localStorage                          valida API_TOKEN
```
- **Front** (`docs/`): HTML/CSS/JS puro, sem build. Publicado pelo GitHub Pages a partir da pasta `/docs`.
- **API** (`apps-script/Code.gs`): script vinculado à planilha, implantado como Web App.
- **Planilha**: abas `Lancamentos`, `Categorias` e `Contas` (criadas por `setup()`).

### Formato da planilha
| Aba | Colunas |
|---|---|
| Lancamentos | id, data (AAAA-MM-DD), descricao, categoria, tipo (receita/despesa), valor, conta, criadoEm, categoriaId, contaId |
| Categorias | nome, tipo, orcamentoMensal, id, arquivada |
| Contas | nome, id, arquivada |

O vínculo entre Lançamento e Categoria é o `categoriaId`; o nome em `categoria` é só para leitura.
Para lançar direto na planilha, escreva o nome da categoria e deixe `categoriaId` vazio: a API
completa na próxima chamada e cadastra a categoria se ela não existir. Para trocar a categoria à
mão, mude o nome e apague o `categoriaId`. `arquivada` é VERDADEIRO ou FALSO.
A Conta funciona do mesmo jeito, com `conta` e `contaId`. Pelo app ela é obrigatória; um lançamento
da planilha sem conta é aceito, aparece como "Sem conta" e não entra em nenhum Saldo.
Lançamento com valor vazio ou data que não existe faz o resumo daquele mês e o Saldo
da conta dele mostrarem um erro que o identifica.

### Saldo por conta
O Saldo é a soma das Receitas menos as Despesas da conta em todos os meses, inclusive com data
futura. Não há saldo inicial: o que havia na conta antes do primeiro lançamento não é contado.

### Atualizar uma planilha do formato antigo
Faça uma cópia da planilha, cole o `Code.gs` atual e atualize a implantação. Na primeira chamada (ou
ao rodar `setup`), a API acrescenta as colunas novas, dá um id a cada categoria e conta, cadastra as que só
existiam nos lançamentos e liga tudo. Nomes que só diferem em maiúsculas ou espaços nas pontas viram
a mesma categoria ou conta. Se já houver uma aba `Contas` com outro conteúdo, a API pede para
renomeá-la e não altera nada. Nada é apagado, e colunas suas ao lado são preservadas.

## CORS
O Apps Script não responde a `OPTIONS`, então requisições com preflight falham. Por isso
toda chamada é `POST` com `Content-Type: text/plain` (requisição "simples", sem preflight) e
o JSON vai no corpo. A resposta do Web App inclui `Access-Control-Allow-Origin: *`.

## Segurança
- O repositório e o site são públicos: **nenhum segredo no código**. URL do Web App e token
  são digitados na tela de configurações (⚙) e ficam só no `localStorage` do seu navegador.
- O token fica em *Propriedades do script* (`API_TOKEN`), fora do código.
- O Web App precisa de acesso "Qualquer pessoa"; quem tiver URL + token lê/grava a planilha.
  É adequado para uso pessoal, não é autenticação forte. Troque o token se vazar.
- O front usa `textContent` (não `innerHTML`) para evitar XSS com dados da planilha.

## Setup
1. Crie uma planilha Google. Menu **Extensões > Apps Script**, cole `apps-script/Code.gs`.
2. Execute a função `setup` uma vez (autorize o acesso).
3. **Configurações do projeto > Propriedades do script**: adicione `API_TOKEN` com um valor
   longo e aleatório (ex.: saída de `openssl rand -hex 32`).
4. **Implantar > Nova implantação > Web App**: Executar como *Eu*, Acesso *Qualquer pessoa*.
   Copie a URL `.../exec`. (Ao alterar o código, edite a implantação existente para manter a URL.)
5. No GitHub: **Settings > Pages > Deploy from branch**, branch `main`, pasta `/docs`.
6. Abra o site, clique em ⚙ e informe URL e token.

## Testes
Requer Node.js 20 ou mais novo. Não precisa de `npm install`, planilha real nem conta Google:

```
npm test
```

Os testes (`tests/*.test.js`) chamam a API por `doPost`, com uma planilha simulada em memória
(`tests/planilha-simulada.js`), e conferem a resposta e os lançamentos resultantes. A simulação
cobre só os serviços do Google que o `Code.gs` usa; ao usar um método novo, inclua-o nela.

## Próximos passos possíveis
Gráfico por categoria, orçamento vs. realizado, cache offline.
