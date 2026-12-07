"""Cartela confirmada, paisagem ilustrativa e moodboard do Exemplo 4."""
from functools import cache
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
import re
from time import monotonic
from typing import Literal
import unicodedata

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import Response
from PIL import Image, ImageColor, ImageDraw, ImageOps, PngImagePlugin
from pydantic import BaseModel, ConfigDict, Field

from . import haircut_references as image_search, standard_layout, store
from . import visual_projects as projects, visual_resources as resources

router = APIRouter()
ROUTE = '/sessions/{sid}/visual-project/personal-color'
CATALOG = Path(__file__).with_name('cartelas-referencia.json')
SIZE = (480, 780)
LANDSCAPE = re.compile(r'\b(?:landscape|seascape|coast(?:al|line)?|beach|dunes?|ocean|lake|seashore|mountains?)\b', re.I)
MOODBOARD = ROUTE + '/moodboard'
MOODBOARD_SLOTS = {
    'guia-p37-i001': ('still life', r'still life|nail polish|cosmetics|shell'),
    'guia-p37-i002': ('architecture', r'architecture|staircase|building'),
    'guia-p37-i003': ('fabric texture', r'fabric|textile|silk|satin'),
    'guia-p37-i004': ('fashion outfit', r'outfit|fashion|jacket|blazer'),
}
MOODBOARD_TONES = {'primavera': 'warm pastel', 'verao': 'cool blue lavender pink',
                   'outono': 'warm earthy', 'inverno': 'cool jewel tones'}
MOODBOARD_SKIP = re.compile(r'\b(?:lego|toy|doll|coloring page|floor plan)\b', re.I)


class ApplyInput(BaseModel):
    model_config = ConfigDict(extra='forbid')
    expected_revision: int = Field(ge=1)
    palette: str = Field(pattern=r'^[a-f0-9]{64}\.png$')


class LandscapeInput(ApplyInput):
    batch: str = Field(min_length=8, max_length=80)
    candidate: str = Field(pattern=r'^[a-f0-9]{64}$')


class MoodboardInput(ApplyInput):
    slot: str
    source: Literal['library', 'search']
    candidate: str = Field(pattern=r'^[a-f0-9]{64}$')
    batch: str | None = Field(default=None, min_length=8, max_length=80)


def normalize(value):
    return ''.join(c for c in unicodedata.normalize('NFKD', str(value or '').lower())
                   if not unicodedata.combining(c)).strip()


@cache
def load_catalog(path):
    """Valida a tabela local uma vez por processo, sem consultar a internet."""
    try:
        data = json.loads(path.read_text(encoding='utf-8'))
        version = data['version']
        source = data['source']
        records = data['palettes']
        if (type(version) is not int or version < 1 or data['color_space'] != 'sRGB'
                or not re.fullmatch(r'[a-f0-9]{64}', source['sha256'])
                or not source['document'] or len(records) != 12):
            raise ValueError()
        items = {}
        for record in records:
            key, name, page, colors = (record[k] for k in ('id', 'name', 'page', 'colors'))
            if (not re.fullmatch(r'(?:primavera|verao|outono|inverno)-[a-z]+', key) or key != catalog_key(name)
                    or key in items or type(page) is not int or page < 1 or not isinstance(colors, list)
                    or len(colors) != 7 or not all(re.fullmatch(r'#[A-F0-9]{6}', rgb) for rgb in colors)):
                raise ValueError()
            items[key] = {
                'id': key, 'name': name, 'page': page, 'colors': tuple(colors), 'version': version,
                'source': f"{source['document']} · p. {page}", 'source_sha256': source['sha256'],
            }
        return version, items
    except (OSError, KeyError, TypeError, ValueError, AttributeError) as exc:
        raise HTTPException(503, 'Tabela local de cartelas ausente ou inválida.') from exc


def catalog_key(name):
    normalized = normalize(name)
    if normalized == 'light summer':
        return 'verao-claro'
    return '-'.join(normalized.split())


@router.get('/personal-color/catalog')
def catalog():
    version, items = load_catalog(CATALOG)
    return {'version': version, 'palettes': [{'id': item['id'], 'name': item['name']} for item in items.values()]}


