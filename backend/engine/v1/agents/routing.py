"""Roteamento bibliográfico explícito. Não infere características de clientes."""
import re,unicodedata
def norm(t):
    t=''.join(c for c in unicodedata.normalize('NFKD',str(t).lower()) if not unicodedata.combining(c))
    return ' '.join(re.sub(r'[*_`]', '',t).split())
def profile(question):
    q=norm(question);topics=[]
    def add(name,files,heading=None):
        topics.append({'topic':name,'files':files,'heading':heading})
    male=bool(re.search(r'masculin\w*|\bhomem\b|\bhomens\b',q))
    body=bool(re.search(r'tipolog|biotip|silhuet|corpor|\bcorpo\b|ombro|torax|cintura|quadril',q))
    if male and (body or ('proporc' in q and 'rosto' not in q)):
        add('corpo_masculino',['05_tipologia_masculina.md'],'medicao|tipos fisicos')
    color=re.search(r'colorac|profundidade|intensidade|temperatura|\bcartela\b|contraste',q)
    if color and not ('estampa' in q and not re.search(r'contraste pessoal|pele|cabelo|olho|profundidade|intensidade|temperatura',q)):
        add('coloracao',['01_coloracao_pessoal.md'],'tres dimensoes|roteiro do teste' if re.search(r'contraste|profundidade|intensidade|temperatura',q) else None)
    if male and 'rosto' in q and not body:
        add('rosto',['02_visagismo.md'],'proporcoes|partes do rosto')
    return {'topics':topics,'files':sorted({f for t in topics for f in t['files']})}
def section_bonus(p,filename,title):
    bonus=0
    for topic in p['topics']:
        if filename in topic['files'] and topic['heading'] and re.search(topic['heading'],norm(title)):
            bonus=max(bonus,32)
    return bonus
def coverage(question,sources):
    p=profile(question);missing=[]
    for topic in p['topics']:
        candidates=[s for s in sources if s['fonte'] in topic['files']]
        if not candidates:missing.append(topic['topic']);continue
        if topic['topic']=='corpo_masculino' and not any(re.search(r'medicao|tipos fisicos',norm(s['secao'])) for s in candidates):
            missing.append('proporcoes_corporais')
    q=norm(question)
    if 'contraste' in q and re.search(r'o que e|defin|diferenc|explique',q) and not 'estampa' in q:
        if not any('01_coloracao_pessoal.md'==s['fonte'] and any(x in norm(s['texto']) for x in ['diferenca de tom','distancia entre elas']) for s in sources):
            missing.append('definicao_de_contraste')
    return {'passed':not missing,'missing':missing,'topics':p['topics'],'kind':'cobertura_por_assunto_e_ancoras_textuais; nao validacao profissional'}

