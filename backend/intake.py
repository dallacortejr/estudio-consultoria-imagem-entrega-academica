"""Fichas respondidas: extração local, revisão humana e criação atômica por conta."""
import hashlib
import io
import json
from datetime import date
import re
import unicodedata
from urllib.parse import quote
from uuid import uuid4

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import Response
from pydantic import Field
from pypdf import PdfReader
from starlette.concurrency import run_in_threadpool

from . import store
from .models import StrictModel
from .guards import check_input

router = APIRouter()
MAX_PDF = 10 * 1024 * 1024
CLIENT_LABELS = {'nome':'Nome completo','nome_preferido':'Como prefere ser chamada(o)',
    'email':'E-mail','whatsapp':'WhatsApp','endereco':'Endereço','estado_civil':'Estado civil',
    'profissao':'Profissão','rg':'RG','cpf':'CPF','data_nascimento':'Data de nascimento',
    'disponibilidade':'Disponibilidade para encontros','pagamento':'Forma de pagamento','parcelas':'Parcelas'}
QUESTION_LABELS = {'objetivo':'Objetivo de imagem (relato da ficha de cores)',
    'cores_atuais':'Cores que usa atualmente','cores_neutras':'Cores neutras favoritas',
    'cores_roupas_acessorios':'Preferência de cores nas roupas ou acessórios',
    'combinacoes_cores':'Facilidade para combinar cores','estampas':'Preferências de estampas',
    'tendencias_cores':'Relação com tendências de cores','cosmeticos_cores':'Cores de cosméticos e cabelo'}
QUESTIONS = {
 'cadastro': [
    ('nome','Nome Completo'),('endereco','Endereço (Rua/nº/complemento/bairro/CEP/Cidade/Estado'),
    ('whatsapp','Whatsapp'),('email','Email'),('estado_civil','Estado civil'),('profissao','Profissão'),
    ('rg','RG'),('cpf','CPF'),('data_nascimento','Data de Nascimento'),
    ('disponibilidade','Quais os melhores dias e horários na sua rotina para os nossos encontros (online e presenciais)'),
    ('pagamento','Forma de pagamento'),('parcelas','Caso seja parcelado, quantas vezes')],
 'cores': [
    ('email','E-mail'),('nome_preferido','Como você gostaria de ser chamada(o)'),
    ('objetivo','Qual o seu objetivo com a consultoria de cores'),
    ('cores_atuais','Você tem cores no seu guarda roupa hoje? Usa? Quais são as cores que você mais usa'),
    ('cores_neutras','Entre as cores neutras, quais as suas favoritas'),
    ('cores_roupas_acessorios','Prefere usar cores nas roupas ou acessórios? Caso ainda não use, como preferiria usar'),
    ('combinacoes_cores','Você costuma combinar cores diferentes entre si? Caso sim, tem facilidade ou acha difícil'),
    ('estampas','E estampas: você gosta e usa? Quais as suas preferidas'),
    ('tendencias_cores','Você leva em conta tendências de cores na hora de adquirir novas peças'),
    ('cosmeticos_cores','(Caso aplique) Para cosméticos de rosto e cabelo, você consegue acertar as cores com facilidade')],
}


def normalized(value):
    text=''.join(c for c in unicodedata.normalize('NFKD',value).lower() if not unicodedata.combining(c))
    return re.sub(r'[^a-z0-9]+',' ',text).strip()


def validate_client(value, require_name=False):
    if not isinstance(value,dict) or set(value)-set(CLIENT_LABELS):
        raise ValueError('Dados de cadastro inválidos.')
    result={}
    for key,text in value.items():
        maximum=1000 if key in ('endereco','disponibilidade') else 254
        if not isinstance(text,str) or len(text)>maximum or any(ord(c)<32 and c not in '\n\t\r' for c in text):
            raise ValueError('Campo de cadastro inválido: '+CLIENT_LABELS[key])
        result[key]=text.strip()
    if require_name and not result.get('nome'):
        raise ValueError('Informe ou confira o nome completo da cliente.')
    if result.get('email') and not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+',result['email']):
        raise ValueError('Confira o e-mail informado.')
    if result.get('data_nascimento'):
        try:
            date.fromisoformat(result['data_nascimento'])
        except ValueError:
            raise ValueError('Confira a data de nascimento (AAAA-MM-DD).') from None
    return result


