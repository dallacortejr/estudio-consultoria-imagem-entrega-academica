# Demonstração acadêmica no Render

O serviço usa o plano Free, uma URL `onrender.com` e uma cópia isolada do caso fictício de Maria Eduarda. O endereço permanece dentro da conta de hospedagem enquanto o serviço existir. Após inatividade, o Render reinicia o serviço e a primeira visita pode demorar. A cópia inicial volta com Ayana e o dossiê de 69 páginas. Alterações feitas por visitantes duram até o próximo reinício.

## Preparação do deploy

1. No Render, conecte o GitHub com acesso somente a `dallacortejr/estudio-consultoria-imagem-academico`. Use o Blueprint `render.yaml` e confirme o plano Free.
2. Durante a compilação, entregue ao Render uma URL HTTPS temporária e restrita para a cópia fictícia. O pacote isolado contém a revisão 106 e somente o hash da senha dessa conta. Os documentos importados e as sessões autenticadas foram excluídos. O arquivo é um insumo da hospedagem. A entrega no AVA usa o PDF separado.
3. Configure `DEMO_SEED_URL` e `DEMO_SEED_SHA256` no Render. A compilação verifica a soma de verificação e inclui a cópia na imagem privada. Depois que o deploy estiver ativo, a origem temporária pode ser desligada. O serviço restaura o caso a partir da própria imagem. Uma nova compilação sem cache requer uma nova URL para a cópia.
4. Depois do deploy, confira o status em `/api/health`, o login da Ayana, a ficha de Maria Eduarda, o editor da revisão 106 e **Ver dossiê de exemplo**. Repita a conferência depois de suspender e reiniciar a instância. Mantenha a senha fora do README e da URL.

A aplicação valida o hash do SQLite compactado e do PDF. O editor visual e a leitura do PDF aprovado são caminhos separados. A demonstração gratuita oferece o PDF da revisão 106 e desativa o processamento de novas prévias e PDFs no servidor.
