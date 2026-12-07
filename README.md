# Estúdio de Consultoria de Imagem

O sistema ajuda a consultora a transformar fichas, fotos, referências e decisões profissionais em um **dossiê de consultoria de imagem pronto para entregar à cliente**. A Copilota auxilia na organização e na conferência das informações. A consultora valida os dados, revisa a composição e aprova o documento final.

## Demonstração para avaliação

O caso demonstrativo reúne **Ayana Valença**, consultora fictícia, e **Maria Eduarda (Duda)**, cliente fictícia. A revisão 106 do dossiê tem 69 páginas e é o exemplo do produto final. Consulte **Ver dossiê de exemplo** na área **Dossiê** quando o PDF estiver provisionado. O PDF para o AVA acompanha a entrega acadêmica.

1. Entre no ambiente de avaliação com a conta informada separadamente.
2. Abra o atendimento da Duda e confira os dados em **Fichas**. Use a Copilota para ver a orientação em um campo.
3. Em **Dossiê**, visualize o trabalho e abra o editor para inspecionar as caixas de texto, fotos e camadas.
4. Abra **Ver dossiê de exemplo** para conhecer o documento entregue à cliente. Para demonstrar a entrada de novos dados, use outro atendimento fictício.

A [demonstração acadêmica](https://estudio-consultoria-imagem-demo.onrender.com/) usa o mesmo endereço no navegador do computador ou do celular. Entre com o e-mail e a senha da conta fictícia de Ayana Valença, enviados separadamente por canal privado. O primeiro acesso após inatividade pode demorar. A instalação local pode ser executada pelas instruções abaixo.

## Desafio CBL

- **Grande ideia.** Aplicar IA e transformação digital à personalização e à eficiência da consultoria de imagem.
- **Pergunta essencial.** Como reduzir o trabalho operacional e apoiar a personalização do atendimento, preservando a análise da consultora?
- **Desafio.** Centralizar registros, consultar dados estruturados e referências, e preparar o dossiê para aprovação humana.

## Arquitetura

```mermaid
flowchart LR
  C[Consultora] --> U[Aplicativo React]
  U --> A[API FastAPI]
  U --> E[Editor visual React e Tiptap]
  E --> A
  A --> S[(SQLite de atendimentos)]
  A --> R[Copilota: fontes, agentes e ML]
  R --> D[(DuckDB de dados acadêmicos fictícios)]
  R --> K[Resumos de metodologia]
  A --> P[Renderização em Chromium]
  P --> F[PDF do dossiê]
```

A interface usa React, TypeScript e TanStack Start. A API usa Python e FastAPI. O editor usa Tiptap, camadas SVG e Chromium para renderizar o PDF. O caminho de IA inclui recuperação de fontes, o classificador de apoio textual e os agentes CrewAI, conforme a configuração da instalação.

## Execução local

No Windows, use Python 3.12 e Node com os gerenciadores indicados. Consulte o [guia de instalação](docs/DISTRIBUICAO_69.md#instalação-de-ensaio) para instalar as dependências com os lockfiles, o Chromium e o editor. A API local usa a porta 8000, o aplicativo usa a 3000 e o editor usa a 3020. Crie uma conta de teste com dados fictícios para explorar a base de 69 páginas em uma instalação vazia.

- [Variáveis de ambiente de exemplo](.env.example)
- [Conjunto de 18 perguntas](evaluation/golden.json)
- [Evidências acadêmicas registradas](docs/EVIDENCIAS-ACADEMICAS.md)
- [Distribuição, PDF de exemplo e hospedagem](docs/DISTRIBUICAO_69.md)

## Testes

Após a instalação do guia, rode `python -m pytest` na raiz. Para incluir os testes de renderização, mantenha `DOSSIE_EDITOR_ROOT` apontando para o editor com Chromium instalado. Na pasta `editor`, execute `npm run build` antes de `npm test`. As suítes usam atendimentos e imagens sintéticos.

## Pasta de trabalho

No cadastro ou em **Meu perfil e assinatura**, a consultora pode autorizar uma pasta em navegador compatível. Novos atendimentos recebem um ZIP restaurável atualizado e o PDF de entrega em arquivo separado. O sistema também mantém o banco da instalação. **Backup e recuperação** fica em **Atendimento** e abre o ZIP como uma cópia para conferência.

## Limitações

A automação depende dos dados disponíveis e das decisões confirmadas. Sugestões de IA precisam de revisão profissional. O classificador de apoio textual já apresentou falsos apoios em testes. O modo de recuperação e os agentes disponíveis dependem da configuração. As métricas de rodadas anteriores descrevem seus próprios conjuntos e ambientes. A demonstração usa dados fictícios.

O repositório distribui o código e os materiais técnicos selecionados. O PDF aprovado e os dados de demonstração são provisionados na instalação. Segredos ficam nas variáveis de ambiente do serviço.
