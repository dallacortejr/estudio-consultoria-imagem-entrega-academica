"""Referências de maquiagem da página 63, reutilizáveis na própria conta."""
from . import standard_layout

from hashlib import sha256
from io import BytesIO

from fastapi import APIRouter, HTTPException, Request
from PIL import Image, ImageOps, PngImagePlugin
from pydantic import BaseModel, ConfigDict, Field

from . import personal_color, store
from . import visual_projects as projects, visual_resources as resources

PAGE = 63
FRAME = 'guia-p63-i001'
VERSION = 1
MAX_LIBRARY = 64 * 1024 * 1024
ROOT = 'https://studioimmagine.com.br'
router = APIRouter(prefix='/sessions/{sid}/visual-project/makeup-chart')
FILES = {
    'primavera-clara': '2026/05/GUIA_DIGITAL_2025_PC-74-75-1024x669.png',
    'primavera-quente': '2025/11/GUIA_DIGITAL_2025_PQ-74-1024x669.png',
    'primavera-brilhante': '2025/11/GUIA_DIGITAL_2025_PB-73-1-1024x669.png',
    'verao-claro': '2025/11/GUIA_DIGITAL_2025_VC-76-1024x669.png',
    'verao-frio': '2025/11/GUIA_DIGITAL_2025_VF-77-1024x669.png',
    'verao-suave': '2025/11/GUIA_DIGITAL_2025_VS-78-1024x669.png',
    'outono-escuro': '2025/12/GUIA_DIGITAL_2025_OE-81-1024x669.png',
    'outono-quente': '2025/12/GUIA_DIGITAL_2025_OQ-80-1024x669.png',
    'outono-suave': '2025/12/GUIA_DIGITAL_2025_OS-79-1024x669.png',
    'inverno-escuro': '2026/05/GUIA_DIGITAL_2025_IE-84-1024x669.png',
    'inverno-frio': '2025/12/GUIA_DIGITAL_2025_IF-83-1024x669.png',
    'inverno-brilhante': '2025/12/GUIA_DIGITAL_2025_IB-84-1024x669.png',
}


class Selection(BaseModel):
    model_config = ConfigDict(extra='forbid')
    palette: str = Field(max_length=40)
    asset: str = Field(pattern=r'^[0-9a-f]{64}\.png$')
    expected_revision: int = Field(ge=1)


def schema(con):
    con.execute('''CREATE TABLE IF NOT EXISTS makeup_chart_library (
        owner TEXT NOT NULL, palette_id TEXT NOT NULL, asset TEXT NOT NULL, body BLOB NOT NULL,
        authorized_at TEXT NOT NULL, PRIMARY KEY(owner, palette_id))''')


def reference(key):
    return {
        'source_url': f'{ROOT}/estacoes-{key}/',
        'image_url': f'{ROOT}/wp-content/uploads/{FILES[key]}',
        'catalog_version': VERSION,
    }


def context(con, sid):
    row, project, confirmed, entry = personal_color.scope(con, sid)
    page = project['pages'][PAGE - 1]
    frame = next((image for image in page['images'] if image['id'] == FRAME and image['sourceId'] == FRAME), None)
    if page['locked'] or not frame:
        raise HTTPException(404, 'Moldura de maquiagem indisponível na página 63.')
    return row, confirmed, entry, frame


def prepare_asset(raw, key):
    resources.inspect_image(raw)
    with Image.open(BytesIO(raw)) as opened:
        icc = opened.info.get('icc_profile')
        image = ImageOps.exif_transpose(opened)
        image = image.convert('RGBA' if 'A' in image.getbands() or 'transparency' in image.info else 'RGB')
    data = reference(key)
    meta = PngImagePlugin.PngInfo()
    for field, value in {'palette_id': key, 'publisher': 'Studio Immagine', 'usage': 'authorized-local-copy', **data}.items():
        meta.add_itxt(field, str(value))
    out = BytesIO()
    image.save(out, format='PNG', pnginfo=meta, icc_profile=icc)
    body = out.getvalue()
    info = resources.inspect_image(body)
    return info['filename'], body


@router.get('')
def options(sid: str):
    with projects.connect() as con:
        row, confirmed, entry, _ = context(con, sid)
        schema(con)
        _, catalog = personal_color.load_catalog(personal_color.CATALOG)
        current = {item['palette_id']: item['asset'] for item in con.execute(
            'SELECT palette_id, asset FROM makeup_chart_library WHERE owner=?', (row['owner'],)
        )}
        sources = [{'id': key, 'name': catalog[key]['name'], 'asset': current.get(key), **reference(key)}
                   for key in FILES]
        active = next((item for item in sources if confirmed and entry and item['id'] == entry['id']), None)
        return {'confirmed': confirmed, 'active': active, 'sources': sources}


