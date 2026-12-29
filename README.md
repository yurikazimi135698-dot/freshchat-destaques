# Freshchat Destaques - Next Fit

Extensão do Chrome para a equipe de suporte da Next Fit.

- Destaca com cores as conversas do Freshchat, por regras de **última mensagem** e/ou **tempo de espera**.
- Ao lado de **tempoBase** aparece a data de início do cliente (coluna "Desde" do ADM), consultada sozinha em segundo plano. Clique nela para consultar de novo.
- O botão **🔍 Buscar no ADM**, ao lado do campo emailUnidade, abre o painel ADM e cola o email do cliente na Pesquisa geral.
- Aba **AVISOS**: no horário que você escolher, a tela do Freshchat fica coberta com uma cor e abre um popup com a sua mensagem (mais uma notificação do Windows).
- Exporta e importa as configurações num arquivo `.json`.
- Avisa quando sai uma versão nova e se atualiza com 2 cliques.

---

## Instalar (primeira vez, em cada computador)

1. Nesta página do GitHub, clique em **Code > Download ZIP**.
2. Extraia o zip numa pasta **fixa**, que não vai mudar de lugar. Por exemplo: `C:\Extensoes\freshchat-destaques`.
3. No Chrome, abra `chrome://extensions`, ligue o **Modo do desenvolvedor** e clique em **Carregar sem compactação**. Escolha a pasta onde está o `manifest.json`.
4. Para receber as regras de um colega, abra o ícone da extensão e use **⬆ Importar configurações** com o arquivo `.json` que ele exportou.

## Atualizar

Quando sair uma versão nova, o ícone da extensão mostra **NOVO**, e a tela da extensão mostra um aviso verde.

1. Na pasta da extensão, dê **dois cliques em `atualizar.bat`**. Ele baixa a versão nova deste repositório e substitui os arquivos.
2. Clique no ícone da extensão e depois em **♻ Recarregar extensão**.

As regras e configurações continuam salvas. Elas ficam guardadas no Chrome, não na pasta.

> Na primeira vez, o Windows pode mostrar o aviso "O Windows protegeu o computador". Clique em **Mais informações > Executar assim mesmo**.

**Importante:** não remova a extensão em `chrome://extensions` e não mude a pasta de lugar. Isso apaga as configurações. Por garantia, use de vez em quando o **⬇ Exportar configurações**.

---

## Para quem mantém o repositório: publicar uma versão nova

1. Extraia o zip da versão nova numa pasta qualquer, separada da pasta da extensão.
2. No GitHub, abra este repositório, clique em **Add file > Upload files** e arraste **todos os arquivos** da versão nova. Os arquivos com o mesmo nome são substituídos.
3. Clique em **Commit changes**.

Em até 3 horas, a extensão de todo mundo mostra o aviso **NOVO**. Para ver na hora, é só clicar em **🔄 Verificar agora** na tela da extensão.

O arquivo `repo.txt` diz de onde a extensão baixa as atualizações (formato `usuario/repositorio`). Ele já vem configurado neste repositório; não precisa mexer.
