# Distribuição do dossiê de 69 páginas

## Produto e demonstração

A edição `shared-layout-069-r106` é a base dos novos atendimentos. O pacote contém os campos editáveis, a geometria da revisão 106, as fontes e as camadas de composição. Cada projeto guarda seu catálogo, o estado inicial e os recursos utilizados. As revisões existentes conservam a própria identidade. A base 007 e a edição anterior do Exemplo 4 são de recuperação, por identificador explícito. Uma instalação que precise delas pode montar os pacotes históricos em `DOSSIE_LEGACY_MODELS_DIR`.

O botão **Ver dossiê de exemplo** consulta um PDF único, com acesso autenticado e leitura por intervalos de bytes. A revisão 106 apresenta o caso aprovado. Campos de diagnóstico e fotografia da nova cliente começam vazios, e a assinatura da capa e o monograma são preenchidos a partir da conta. O PDF é opcional para criar, editar ou reabrir atendimentos.

O retrato do encerramento vem do perfil da consultora. Seis artes neutras do exemplo podem ser instaladas separadamente para conservar a apresentação das aberturas. São os leques das páginas 1 e 36 e as imagens das páginas 42, 55, 59 e 62. Copie os seis PNGs de `runtime/layout-art-106` para um volume privado da instalação e configure `DOSSIE_LAYOUT_ART_DIR` nesse diretório. Os nomes e os hashes aceitos estão em `backend/standard_art.py`. Cada novo projeto guarda os recursos utilizados na criação. Sem provisionamento, os espaços correspondentes ficam disponíveis para preenchimento. As bases históricas que usavam extensões de composição também precisam dessas extensões se o operador quiser recriá-las como projetos novos.

## Pasta candidata ao Git

Na raiz de desenvolvimento, execute com Python 3.12. Use uma pasta de destino nova, fora das duas origens.

```powershell
python scripts/prepare-release.py --editor <pasta-do-editor> --destino <nova-pasta-do-produto>
```

A pasta reúne a interface principal, a API, o editor, os dois workers de imagem e PDF, a edição de 69 páginas, as fontes, os croquis e a referência digital das cartelas. O manifesto associa cada caminho copiado ao SHA-256. O script prepara uma cópia local para revisão. O repositório de desenvolvimento segue com suas configurações existentes.

| Destino | Conteúdo |
|---|---|
| Repositório privado de código | Código das três partes, lockfiles, arquivos de configuração exemplificativos, base editável compacta, arquivos técnicos e materiais com uso autorizado. |
| Volume persistente do servidor | SQLite, fotos autorizadas, PDFs gerados, recursos de cada atendimento e artefatos imutáveis. Para o exemplo, uma cópia do PDF verificado. |
| Arquivo local restrito | Modelos históricos, acervo original, backups, fotos reais e estudos de composição. Os recursos de terceiros precisam de autorização conforme o público da instalação. |
| Provisionamento por instalação | Segredos, modelos de IA e visão, dados de voz, catálogos privados opcionais e a política de acesso. |

A pasta de distribuição do editor contém apenas recursos técnicos selecionados. Os modos históricos do editor local e seus arquivos de trabalho ficam na instalação de desenvolvimento. O navegador do atendimento obtém sua base pela API. O demonstrador das 12 cartelas usa o JSON de amostras com atribuição e indicação de origem. Confira as autorizações do PDF de demonstração, das fotografias, dos materiais didáticos e das ilustrações antes de liberar o acesso a terceiros. A geração da pasta candidata é independente dessa liberação.

## Instalação de ensaio

Instale as dependências no diretório candidato. No Windows use Python 3.12, Node e os lockfiles incluídos. Instale o Chromium da versão de Playwright usada pelo editor. Defina o banco, as origens e o diretório do editor no ambiente do processo da API.

```powershell
python -m venv .venv
.venv/Scripts/python -m pip install --require-hashes -r requirements-lock.txt
corepack pnpm install --frozen-lockfile
Push-Location editor
npm ci
npx playwright install chromium
$env:VITE_ATTENDANCE_ONLY = "true"
npm run build
Pop-Location
$env:DOSSIE_EDITOR_ROOT = (Resolve-Path editor).Path
$env:APP_DB = (Join-Path (Get-Location) "runtime/atendimentos.sqlite3")
```

Em terminais separados, inicie a API com `.venv/Scripts/python -m uvicorn backend.app:app --host 127.0.0.1 --port 8000`, a interface com `corepack pnpm run dev --host 127.0.0.1 --port 3000` e o editor estático com `python -m http.server 3020 --bind 127.0.0.1 --directory editor/dist`. Entre pelo aplicativo na porta 3000. A edição em atendimento e a geração de PDF usam as credenciais da conta e os recursos do projeto. Para o processamento em lote de fotos, instale os arquivos listados em `editor/public/photo-models/ORIGEM.txt` antes do build. Os pesos do motor acadêmico e os ambientes de inferência também precisam de provisionamento para demonstrar IA real.

Para habilitar o exemplo, informe o PDF aprovado ao instalador. A verificação usa SHA-256 antes da instalação, conserva arquivos preexistentes e falha se os bytes não corresponderem. Outra opção é apontar `DOSSIE_EXAMPLE_PDF` diretamente para um volume privado já preparado.

Para habilitar a segmentação de fotos, execute `python scripts/provision-photo-models.py --download` na pasta candidata antes do build do editor. Com os três arquivos já disponíveis em outro disco, use `--source <pasta-dos-pesos>`. O instalador verifica os hashes de origem antes de disponibilizar os arquivos. Os testes portáteis da pasta candidata executam com `python -m pytest` no principal e `npm test` dentro de `editor`. A árvore de desenvolvimento conserva as suítes completas, incluindo testes que usam os modelos históricos.

```powershell
.venv/Scripts/python scripts/install-example.py <caminho-do-pdf-final-106>
```

## Publicação para avaliação

Para um host Node, defina também `NITRO_PRESET=node-server` ao executar `pnpm run build`. A entrada de produção é `node .output/server/index.mjs`. O lock Python atual cobre Windows x64 e Python 3.12. Um servidor Linux precisa de um lock com os hashes das rodas da plataforma e de um teste completo de instalação.

1. Revisar o manifesto e as licenças dos recursos, executar os testes e versionar a pasta candidata em um repositório privado. O repositório de desenvolvimento atual tem sincronização com Lovable. A publicação da demonstração exige uma decisão sobre o destino.
2. Usar um host com processos Python e Node, Chromium e volume persistente. Configurar HTTPS com um domínio que encaminhe `/` para a interface, `/editor/` para os arquivos estáticos do editor e `/api/` para o FastAPI, removendo o prefixo no encaminhamento. Definir no build principal `VITE_API_URL=/api` e `VITE_DOSSIE_EDITOR_URL=/editor/`. No build do editor usar `VITE_ATTENDANCE_API_PATH=/api` e `VITE_ATTENDANCE_ONLY=true`. Na API configurar `ALLOWED_ORIGINS`, `COOKIE_SECURE=true`, `APP_DB` e `DOSSIE_EDITOR_ROOT`. A instalação local em Windows e uma implantação em Linux exigem validações distintas, inclusive dos executáveis dos agentes.
3. Criar uma conta fictícia exclusiva do professor, carregar apenas os materiais liberados e testar em outro dispositivo o login, abertura de exemplo, novo atendimento, salvamento, reabertura e PDF. Entregar a URL da aplicação e as credenciais por canal privado.
4. Para o primeiro uso profissional, usar outro banco, outro volume e credenciais independentes. Validar restauração de backup, isolamento entre consultoras e capacidade de renderização antes da entrada de dados reais.
