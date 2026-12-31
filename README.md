# App de finanças (GitHub Pages + Google Apps Script)

## Arquitetura
```
Navegador (GitHub Pages, /docs)  --POST text/plain-->  Apps Script Web App  -->  Planilha Google
        token no localStorage                          valida API_TOKEN
```
- **Front** (`docs/`): HTML/CSS/JS puro, sem build. Publicado pelo GitHub Pages a partir da pasta `/docs`.
- **API** (`apps-script/Code.gs`): script vinculado à planilha, implantado como Web App.
- **Planilha**: abas `Lancamentos` e `Categorias` (criadas por `setup()`).

### Formato da planilha
| Aba | Colunas |
|---|---|
| Lancamentos | id, data (AAAA-MM-DD), descricao, categoria, tipo (receita/despesa), valor, conta, criadoEm |
| Categorias | nome, tipo, orcamentoMensal |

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

Os testes (`tests/api.test.js`) chamam a API por `doPost`, com uma planilha simulada em memória
(`tests/planilha-simulada.js`), e conferem a resposta e os lançamentos resultantes. A simulação
cobre só os serviços do Google que o `Code.gs` usa; ao usar um método novo, inclua-o nela.

## Próximos passos possíveis
Edição de lançamentos, gráfico por categoria, orçamento vs. realizado, cache offline.
