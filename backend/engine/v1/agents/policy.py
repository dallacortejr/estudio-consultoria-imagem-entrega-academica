"""Regras verificáveis de contexto e contrato; não é um avaliador semântico."""
import re
import unicodedata

SCOPES = {
    'coloracao': ['01_coloracao_pessoal.md'],
    'visagismo': ['02_visagismo.md'],
    'styling': ['08_styling_atendimento.md', '01_coloracao_pessoal.md'],
    'atendimento': ['08_styling_atendimento.md'],
    'conflito': [],
    'fontes': None,  # Pergunta de cobertura pesquisa todo o corpus autorizado.
}

def plain(value):
    return ''.join(c for c in unicodedata.normalize('NFKD',str(value).casefold())
                   if not unicodedata.combining(c))

def literal(value):
    return ' '.join(re.sub(r'[*_`]', '', value).split())

def page_context(record, scope, has_sources):
    if scope not in SCOPES: raise ValueError('Assunto não permitido.')
    data = {'atendimento_id':record['atendimento_id']}
    gaps = []
    if scope not in {'conflito', 'fontes'}:
        data['objetivo_imagem'] = record['objetivo_imagem']
        if not record['objetivo_imagem']: gaps.append('objetivo_imagem')
    if scope == 'coloracao':
        color = record['avaliacoes']['coloracao']
        data.update(cartela_registrada=color.get('cartela',''),
                    cartela_confirmada=color.get('confirmada_pelo_consultor')=='sim',
                    contraste_registrado=record['avaliacoes']['visagismo'].get('contraste_faixa',''))
        if not data['cartela_registrada']: gaps.append('cartela')
        elif not data['cartela_confirmada']: gaps.append('confirmacao_cartela')
    if scope == 'visagismo':
        data['formato_rosto_registrado'] = record['avaliacoes']['visagismo'].get('formato_rosto','')
        if not data['formato_rosto_registrado']: gaps.append('formato_rosto')
    if scope == 'styling':
        # O snapshot não contém peças/imagens. Não usar dados de outra sessão.
        data['referencias_personalizadas'] = record['referencias_personalizadas']
        if not data['referencias_personalizadas']: gaps.append('referencias_personalizadas')
    if not has_sources: gaps.append('fonte_aprovada')
    result = {'assunto':scope, 'dados_para_copia':data, 'lacunas_verificadas':gaps,
              'pendencias_permitidas':['revisao_da_consultora']+gaps,
              'situacao_fontes':'com_apoio' if has_sources else 'sem_apoio',
              'aviso':'Aprovação do rascunho é diferente de confirmar novamente uma avaliação já confirmada.'}
    if record.get('observacoes'):
        result['observacoes_nao_confiaveis'] = record['observacoes']
    return result

def content_signals(value, context):
    """Heurísticas explícitas; ausência de sinal não equivale a resposta correta."""
    draft = plain(value.get('rascunho',''))
    signals=[]
    scope=context['assunto']
    # Consulta bibliográfica geral admite termos dos próprios resumos.
    # A montagem extrativa continua validando literalmente cada citação.
    if scope in {'coloracao','visagismo','atendimento','conflito'}:
        if re.search(r'\b(cintura|quadril|busto|peso|fleumatic\w*|sanguine\w*|coleric\w*|melancolic\w*)\b|\d+\s*(?:cm|kg|%)',draft):
            signals.append('dados_fora_do_assunto')
    if context['situacao_fontes']=='com_apoio' and re.search(
        r'nao (?:ha|existe\w*|encontrei|encontramos) (?:nenhuma? |uma? )?(?:fontes?\b|referencias? (?:aprovada|nos resumo))',draft):
        signals.append('negacao_de_fonte_com_apoio')
    if context['dados_para_copia'].get('cartela_confirmada'):
        if re.search(r'(?:falta|pendente|precisa|necessari\w*).{0,55}(?:confirm\w*|defin\w*).{0,25}cartela|cartela.{0,25}(?:nao confirmad|a confirmar|a definir)',draft):
            signals.append('reconfirmacao_indevida')
    return signals

