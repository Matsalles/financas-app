# Token digitado no MVP; login Google fica para depois

O acesso à API usa URL do Web App + token guardado em `localStorage`, em vez de login Google. O Web App precisa de acesso "Qualquer pessoa" de qualquer forma, porque o navegador, a partir do GitHub Pages, não envia cookies do Google nem `Authorization` sem um preflight que o Apps Script não responde. Quem tiver URL e token lê e grava a planilha; aceitamos isso para uso pessoal e testadores conhecidos.

O login Google (ID token validado no script, com lista de e-mails permitidos) é a evolução prevista. Exige um Client ID OAuth no Google Cloud Console e adiciona passos ao setup, o que arriscaria o teste de 4 semanas, cujo objetivo é validar o hábito de lançar.