def date_value(text):
    match=re.search(r'(?<!\d)(\d{1,2})\s*[/\s]\s*(\d{1,2})\s*[/\s]\s*(\d{4})(?!\d)',text)
    if not match:return ''
    try:return date(int(match[3]),int(match[2]),int(match[1])).isoformat()
    except ValueError:return ''


def extract_pdf(body, kind):
    if kind not in QUESTIONS or not body.startswith(b'%PDF-') or len(body)>MAX_PDF:
        raise ValueError('Selecione um PDF válido de cadastro ou de informações de cores, até 10 MB.')
    try:reader=PdfReader(io.BytesIO(body),strict=False)
    except Exception as exc:raise ValueError('Não foi possível abrir este PDF.') from exc
    if reader.is_encrypted or not 1<=len(reader.pages)<=20:
        raise ValueError('Use um PDF sem senha, com até 20 páginas.')
    labels=[(key,normalized(label)) for key,label in QUESTIONS[kind]]
    values=[];warnings=[];found=set();total=0
    for number,page in enumerate(reader.pages,1):
        layout=unicodedata.normalize('NFKC',page.extract_text(extraction_mode='layout') or '')
        total+=len(layout)
        if total>200000:raise ValueError('O PDF contém texto demais para este formulário.')
        lines=[line.strip() for line in layout.splitlines() if line.strip()]
        anchors=[];index=0
        while index<len(lines):
            matched=None
            for size in range(1,4):
                joined=normalized(' '.join(lines[index:index+size]))
                for key,label in labels:
                    if joined==label:
                        matched=(index,index+size,key);break
                if matched:break
            if matched:anchors.append(matched);index=matched[1]
            else:index+=1
        for position,(start,end,key) in enumerate(anchors):
            stop=anchors[position+1][0] if position+1<len(anchors) else len(lines)
            answer=[]
            for line in lines[end:stop]:
                clean=normalized(line)
                if 'http' in line.lower() or clean.startswith(('este conteudo nao foi criado','formularios','google forms')):
                    break
                if clean in ('sua resposta','your answer','dd mm aaaa','dd mm yyyy') or line=='*':continue
                answer.append(line)
            text=' '.join(answer).strip()
            if key in ('pagamento','parcelas'):
                text=''
                warnings.append(f'{CLIENT_LABELS[key]}: opções do formulário não foram interpretadas como escolha. Confira manualmente.')
            if key=='data_nascimento':
                text=date_value(text)
                if not text:
                    # Chrome omits separate date widgets in layout mode; accept only an anchored, isolated triplet.
                    plain=unicodedata.normalize('NFKC',page.extract_text() or '')
                    match=re.search(r'Data de Nascimento\s*\*?\s*(\d{1,2}\s+\d{1,2}\s+\d{4})\s*(?=Quais|$)',plain,re.I)
                    if match:text=date_value(match[1])
            if len(text)>2000:
                text='';warnings.append(f'Campo {key}: resposta extensa; preencha após conferir o PDF.')
            if key in found:
                warnings.append(f'Campo {key} repetido no arquivo. Confira se o PDF contém apenas uma cliente.')
                continue
            found.add(key)
            target='cliente' if key in CLIENT_LABELS else 'questionario'
            values.append({'key':key,'target':target,'label':(CLIENT_LABELS|QUESTION_LABELS)[key],
                           'value':text,'page':number,'question':dict(QUESTIONS[kind])[key]})
    if not found or kind=='cadastro' and 'nome' not in found or kind=='cores' and not ({'objetivo','nome_preferido'} & found):
        raise ValueError('Não reconheci os campos deste formulário. PDF digitalizado ou modelo diferente: use preenchimento manual; OCR não está incluído.')
    missing=[key for key,_ in QUESTIONS[kind] if key not in found]
    if missing:warnings.append('Campos não localizados: '+', '.join((CLIENT_LABELS|QUESTION_LABELS)[key] for key in missing)+'. Permanecem em branco.')
    return {'kind':kind,'pages':len(reader.pages),'fields':values,'warnings':warnings}