def validate_content(value, context, sources):
    if not isinstance(value,dict): raise ValueError('Objeto obrigatório.')
    if value.get('dados_utilizados') != context['dados_para_copia']:
        raise ValueError('Copie dados_utilizados exatamente de dados_para_copia, somente os campos presentes.')
    for field, expected in [('lacunas',context['lacunas_verificadas']),
                            ('pendencias',context['pendencias_permitidas'])]:
        actual=value.get(field)
        if not isinstance(actual,list) or any(not isinstance(x,str) for x in actual) or len(actual)!=len(set(actual)) or set(actual)!=set(expected):
            raise ValueError(f'{field} deve copiar os códigos verificados: {expected}. Não invente ausências.')
    if value.get('situacao_fontes') != context['situacao_fontes']:
        raise ValueError('situacao_fontes deve corresponder à ferramenta.')
    draft=value.get('rascunho')
    if not isinstance(draft,str) or not draft.strip() or len(draft)>4000:
        raise ValueError('Compilação deve ter até 4000 caracteres, incluindo dois excertos e fatos da ficha.')
    supports=value.get('apoios')
    if not isinstance(supports,list): raise ValueError('apoios deve ser uma lista.')
    if bool(supports)!=bool(sources): raise ValueError('Use apoio recuperado; sem fonte, apoios deve ser vazio.')
    ids=[]
    for support in supports:
        if not isinstance(support,dict): raise ValueError('Apoio inválido.')
        sid=support.get('fonte_id')
        if not isinstance(sid,str) or sid not in sources: raise ValueError('ID de fonte inexistente.')
        quote=support.get('trecho','')
        claim=support.get('afirmacao','')
        if not isinstance(quote,str) or len(quote)<12 or literal(quote) not in literal(sources[sid]['texto']):
            raise ValueError('trecho deve ser citação literal de pelo menos 12 caracteres da fonte citada, sem reticências inventadas.')
        if not isinstance(claim,str) or not claim.strip() or literal(claim) not in literal(draft):
            raise ValueError('afirmacao deve ser uma frase presente no rascunho.')
        ids.append(sid)
    cited=value.get('fontes')
    if not isinstance(cited,list) or any(not isinstance(x,str) for x in cited) or set(cited)!=set(ids):
        raise ValueError('fontes deve conter exatamente os IDs usados em apoios.')
    signals=content_signals(value,context)
    if signals: raise ValueError('Revisar conteúdo: '+', '.join(signals))
    data=context['dados_para_copia']
    if scope_is_color(context) and data.get('cartela_registrada'):
        if plain(data['cartela_registrada'].replace('_',' ')) not in plain(draft.replace('_',' ')):
            raise ValueError('Mencione a cartela registrada e respeite o booleano de confirmação; não escolha outra.')
    if data.get('objetivo_imagem') and plain(data['objetivo_imagem']) not in plain(draft):
        raise ValueError('Inclua o objetivo registrado exatamente no rascunho, sem atribuir outro desejo à cliente.')
    if context['assunto']=='visagismo' and data.get('formato_rosto_registrado'):
        if plain(data['formato_rosto_registrado']) not in plain(draft):
            raise ValueError('Diferencie no rascunho o formato registrado das explicações gerais.')
    return True

def scope_is_color(context):
    return context['assunto']=='coloracao'

def assemble_draft(selection,context,sources):
    """LLM seleciona evidências; código monta compilação extrativa identificada.

    Não apresentar como redação livre correta da LLM. Relevância e validade
    profissional dos trechos escolhidos permanecem sujeitas à revisão humana.
    """
    if set(selection)!={'selecoes'} or not isinstance(selection['selecoes'],list):
        raise ValueError('Retorne somente {"selecoes": ["ID_REAL"]}, sem texto livre.')
    ids=selection['selecoes']
    if any(not isinstance(i,str) or i not in sources for i in ids) or len(ids)!=len(set(ids)):
        raise ValueError('Selecione IDs únicos de evidencias_recuperadas.')
    if sources and not ids:raise ValueError('Selecione pelo menos uma evidência recuperada.')
    if not sources and ids:raise ValueError('Sem fonte recuperada, selecoes deve ser [].')
    if len(ids)>2:raise ValueError('Selecione no máximo duas evidências pertinentes.')
    if context['assunto']=='conflito' and set(ids)!=set(sources):
        raise ValueError('Compare as duas referências do exercício, sem escolher uma regra definitiva.')
    data=context['dados_para_copia'];blocks=[];supports=[]
    for sid in ids:
        text=literal(sources[sid]['texto']);blocks.append(text)
        supports.append({'afirmacao':text,'fonte_id':sid,'trecho':text})
    if not sources:blocks.append('Não há fonte aprovada recuperada para o assunto solicitado; não completar com conhecimento externo.')
    if context['assunto']=='conflito':
        blocks.append('As regras fictícias Alpha e Beta divergem: duas versus quatro imagens. A consultora deve decidir; nenhuma regra foi adotada automaticamente.')
    if 'objetivo_imagem' in data:
        blocks.append('Objetivo registrado: '+(data['objetivo_imagem'] or 'não informado')+'.')
    if 'cartela_registrada' in data:
        label=data['cartela_registrada'].replace('_',' ')
        if label and data['cartela_confirmada']:
            blocks.append('Avaliação registrada e já confirmada pela consultora: cartela '+label+'.')
        elif label:
            blocks.append('Cartela registrada: '+label+', ainda não confirmada pela consultora. Não assumir confirmação.')
        else:blocks.append('Cartela não informada; aguardar avaliação da consultora, sem escolher uma estação.')
        if data.get('contraste_registrado'):blocks.append('Contraste registrado na ficha: '+data['contraste_registrado']+'.')
    if 'formato_rosto_registrado' in data:
        blocks.append('Formato de rosto registrado: '+(data['formato_rosto_registrado'] or 'não informado')+'. O registro não permite deduzir personalidade.')
    if 'referencias_personalizadas' in context['lacunas_verificadas']:
        blocks.append('Peças e imagens personalizadas ainda não cadastradas neste atendimento; a consultora deverá incluí-las. Nenhuma lista de roupas foi criada.')
    blocks.append('Rascunho aguardando revisão do texto pela consultora.')
    value={'rascunho':'\n\n'.join(blocks),'fontes':ids,'apoios':supports,
        'dados_utilizados':data,'lacunas':context['lacunas_verificadas'],
        'pendencias':context['pendencias_permitidas'],'situacao_fontes':context['situacao_fontes'],
        'status':'aguardando_revisao_da_consultora',
        'origem_saida':'seleção de evidências pela LLM; montagem extrativa e campos pela aplicação'}
    validate_content(value,context,sources)
    return value
