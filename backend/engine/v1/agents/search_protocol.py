"""Contrato delimitado para a saída do pesquisador, sem executar ferramentas.

Entrada exclusiva: mensagem retornada pelo provedor na chamada do pesquisador.
Não percorrer documentos, observações, mensagens de usuário ou resultados RAG.
Uma recuperação textual é permitida antes da primeira busca; a execução real
continua no CrewAI e conserva a ferramenta de leitura já autorizada.
"""
import json

CANONICAL='buscar_referencias'
ALIASES={CANONICAL:CANONICAL,'buscar_referências':CANONICAL}

def validated_call(name,arguments,available):
    if not isinstance(name,str) or name not in ALIASES:
        raise ValueError('Nome de ferramenta não permitido no contrato de busca.')
    if CANONICAL not in available:
        raise ValueError('Ferramenta de busca não disponibilizada nesta chamada.')
    if isinstance(arguments,str):
        try:arguments=json.loads(arguments)
        except (ValueError,TypeError) as exc:raise ValueError('Argumentos da busca não são JSON válido.') from exc
    if not isinstance(arguments,dict) or set(arguments)!={'consulta'}:
        raise ValueError('Busca aceita somente o argumento consulta.')
    query=arguments['consulta']
    if not isinstance(query,str) or not 3<=len(query.strip())<=300:
        raise ValueError('Consulta deve ser texto de 3 a 300 caracteres úteis.')
    return {'function':{'name':CANONICAL,'arguments':{'consulta':query.strip()}}}

def route_search_message(message,available,allow_text_recovery):
    """Retorna chamadas tipadas ou texto final; nunca chama ferramenta nem avalia código."""
    if not isinstance(message,dict) or message.get('role')!='assistant':
        raise ValueError('Resposta do provedor deve ser uma mensagem assistant.')
    native=message.get('tool_calls') or []
    if native:
        if not isinstance(native,list) or len(native)>3:
            raise ValueError('No máximo três chamadas nativas de busca por resposta.')
        calls=[];original_names=[]
        for call in native:
            function=call.get('function') if isinstance(call,dict) else None
            if not isinstance(function,dict):raise ValueError('Chamada nativa sem function válida.')
            original_names.append(function.get('name'))
            calls.append(validated_call(function.get('name'),function.get('arguments'),available))
        return calls,{'route':'native','original_names':original_names,'text_recovered':False}
    content=message.get('content') or ''
    if not isinstance(content,str):raise ValueError('Conteúdo do provedor deve ser texto.')
    try:value=json.loads(content)
    except ValueError:return [],{'route':'final_text','text_recovered':False}
    if not isinstance(value,dict) or not ({'name','parameters'} & set(value)):
        return [],{'route':'final_text','text_recovered':False}
    if set(value)!={'name','parameters'}:
        raise ValueError('Formato textual de chamada deve conter apenas name e parameters.')
    if not allow_text_recovery:
        raise ValueError('Recuperação textual indisponível: busca já executada ou limite de uma recuperação atingido.')
    call=validated_call(value['name'],value['parameters'],available)
    return [call],{'route':'validated_text_call','original_names':[value['name']],
                  'text_recovered':True,'warning':'Formato textual recuperado pelo adaptador, não chamada nativa do provedor.'}