def schema(con):
    con.execute('''CREATE TABLE IF NOT EXISTS intake_documents (
        id TEXT NOT NULL, owner TEXT NOT NULL REFERENCES consultants(id), sid TEXT NOT NULL DEFAULT '',
        kind TEXT NOT NULL, filename TEXT NOT NULL, sha256 TEXT NOT NULL,
        body BLOB NOT NULL, parsed TEXT NOT NULL, created_at TEXT NOT NULL,
        PRIMARY KEY(owner,sid,id))''')


class IntakeInput(StrictModel):
    previews: dict[str,str] = Field(default_factory=dict,max_length=2)
    cliente: dict[str,str] = Field(default_factory=dict,max_length=16)
    questionario: dict[str,str] = Field(default_factory=dict,max_length=30)
    modo: str = 'feminino'
    pacote: str = 'pacote_1'
    confirmed: bool = False
    prepare_visual: bool = False
    resolved_conflicts: list[str] = Field(default_factory=list,max_length=16)


@router.post('/intake/preview',status_code=201)
async def preview(request:Request, kind:str, filename:str='formulario.pdf'):
    if kind not in QUESTIONS:raise ValueError('Tipo de formulário inválido.')
    body=bytearray()
    async for chunk in request.stream():
        body.extend(chunk)
        if len(body)>MAX_PDF:raise HTTPException(413,'PDF maior que 10 MB.')
    parsed=await run_in_threadpool(extract_pdf,bytes(body),kind)
    name=filename.replace('\\','/').split('/')[-1].replace('\r','').replace('\n','')[:180]
    ident=str(uuid4());digest=hashlib.sha256(body).hexdigest()
    with store.connect() as con:
        schema(con)
        con.execute('INSERT INTO intake_documents VALUES (?,?,?,?,?,?,?,?,?)',
            (ident,store.owner(),'',kind,name,digest,bytes(body),json.dumps(parsed,ensure_ascii=False),store.now()))
    return {'id':ident,'filename':name,'sha256':digest,**parsed}


@router.post('/intake/attendances',status_code=201)
def create(body:IntakeInput):
    if not body.confirmed:raise ValueError('Confira os dados extraídos antes de criar o atendimento.')
    if set(body.previews)-set(QUESTIONS) or body.modo not in ('feminino','masculino'):
        raise ValueError('Confira o formulário e a modalidade.')
    if any(len(v)>100 for v in body.previews.values()) or any(len(k)>100 for k in body.questionario):
        raise ValueError('Identificador de campo inválido.')
    client=validate_client(body.cliente,require_name=True)
    if any(not isinstance(v,str) or len(v)>2000 for v in body.questionario.values()):
        raise ValueError('Resposta muito extensa.')
    questionario={k:check_input(v) for k,v in body.questionario.items()}
    questionario.setdefault('objetivo','')
    with store.connect() as con:
        schema(con);con.execute('BEGIN IMMEDIATE')
        documents=[];candidates={};origins=[]
        for kind,ident in body.previews.items():
            row=con.execute('SELECT * FROM intake_documents WHERE owner=? AND sid=? AND id=?',(store.owner(),'',ident)).fetchone()
            if not row:raise HTTPException(404,'Formulário não disponível para esta conta ou já utilizado.')
            if row[3]!=kind:raise ValueError('Tipo do formulário divergente.')
            documents.append(row)
            for field in json.loads(row[7])['fields']:
                if field['value']:
                    key=field['target']+'.'+field['key']
                    candidates.setdefault(key,set()).add(field['value'].strip().casefold())
                    origins.append({'document_id':ident,'kind':kind,'page':field['page'],'field':key,'question':field['question']})
        conflicts={key for key,values in candidates.items() if len(values)>1}
        if not conflicts<=set(body.resolved_conflicts):raise ValueError('Resolva as divergências entre os formulários antes de continuar.')
        session=store.new_session('S'+uuid4().hex[:10],'Cliente N'+uuid4().hex[:9].upper(),body.modo,body.pacote,'')
        session.update(cliente=client,questionario=questionario,origens_formularios=origins)
        session['audit']=[{'evento':'cadastro_conferido_pelo_consultor','ator':'consultor','quando':store.now(),'revision':0}]
        con.execute('INSERT INTO sessions VALUES (?,?,?)',(session['id'],json.dumps(session,ensure_ascii=False),store.owner()))
        for row in documents:
            con.execute('UPDATE intake_documents SET sid=? WHERE owner=? AND sid=? AND id=?',(session['id'],store.owner(),'',row[0]))
        if body.prepare_visual:
            import sqlite3
            from . import visual_projects, working_dossier
            con.row_factory = sqlite3.Row
            visual_projects.schema(con)
            working_dossier.open_project(con, session['id'])
    return session


