"""Recursos imutáveis por projeto; nenhum acesso ao acervo privado do editor."""
import hashlib
import io
import json
from pathlib import Path
import re
import warnings
import zipfile

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import Response
from PIL import Image

from . import store, visual_projects as projects

router = APIRouter()
CONTRACT = Path(__file__).with_name('visual-reference-contract.json')
MAX_IMAGE = 20 * 1024 * 1024
MAX_BUNDLE = 256 * 1024 * 1024
ASSET = re.compile(r'[a-f0-9]{64}\.(?:png|jpg|webp)')


def schema(con):
    con.execute('''CREATE TABLE IF NOT EXISTS visual_resources (
        project_id TEXT NOT NULL REFERENCES visual_projects(id), name TEXT NOT NULL,
        sha256 TEXT NOT NULL, mime TEXT NOT NULL, body BLOB NOT NULL,
        created_at TEXT NOT NULL, PRIMARY KEY(project_id,name))''')


def scope(con, sid):
    owner = store.owner()
    projects.owned_session(con, sid, owner)
    return projects.current(con, sid, owner)


def put(con, pid, name, body, mime):
    digest = hashlib.sha256(body).hexdigest()
    previous = con.execute('SELECT sha256 FROM visual_resources WHERE project_id=? AND name=?', (pid, name)).fetchone()
    if previous:
        if previous['sha256'] != digest:
            raise ValueError('Recurso imutável já existe com outro conteúdo.')
        return digest
    total = con.execute('SELECT coalesce(sum(length(body)),0) FROM visual_resources WHERE project_id=?', (pid,)).fetchone()[0]
    if total + len(body) > MAX_BUNDLE:
        raise ValueError('Os recursos deste projeto excedem 256 MB.')
    con.execute('INSERT INTO visual_resources VALUES (?,?,?,?,?,?)', (pid, name, digest, mime, body, store.now()))
    return digest


async def limited_body(request, maximum):
    body = bytearray()
    async for chunk in request.stream():
        body.extend(chunk)
        if len(body) > maximum:
            raise HTTPException(413, 'Arquivo excede o limite permitido.')
    return bytes(body)


def inspect_image(body):
    if not body or len(body) > MAX_IMAGE:
        raise ValueError('Imagem inválida ou maior que 20 MB.')
    try:
        with warnings.catch_warnings():
            warnings.simplefilter('error', Image.DecompressionBombWarning)
            with Image.open(io.BytesIO(body)) as image:
                kind = image.format
                width, height = image.size
                if kind not in ('PNG', 'JPEG', 'WEBP') or getattr(image, 'n_frames', 1) != 1 or width * height > 40000000:
                    raise ValueError('Use JPG, PNG ou WebP estático até 40 megapixels.')
                image.verify()
            with Image.open(io.BytesIO(body)) as image:
                image.load()
    except (OSError, SyntaxError, Image.DecompressionBombError, Image.DecompressionBombWarning):
        raise ValueError('Os bytes não representam uma imagem válida.') from None
    extension, mime = {'PNG': ('png', 'image/png'), 'JPEG': ('jpg', 'image/jpeg'), 'WEBP': ('webp', 'image/webp')}[kind]
    return {'filename': hashlib.sha256(body).hexdigest() + '.' + extension, 'mime': mime, 'width': width, 'height': height}


@router.post('/sessions/{sid}/visual-project/assets', status_code=201)
async def upload(sid: str, request: Request):
    with projects.connect() as con:
        schema(con)
        row = scope(con, sid)
        pid = row['id']
    body = await limited_body(request, MAX_IMAGE)
    info = inspect_image(body)
    with projects.connect() as con:
        schema(con)
        con.execute('BEGIN IMMEDIATE')
        if scope(con, sid)['id'] != pid:
            raise HTTPException(409, 'Projeto alterado durante o envio.')
        put(con, pid, info['filename'], body, info['mime'])
    return info


@router.post('/sessions/{sid}/visual-project/resources/reference', status_code=201)
async def reference(sid: str, request: Request, authorized: bool = False):
    # O pacote conhecido pode conter imagens da referência profissional: consentimento
    # explícito por projeto, nunca copiar automaticamente de outro atendimento.
    if not authorized:
        raise ValueError('Confirme a autorização de uso dos recursos de referência neste atendimento.')
    with projects.connect() as con:
        schema(con)
        row = scope(con, sid)
        if projects.response(con,row)['project'].get('visual_model'):
            raise ValueError('Este projeto usa recursos filtrados do modelo aprovado. O acervo histórico não pode ser reintroduzido.')
        pid = row['id']
    body = await limited_body(request, MAX_BUNDLE)
    contract = json.loads(CONTRACT.read_text(encoding='utf-8'))
    prepared = []
    try:
        with zipfile.ZipFile(io.BytesIO(body)) as archive:
            infos = archive.infolist()
            if len(infos) > 4000 or len({i.filename for i in infos}) != len(infos) or sum(i.file_size for i in infos) > MAX_BUNDLE:
                raise ValueError('Pacote muito grande ou com entradas duplicadas.')
            for item in infos:
                expected = contract['files'].get(item.filename)
                if expected is None or item.is_dir() or item.flag_bits & 1:
                    raise ValueError('Recurso desconhecido no pacote de referência.')
                data = archive.read(item)
                if hashlib.sha256(data).hexdigest() != expected['sha256']:
                    raise ValueError('Recurso não corresponde à referência instalada: ' + item.filename)
                prepared.append((item.filename, data, expected['mime']))
    except zipfile.BadZipFile:
        raise ValueError('Pacote ZIP inválido.') from None
    if {r[0] for r in prepared} != set(contract['files']):
        raise ValueError('Pacote de referência incompleto.')
    with projects.connect() as con:
        schema(con)
        con.execute('BEGIN IMMEDIATE')
        if scope(con, sid)['id'] != pid:
            raise HTTPException(409, 'Projeto alterado durante o envio.')
        for name, data, mime in prepared:
            put(con, pid, name, data, mime)
    return {'reference': contract['source'], 'files': len(prepared), 'authorized': True}


@router.get('/sessions/{sid}/visual-project/resources')
def list_resources(sid: str):
    with projects.connect() as con:
        schema(con)
        row = scope(con, sid)
        return {'resources': [dict(r) for r in con.execute('SELECT name,sha256,mime,length(body) AS bytes FROM visual_resources WHERE project_id=? ORDER BY name', (row['id'],))]}


@router.get('/sessions/{sid}/visual-project/resources/{name:path}')
def read_resource(sid: str, name: str):
    with projects.connect() as con:
        schema(con)
        row = scope(con, sid)
        resource = con.execute('SELECT * FROM visual_resources WHERE project_id=? AND name=?', (row['id'], name)).fetchone()
        if not resource:
            raise HTTPException(404, 'Recurso não encontrado.')
        return Response(resource['body'], media_type=resource['mime'], headers={'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'"})
