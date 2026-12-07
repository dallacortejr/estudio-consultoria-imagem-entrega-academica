# Demonstração acadêmica no Render

O serviço usa o plano Free, uma URL `onrender.com` e uma cópia isolada do caso fictício de Maria Eduarda. O endereço permanece dentro da conta de hospedagem enquanto o serviço existir. Após inatividade, o Render reinicia o serviço e a primeira visita pode demorar. A cópia inicial volta com Ayana e o dossiê de 69 páginas. Alterações feitas por visitantes duram até o próximo reinício.

## Preparação do deploy

1. No Render, conecte o GitHub com acesso somente a `dallacortejr/estudio-consultoria-imagem-academico`. Use o Blueprint `render.yaml` e confirme o plano Free.
2. Disponibilize ao serviço o pacote compactado da demonstração, como anexo de uma release privada. O pacote leva somente o caso fictício e o PDF aprovado. Senhas, sessões autenticadas e documentos de entrada não fazem parte do pacote. O arquivo é um insumo da hospedagem. A entrega no AVA usa o PDF separado.
3. Configure os segredos no painel do Render. `DEMO_ASSET_ID` é o ID numérico do anexo, `DEMO_ASSET_TOKEN` tem acesso de leitura ao conteúdo somente desse repositório, `DEMO_SEED_SHA256` identifica o pacote e `DEMO_AYANA_PASSWORD` define a senha fictícia com pelo menos 16 caracteres.
4. Depois do deploy, confira o status em `/api/health`, o login da Ayana, a ficha de Maria Eduarda, o editor da revisão 106 e **Ver dossiê de exemplo**. Repita a conferência depois de suspender e reiniciar a instância. Mantenha a senha fora do README e da URL.

A aplicação valida o hash do SQLite compactado e do PDF. O editor visual e a leitura do PDF são caminhos separados. O desempenho da geração de um novo PDF no plano gratuito precisa ser medido na instância.