def document_rows(con,sid):
    schema(con)
    return con.execute('SELECT * FROM intake_documents WHERE owner=? AND sid=? ORDER BY kind,id',(store.owner(),sid)).fetchall()


def archive_documents(con,sid):
    entries=[];files={}
    for row in document_rows(con,sid):
        filename='formularios/'+row[0]+'.pdf'
        entries.append({'id':row[0],'kind':row[3],'filename':row[4],'sha256':row[5],'file':filename})
        files[filename]=bytes(row[6])
    return entries,files


def inspect_documents(entries,files):
    if not isinstance(entries,list) or len(entries)>2:raise ValueError('Lista de formulários inválida.')
    result=[];seen=set()
    for entry in entries:
        if not isinstance(entry,dict) or set(entry)!={'id','kind','filename','sha256','file'}:raise ValueError('Formulário inválido.')
        ident=entry['id']
        if not isinstance(ident,str) or not re.fullmatch(r'[a-f0-9-]{36}',ident) or ident in seen or entry['kind'] not in QUESTIONS:
            raise ValueError('Identificação de formulário inválida.')
        seen.add(ident)
        if entry['file']!='formularios/'+ident+'.pdf' or not isinstance(entry['filename'],str) or len(entry['filename'])>180:
            raise ValueError('Caminho de formulário inválido.')
        data=files[entry['file']]
        if hashlib.sha256(data).hexdigest()!=entry['sha256']:raise ValueError('Formulário alterado ou corrompido.')
        parsed=extract_pdf(data,entry['kind'])
        result.append({**entry,'body':data,'parsed':json.dumps(parsed,ensure_ascii=False)})
    return result


def restore_documents(con,sid,documents):
    schema(con)
    for doc in documents:
        con.execute('INSERT INTO intake_documents VALUES (?,?,?,?,?,?,?,?,?)',
            (doc['id'],store.owner(),sid,doc['kind'],doc['filename'],doc['sha256'],doc['body'],doc['parsed'],store.now()))


@router.get('/sessions/{sid}/intake-documents')
def list_documents(sid:str):
    store.get(sid)
    with store.connect() as con:
        return [{'id':r[0],'kind':r[3],'filename':r[4],'sha256':r[5],'pages':json.loads(r[7])['pages']} for r in document_rows(con,sid)]


@router.get('/sessions/{sid}/intake-documents/{ident}')
def download(sid:str,ident:str):
    store.get(sid)
    with store.connect() as con:
        schema(con)
        row=con.execute('SELECT filename,body FROM intake_documents WHERE owner=? AND sid=? AND id=?',(store.owner(),sid,ident)).fetchone()
        if not row:raise HTTPException(404,'Formulário não encontrado.')
    return Response(row[1],media_type='application/pdf',headers={'Content-Disposition':"attachment; filename*=UTF-8''"+quote(row[0]),'Cache-Control':'private, no-store','Content-Security-Policy':"default-src 'none'"})