@router.post('/library', status_code=201)
async def register(sid: str, palette: str, authorized: bool, request: Request):
    if palette not in FILES:
        raise HTTPException(404, 'Cartela de maquiagem desconhecida.')
    if not authorized:
        raise ValueError('Confirme a autorização de uso do quadro antes de cadastrar.')
    with projects.connect() as con:
        owner = context(con, sid)[0]['owner']
    asset, body = prepare_asset(await resources.limited_body(request, resources.MAX_IMAGE), palette)
    with projects.connect() as con:
        schema(con)
        con.execute('BEGIN IMMEDIATE')
        if context(con, sid)[0]['owner'] != owner:
            raise HTTPException(409, 'A conta mudou durante o cadastro.')
        count = con.execute('''SELECT coalesce(sum(length(body)),0) FROM makeup_chart_library
                               WHERE owner=? AND palette_id<>?''', (owner, palette)).fetchone()[0]
        if count + len(body) > MAX_LIBRARY:
            raise HTTPException(413, 'A biblioteca de maquiagem excede 64 MB.')
        con.execute('''INSERT INTO makeup_chart_library VALUES (?,?,?,?,?)
                       ON CONFLICT(owner,palette_id) DO UPDATE SET
                       asset=excluded.asset, body=excluded.body, authorized_at=excluded.authorized_at''',
                    (owner, palette, asset, body, store.now()))
    return {'palette': palette, 'asset': asset}


@router.post('/apply', status_code=201)
def apply(sid: str, selection: Selection):
    with projects.connect() as con:
        schema(con)
        resources.schema(con)
        con.execute('BEGIN IMMEDIATE')
        row, confirmed, entry, frame = context(con, sid)
        if (not confirmed or not entry or entry['id'] != selection.palette or
                row['revision'] != selection.expected_revision):
            raise HTTPException(409, 'A revisão ou a cartela confirmada mudou. Confira a ficha novamente.')
        if frame['locked'] or frame.get('slot', {}).get('state') in ('unused', 'excluded'):
            raise HTTPException(409, 'A moldura da maquiagem está desativada ou bloqueada.')
        found = con.execute('''SELECT body FROM makeup_chart_library
                               WHERE owner=? AND palette_id=? AND asset=?''',
                            (row['owner'], selection.palette, selection.asset)).fetchone()
        if found is None:
            raise HTTPException(404, 'Quadro autorizado indisponível nesta conta.')
        body = found['body']
        if sha256(body).hexdigest() + '.png' != selection.asset:
            raise ValueError('O quadro autorizado tem conteúdo inválido.')
        resources.put(con, row['id'], selection.asset, body, 'image/png')
    return {'id': selection.palette, 'name': entry['name'], 'asset': selection.asset, **reference(selection.palette)}


def validate_saved(con, row, initial, submitted):
    """A new official association must match both the diagnosis and its project resource."""
    if (submitted.get('visual_model') or {}).get('id') not in standard_layout.EXAMPLE_4_FAMILY:
        return
    frame = next((item for item in submitted['pages'][PAGE-1]['images'] if item['id'] == FRAME), None)
    before = next((item for item in initial['pages'][PAGE-1]['images'] if item['id'] == FRAME), None)
    if not frame or 'makeupPalette' not in frame:
        return
    key = frame['makeupPalette']
    if before and before.get('makeupPalette') == key and before['asset'] == frame['asset']:
        return
    _, _, confirmed, entry = personal_color.scope(con, row['sid'])
    if not confirmed or not entry or entry['id'] != key:
        raise HTTPException(409, 'A cartela de maquiagem diverge da ficha confirmada.')
    schema(con)
    resources.schema(con)
    resource = con.execute('''SELECT 1 FROM visual_resources AS r
                              JOIN makeup_chart_library AS m ON m.asset=r.name
                              WHERE r.project_id=? AND r.name=? AND m.owner=? AND m.palette_id=?''',
                           (row['id'], frame['asset'], row['owner'], key)).fetchone()
    if resource is None:
        raise ValueError('Quadro oficial indisponível na biblioteca ou no atendimento.')
