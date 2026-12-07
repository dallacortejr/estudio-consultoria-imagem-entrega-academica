"""Local, attendance-scoped simulation and explicit storage of a matching photo pair."""
from base64 import b64decode, b64encode
from contextlib import closing
from http.client import HTTPConnection, HTTPException as TransportError
from io import BytesIO
import json

from fastapi import APIRouter, HTTPException, Request
from PIL import Image, ImageChops, ImageOps
from starlette.concurrency import run_in_threadpool

from . import standard_layout, visual_projects as projects, visual_resources as resources

router = APIRouter(prefix='/sessions/{sid}/visual-project/eyebrows')
FRAME = (960, 800)
MAX_BODY = 12 * 1024 * 1024


def scope(con, sid):
    row = resources.scope(con, sid)
    project = projects.response(con, row)['project']
    if ((project.get('visual_model') or {}).get('id') not in standard_layout.EXAMPLE_4_FAMILY
            or len(project['pages']) != 69 or project['pages'][15]['locked']):
        raise HTTPException(404, 'A simulação está disponível na página 16 do Exemplo 4.')
    return row['id']


async def read_json(request):
    try:
        data = json.loads(await resources.limited_body(request, MAX_BODY))
        if isinstance(data, dict):
            return data
    except (ValueError, RecursionError):
        pass
    raise ValueError('Dados da comparação inválidos.')


def decode(value, transparent):
    try:
        with Image.open(BytesIO(b64decode(value, validate=True))) as image:
            if image.format != 'PNG' or image.size != FRAME or getattr(image, 'n_frames', 1) != 1:
                raise ValueError()
            if transparent and (image.mode != 'RGBA' or image.getchannel('A').getextrema() != (0, 255)):
                raise ValueError()
            return image.copy()
    except (OSError, TypeError, ValueError, Image.DecompressionBombError) as exc:
        raise ValueError('Prepare uma imagem PNG de rosto com fundo transparente e enquadramento da página 16.') from exc


def png(image):
    buffer = BytesIO()
    image.save(buffer, format='PNG')
    return buffer.getvalue()


def engine_request(connection, method, path, body=None, token=None):
    origin = 'http://127.0.0.1:3046'
    headers = {'Origin': origin, 'Content-Type': 'application/json', 'X-Pilot-Token': token} if token else {}
    connection.request(method, path, body=body, headers=headers)
    with connection.getresponse() as response:
        content = response.read(MAX_BODY + 1)
        if len(content) > MAX_BODY:
            raise ValueError('Resposta do simulador inválida.')
        return response.status, json.loads(content)


def simulate(data, original):
    try:
        with closing(HTTPConnection('127.0.0.1', 3046, timeout=150)) as engine:
            status, info = engine_request(engine, 'GET', '/api/info')
            if status != 200 or not info.get('model_ready') or not info.get('token'):
                raise HTTPException(503, 'A IA local de sobrancelhas está indisponível. Confira o serviço de simulação.')
            payload = {key: data.get(key) for key in ('polygons', 'action', 'strength', 'guidance', 'seed')}
            payload.update(source=b64encode(png(original.convert('RGB'))).decode('ascii'), method='generative')
            status, result = engine_request(engine, 'POST', '/api/preview', json.dumps(payload).encode(), info['token'])
            if status == 422:
                raise HTTPException(422, result.get('error', 'Confira a área de ajuste.'))
            if status != 200:
                raise HTTPException(503, 'A IA local não conseguiu gerar uma prévia. Tente novamente.')
            edited = ImageOps.grayscale(decode(result.get('simulation'), False))
    except (OSError, TransportError, ValueError, AttributeError) as exc:
        raise HTTPException(503, 'Inicie o serviço local de simulação de sobrancelhas e tente novamente.') from exc
    alpha = original.getchannel('A')
    reference = ImageOps.grayscale(original).convert('RGB')
    simulation = edited.convert('RGB')
    for image in (reference, simulation):
        image.putalpha(alpha)
    return {key: b64encode(png(image)).decode('ascii')
            for key, image in [('reference', reference), ('simulation', simulation)]}


@router.post('/preview')
async def preview(sid: str, request: Request):
    with projects.connect() as con:
        scope(con, sid)
    data = await read_json(request)
    original = decode(data.get('source'), True)
    return await run_in_threadpool(simulate, data, original)


@router.post('/assets', status_code=201)
async def save_pair(sid: str, request: Request):
    with projects.connect() as con:
        pid = scope(con, sid)
    data = await read_json(request)
    images = [decode(data.get(key), True) for key in ('reference', 'simulation')]
    if ImageChops.difference(images[0].getchannel('A'), images[1].getchannel('A')).getbbox():
        raise ValueError('O original e a simulação devem usar o mesmo recorte.')
    for image in images:
        red, green, blue, _ = image.split()
        if ImageChops.difference(red, green).getbbox() or ImageChops.difference(red, blue).getbbox():
            raise ValueError('As duas fotos devem estar em monocromático.')
    assets = [(body, resources.inspect_image(body)) for body in map(png, images)]
    with projects.connect() as con:
        resources.schema(con)
        con.execute('BEGIN IMMEDIATE')
        if scope(con, sid) != pid:
            raise HTTPException(409, 'Projeto alterado durante o envio.')
        for body, info in assets:
            resources.put(con, pid, info['filename'], body, info['mime'])
    return {key: info['filename'] for key, (_, info) in zip(('reference', 'simulation'), assets)}
