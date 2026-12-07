# Evidências acadêmicas

| Etapa | Evidência no código ou nos resultados |
| --- | --- |
| 1 · Dados e RAG | A interface consulta a API, que usa os [dados acadêmicos fictícios](../academic/data/) com DuckDB e os [resumos de metodologia](../academic/knowledge/). O modo lexical é o padrão de execução. Chroma é opcional. |
| 2 · ML | [Métricas registradas](../backend/engine/v1/evidence/results/ml-metrics.json). O classificador estima o apoio textual entre a referência e o rascunho. A decisão continua com a consultora. |
| 2 · Agentes e monitoramento | O [worker](../backend/agents_worker.py) e a [integração no Copiloto](../backend/copilot_integration.py) conectam a pesquisa de referências à compilação. A área Monitoramento apresenta etapas, duração e tokens quando disponíveis. |
| 2 · Avaliação | O [conjunto inicial](../evaluation/golden.json) tem 18 perguntas. O [comparativo registrado](../backend/engine/v1/evidence/corrections/02-focused-routing/results/comparison.json) e a [checagem pontual](../backend/engine/v1/evidence/corrections/03-punctual-body/results/punctual.json) são evidências de outras rodadas documentadas. |
| Final · Dossiê | A versão demonstrativa usa o modelo de 69 páginas e a entrega em PDF. Na instalação local, foi verificado o login da Ayana, a ficha da Duda, a revisão 106 e a leitura do PDF autenticado. |
| Final · Segurança | A API implementa autenticação, isolamento entre contas e validações de entrada e saída. A anonimização por padrões cobre parte dos dados pessoais. É preciso conferir as evidências de segurança na instalação escolhida para a avaliação. |

Os resultados nas pastas de evidências foram produzidos em demonstrações locais e com dados fictícios. A análise crítica e o vídeo final devem usar a URL validada e identificar as limitações observadas.
