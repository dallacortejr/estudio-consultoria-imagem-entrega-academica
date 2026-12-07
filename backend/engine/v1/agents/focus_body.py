"""Projeção literal pontual: preservar medidas e relações corporais, retirar sugestões de peças."""
import copy,re
from routing import profile,norm
from policy import literal
def project_body(question,scope,value,sources):
    topics=profile(question)['topics']
    if scope!='fontes' or len(topics)!=1 or topics[0]['topic']!='corpo_masculino':return value
    selected=[sources[i] for i in value['fontes']]
    chunks=[]
    for source in sorted(selected,key=lambda s:0 if norm(s['secao'])=='medicao' else 1):
        title=norm(source['secao'])
        if title=='medicao':
            chunks.append((source['id'],literal(source['texto'])))
        elif title=='tipos fisicos':
            for line in source['texto'].splitlines():
                m=re.match(r'^\s*\|([^|]+)\|([^|]+)\|',line)
                if not m:continue
                cells=[x.strip() for x in m.groups()]
                if norm(cells[0])=='tipo' or all(re.fullmatch(r'[-: ]+',c) for c in cells):continue
                # Duas primeiras células contíguas, copiadas da fonte; sem paráfrase.
                text=literal(m.group(0).strip().strip('|').strip())
                if text:chunks.append((source['id'],text))
    if not chunks:return value
    result=copy.deepcopy(value)
    result['rascunho']='\n\n'.join([t for _,t in chunks]+['Rascunho aguardando revisão do texto pela consultora.'])
    result['fontes']=list(dict.fromkeys(i for i,_ in chunks))
    result['apoios']=[{'afirmacao':t,'fonte_id':i,'trecho':t} for i,t in chunks]
    result['origem_saida']='seleção de evidências pela LLM; projeção literal das medidas e relações corporais pela aplicação'
    return result