def scope(con, sid):
    row = resources.scope(con, sid)
    project = projects.response(con, row)['project']
    if (project.get('visual_model', {}).get('id') not in standard_layout.EXAMPLE_4_FAMILY
            or len(project['pages']) != 69 or project['pages'][35]['locked']):
        raise HTTPException(404, 'Cartela ilustrada disponível na página 36 do Exemplo 4.')
    confirmed, item = session_palette(con, sid, row['owner'])
    return row, project, confirmed, item


def session_palette(con, sid, owner):
    ficha = con.execute('SELECT body FROM sessions WHERE id=? AND consultant_id=?', (sid, owner)).fetchone()
    color = json.loads(ficha['body']).get('avaliacao', {}).get('coloracao', {})
    name = color.get('cartela')
    confirmed = bool(name) and normalize(color.get('confirmada_pelo_consultor')) in ('sim', 'true', '1')
    _, items = load_catalog(CATALOG)
    return confirmed, items.get(catalog_key(name))


def png_with_outer_corners(image, side, source):
    width, height = image.size
    mask = Image.new('L', image.size)
    draw = ImageDraw.Draw(mask)
    draw.rounded_rectangle((0, 0, width-1, height-1), radius=24, fill=255)
    draw.rectangle((width//2, 0, width-1, height-1) if side == 'left'
                   else (0, 0, width//2, height-1), fill=255)
    image.putalpha(mask)
    info = PngImagePlugin.PngInfo()
    for key, value in source.items():
        info.add_itxt(key, value)
    output = BytesIO()
    image.save(output, format='PNG', pnginfo=info)
    return output.getvalue()


def render_palette(entry):
    colors = entry['colors']
    image = Image.new('RGB', SIZE)
    draw = ImageDraw.Draw(image)
    for index, color in enumerate(colors):
        draw.rectangle((0, index*SIZE[1]//len(colors), SIZE[0]-1, (index+1)*SIZE[1]//len(colors)-1),
                       fill=color)
    return png_with_outer_corners(image, 'right', {
        'title': entry['name'], 'source': entry['source'], 'palette_id': entry['id'],
        'catalog_version': str(entry['version']), 'source_sha256': entry['source_sha256'],
    })


@cache
def palette_asset(path, key):
    _, items = load_catalog(path)
    entry = items[key]
    body = render_palette(entry)
    return {**entry, 'asset': sha256(body).hexdigest() + '.png'}, body


@router.get(ROUTE)
def options(sid: str):
    with projects.connect() as con:
        _, _, confirmed, item = scope(con, sid)
        return {'confirmed': confirmed, 'supported': item is not None,
                'palette': palette_asset(CATALOG, item['id'])[0] if confirmed and item else None}


def active_palette(con, sid, request=None, *, moodboard_slot=None):
    row, project, confirmed, item = scope(con, sid)
    if moodboard_slot is not None:
        page = project['pages'][36]
        if (moodboard_slot not in MOODBOARD_SLOTS or page['locked'] or not any(
                image['id'] == moodboard_slot and image['sourceId'] == moodboard_slot
                and not image['locked'] and (image.get('slot') or {}).get('role') == 'material_padrao'
                and image['slot']['state'] not in ('unused', 'excluded') for image in page['images'])):
            raise HTTPException(404, 'Moldura do moodboard indisponível na página 37.')
    if not confirmed or not item:
        raise HTTPException(409, 'Confirme na ficha uma das 12 cartelas do catálogo fixo.')
    entry, body = palette_asset(CATALOG, item['id'])
    if request and (request.expected_revision != row['revision'] or request.palette != entry['asset']):
        raise HTTPException(409, 'A revisão ou a cartela mudou. Reabra a página antes de aplicar.')
    return row, entry, body


@router.post(ROUTE+'/apply', status_code=201)
def apply(sid: str, request: ApplyInput):
    with projects.connect() as con:
        resources.schema(con)
        con.execute('BEGIN IMMEDIATE')
        row, entry, body = active_palette(con, sid, request)
        resources.put(con, row['id'], entry['asset'], body, 'image/png')
        return entry


def landscape_distance(image, colors):
    pixels = image.resize((16, 24)).quantize(colors=12).convert('RGB').get_flattened_data()
    return sum(min(sum((a-b)**2 for a,b in zip(pixel, color)) for color in colors)
               for pixel in pixels)


def find_landscapes(entry):
    choices = [ImageColor.getrgb(color) for color in entry['colors']]
    match = lambda record: image_search.describe(record, {}, subject=LANDSCAPE)
    query = {
        'primavera': 'spring flowers green meadow landscape',
        'verao': 'pastel sunset coastal landscape',
        'outono': 'autumn foliage forest landscape',
        'inverno': 'winter sunset snowy mountain landscape',
    }[entry['id'].split('-')[0]]
    found = image_search.fetch_matches(query, match, limit=6)
    if not found:
        found = image_search.fetch_matches('sunset landscape', match, limit=6)
    prepared = []
    for reference, original in found:
        with Image.open(BytesIO(original)) as source:
            image = ImageOps.fit(source.convert('RGB'), SIZE, Image.Resampling.LANCZOS)
        score = landscape_distance(image, choices)
        prepared.append((score, reference, png_with_outer_corners(image, 'left', reference)))
    prepared.sort(key=lambda item: item[0])
    return [(reference, body) for _, reference, body in prepared[:3]]


@router.post(ROUTE+'/landscape/search')
def search(sid: str):
    with projects.connect() as con:
        row, entry, _ = active_palette(con, sid)
        key = row['id'] + ':p36:' + entry['asset']
    return image_search.remember(key, find_landscapes(entry))


@router.post(ROUTE+'/landscape/apply', status_code=201)
def choose(sid: str, request: LandscapeInput):
    with projects.connect() as con:
        resources.schema(con)
        con.execute('BEGIN IMMEDIATE')
        row, entry, _ = active_palette(con, sid, request)
        key = row['id'] + ':p36:' + entry['asset']
        with image_search.batch_lock:
            batch = image_search.batches.get(request.batch)
            if not batch or batch.project != key or batch.expires <= monotonic():
                raise HTTPException(404, 'Busca expirada ou indisponível. Faça uma nova busca.')
            body = batch.assets.get(request.candidate)
        if body is None:
            raise ValueError('Escolha uma paisagem da busca atual.')
        filename = sha256(body).hexdigest() + '.png'
        resources.put(con, row['id'], filename, body, 'image/png')
    return {'asset': filename}


def moodboard_schema(con):
    con.execute('''CREATE TABLE IF NOT EXISTS moodboard_library (
        owner TEXT NOT NULL REFERENCES consultants(id), palette_id TEXT NOT NULL, slot TEXT NOT NULL,
        asset TEXT NOT NULL, title TEXT NOT NULL, body BLOB NOT NULL, created_at TEXT NOT NULL,
        PRIMARY KEY(owner,palette_id,slot,asset))''')


def find_moodboard(entry, slot):
    subject, pattern = MOODBOARD_SLOTS[slot]
    family = entry['id'].split('-')[0]
    condition = re.compile(r'\b(?:' + pattern + r')\b', re.I)

    def match(record):
        result = image_search.describe(record, {}, subject=condition)
        return result if result and not MOODBOARD_SKIP.search(result['title']) else None

    found = image_search.fetch_matches(f'{MOODBOARD_TONES[family]} {subject}', match, limit=6)
    if not found:
        found = image_search.fetch_matches(subject, match, limit=6)
    colors = [ImageColor.getrgb(color) for color in entry['colors']]
    ranked = []
    for reference, body in found:
        with Image.open(BytesIO(body)) as image:
            distance = landscape_distance(image.convert('RGB'), colors)
        prepared = image_search.attach_source(body, reference, transparent=False)
        ranked.append((distance, reference, prepared))
    ranked.sort(key=lambda result: result[0])
    return [(reference, body) for _, reference, body in ranked[:3]]


@router.get(MOODBOARD + '/library')
def moodboard_library(sid: str, slot: str):
    with projects.connect() as con:
        row, entry, _ = active_palette(con, sid, moodboard_slot=slot)
        moodboard_schema(con)
        entries = con.execute('''SELECT asset,title FROM moodboard_library
            WHERE owner=? AND palette_id=? AND slot=? ORDER BY created_at DESC,asset''',
            (row['owner'], entry['id'], slot))
        return {'palette': entry['asset'], 'references': [dict(item) for item in entries]}


@router.post(MOODBOARD + '/library', status_code=201)
async def register_moodboard(sid: str, slot: str, palette: str, title: str, authorized: bool, request: Request):
    if not authorized:
        raise ValueError('Confirme a autorização de reutilização neste catálogo.')
    title = image_search.clean_label(title, 100)
    if not title:
        raise ValueError('Informe um nome para a referência.')
    with projects.connect() as con:
        row, entry, _ = active_palette(con, sid, moodboard_slot=slot)
        if palette != entry['asset']:
            raise HTTPException(409, 'A cartela mudou durante o cadastro.')
    prepared = image_search.normalize_image(await resources.limited_body(request, resources.MAX_IMAGE))
    # Re-encode to remove metadata from the uploaded file before reuse.
    name = sha256(prepared).hexdigest() + '.png'
    with projects.connect() as con:
        moodboard_schema(con)
        con.execute('BEGIN IMMEDIATE')
        current, entry, _ = active_palette(con, sid, moodboard_slot=slot)
        if current['id'] != row['id'] or palette != entry['asset']:
            raise HTTPException(409, 'A cartela ou o projeto mudou durante o cadastro.')
        keys = (current['owner'], entry['id'], slot)
        recorded = con.execute('SELECT title FROM moodboard_library WHERE owner=? AND palette_id=? AND slot=? AND asset=?', (*keys, name)).fetchone()
        if recorded:
            return {'asset': name, 'title': recorded['title']}
        count = con.execute('SELECT count(*) FROM moodboard_library WHERE owner=? AND palette_id=? AND slot=?', keys).fetchone()[0]
        total = con.execute('SELECT coalesce(sum(length(body)),0) FROM moodboard_library WHERE owner=?', keys[:1]).fetchone()[0]
        if count >= 12 or total + len(prepared) > 64 * 1024 * 1024:
            raise HTTPException(413, 'A biblioteca atingiu o limite de referências ou de espaço.')
        con.execute('INSERT INTO moodboard_library VALUES (?,?,?,?,?,?,?)', (*keys, name, title, prepared, store.now()))
    return {'asset': name, 'title': title}


def library_image(con, row, entry, slot, name):
    found = con.execute('SELECT body FROM moodboard_library WHERE owner=? AND palette_id=? AND slot=? AND asset=?',
                        (row['owner'], entry['id'], slot, name)).fetchone()
    if not found:
        raise HTTPException(404, 'Referência autorizada não encontrada para esta cartela.')
    return found['body']


@router.get(MOODBOARD + '/library/{name}')
def moodboard_image(sid: str, name: str, slot: str):
    with projects.connect() as con:
        row, entry, _ = active_palette(con, sid, moodboard_slot=slot)
        moodboard_schema(con)
        return Response(library_image(con, row, entry, slot, name), media_type='image/png',
                        headers={'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff'})


@router.post(MOODBOARD + '/search')
def search_moodboard(sid: str, slot: str):
    with projects.connect() as con:
        row, entry, _ = active_palette(con, sid, moodboard_slot=slot)
    key = f"{row['id']}:{slot}:{entry['asset']}"
    return {**image_search.remember(key, find_moodboard(entry, slot)), 'palette': entry['asset']}


@router.post(MOODBOARD + '/apply', status_code=201)
def apply_moodboard(sid: str, request: MoodboardInput):
    with projects.connect() as con:
        resources.schema(con)
        moodboard_schema(con)
        con.execute('BEGIN IMMEDIATE')
        row, entry, _ = active_palette(con, sid, request, moodboard_slot=request.slot)
        name = request.candidate + '.png'
        if request.source == 'library':
            body = library_image(con, row, entry, request.slot, name)
        else:
            key = f"{row['id']}:{request.slot}:{entry['asset']}"
            with image_search.batch_lock:
                batch = image_search.batches.get(request.batch)
                if not batch or batch.project != key or batch.expires <= monotonic():
                    raise HTTPException(404, 'Busca expirada ou indisponível. Faça uma nova busca.')
                body = batch.assets.get(request.candidate)
            if body is None:
                raise ValueError('Escolha uma imagem da busca atual.')
        resources.put(con, row['id'], name, body, 'image/png')
    return {'asset': name, 'palette_id': entry['id']}
