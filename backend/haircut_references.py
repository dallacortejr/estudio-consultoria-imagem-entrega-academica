"""Guided search and approval of external haircut references in Exemplo 4."""
from base64 import b64encode
from dataclasses import dataclass
from hashlib import sha256
from html import unescape
from io import BytesIO
from pathlib import Path, PurePosixPath
from secrets import token_urlsafe
from threading import Lock
from time import monotonic
from urllib.parse import unquote, urlsplit
import re
import os
import shutil
import subprocess
import tempfile

import httpx
from fastapi import APIRouter, HTTPException
from PIL import Image, ImageOps, PngImagePlugin
from pydantic import BaseModel, ConfigDict, Field

from . import standard_layout, visual_projects as projects, visual_resources as resources

router = APIRouter(prefix='/sessions/{sid}/visual-project/haircut')
SLOTS = ('guia-p17-i001', 'guia-p17-i002')
OPENVERSE = 'https://api.openverse.org/v1/images/'
SOURCES = {
    'wikimedia': ('upload.wikimedia.org', 'commons.wikimedia.org'),
    'flickr': ('live.staticflickr.com', 'www.flickr.com'),
}
TERMS = {
    'cut': {'bob': 'bob', 'long-bob': 'long bob', 'pixie': 'pixie', 'layers': 'layered',
            'fringe': 'fringe', 'afro': 'afro'},
    'texture': {'straight': 'straight hair', 'wavy': 'wavy hair', 'curly': 'curly hair', 'coily': 'coily hair'},
    'length': {'short': 'short hair', 'medium': 'shoulder length', 'long': 'long hair'},
    'view': {'front': 'front view', 'side': 'side view', 'back': 'back view'},
}
SYNONYMS = {
    'fringe': ('bangs',), 'layered': ('layers',), 'wavy hair': ('wavy',),
    'curly hair': ('curly', 'curls'), 'coily hair': ('afro', 'kinky hair', 'coily'),
    'short hair': ('short haircut', 'pixie'), 'shoulder length': ('medium length', 'shoulder-length'),
    'long hair': ('long haircut', 'longhaired'), 'front view': ('front', 'frontal'),
    'side view': ('profile', 'side'), 'back view': ('back', 'behind', 'rear'),
}
SKIP = re.compile(r'\b(?:artwork|statue|sculpture|painting|engraving|ostracon|buddha|figurine|fresco|bas-relief|kitten|feline|duck|dog|puppy|toddler|infant|child|baby)\b', re.I)
HAIR = re.compile(r'\b(?:hair|haircut|hairstyle|bob|pixie|fringe|bangs|curls|afro)\b', re.I)
MAX_IMAGE = 6 * 1024 * 1024
MAX_SUGGESTIONS = 3
TTL_SECONDS = 15 * 60
MAX_BATCHES = 24


class Criteria(BaseModel):
    model_config = ConfigDict(extra='forbid')
    cut: str = 'any'
    texture: str = 'any'
    length: str = 'any'
    view: str = 'any'


class Selection(BaseModel):
    model_config = ConfigDict(extra='forbid')
    slot: str
    candidate: str = Field(min_length=8, max_length=80)


class Approval(BaseModel):
    model_config = ConfigDict(extra='forbid')
    expected_revision: int = Field(ge=1)
    batch: str = Field(min_length=8, max_length=80)
    selections: list[Selection] = Field(min_length=1, max_length=2)


@dataclass
class Batch:
    project: str
    expires: float
    assets: dict


batches: dict[str, Batch] = {}
batch_lock = Lock()


def eligible_scope(con, sid):
    row = resources.scope(con, sid)
    project = projects.response(con, row)['project']
    if ((project.get('visual_model') or {}).get('id') not in standard_layout.EXAMPLE_4_FAMILY
            or len(project['pages']) != 69 or project['pages'][16]['locked']):
        raise HTTPException(404, 'A busca de cortes está disponível na página 17 do Exemplo 4.')
    eligible = {image['id'] for image in project['pages'][16]['images']
                if image['id'] in SLOTS and image['id'] == image['sourceId'] and not image['locked']
                and (image.get('slot') or {}).get('role') == 'referencia_sugerida'
                and image['slot']['state'] == 'empty' and image['asset'] == 'original'}
    return row, eligible


def query_terms(criteria):
    terms = {}
    for kind, value in criteria.model_dump().items():
        if value == 'any':
            continue
        term = TERMS[kind].get(value)
        if not term:
            raise ValueError('Escolha critérios de corte na lista.')
        terms[kind] = term
    if not terms:
        raise ValueError('Escolha pelo menos um critério de cabelo.')
    return terms


def public_url(value, host):
    if not isinstance(value, str) or len(value) > 1200 or any(ord(char) < 33 for char in value):
        return None
    try:
        url = urlsplit(value)
        return value if url.scheme == 'https' and url.netloc == host and url.path.startswith('/') else None
    except ValueError:
        return None


def clean_label(value, limit):
    return ' '.join(unescape(re.sub(r'<[^>]*>', ' ', str(value or ''))).split())[:limit]


def phrase(text, term):
    return re.search(r'\b' + re.escape(term) + r'\b', text, re.I) is not None


def describe(record, terms, *, subject=HAIR, synonyms=SYNONYMS):
    if not isinstance(record, dict):
        return None
    hosts = SOURCES.get(str(record.get('source')))
    license_code = record.get('license')
    if not hosts or license_code not in ('cc0', 'pdm'):
        return None
    image = public_url(record.get('url'), hosts[0])
    source = public_url(record.get('foreign_landing_url'), hosts[1])
    title = clean_label(record.get('title'), 130)
    author = clean_label(record.get('creator'), 100)
    if not image or not source or not title:
        return None
    if PurePosixPath(urlsplit(image).path).suffix.lower() not in ('.jpg', '.jpeg', '.png', '.webp'):
        return None
    license_label, path = ('CC0 1.0', '/publicdomain/zero/1.0/') if license_code == 'cc0' else ('Domínio público', '/publicdomain/mark/1.0/')
    license_url = public_url(record.get('license_url'), 'creativecommons.org')
    if not license_url or not re.fullmatch(re.escape(path) + r'(?:deed\.[a-zA-Z-]+/?)?', urlsplit(license_url).path):
        return None
    tags = [clean_label(tag.get('name'), 90) for tag in (record.get('tags') or []) if isinstance(tag, dict)]
    evidence = ' '.join([title, unquote(urlsplit(image).path), *tags]).replace('_', ' ')
    if SKIP.search(title) or not subject.search(evidence) or any(
        not any(phrase(evidence, option) for option in (term, *synonyms.get(term, ())))
        for term in terms.values()
    ):
        return None
    return dict(title=title, creator=author, source_url=source, license=license_label,
                license_url='https://creativecommons.org' + path, image_url=image)


def fetch_image(client, url):
    with client.stream('GET', url) as response:
        response.raise_for_status()
        body = bytearray()
        for chunk in response.iter_bytes():
            if len(body) + len(chunk) > MAX_IMAGE:
                raise ValueError('Imagem de referência muito grande.')
            body.extend(chunk)
    return bytes(body)


def normalize_image(body):
    resources.inspect_image(body)
    with Image.open(BytesIO(body)) as original:
        image = ImageOps.exif_transpose(original).convert('RGBA')
    image.thumbnail((1200, 1200), Image.Resampling.LANCZOS)
    if min(image.size) < 160:
        raise ValueError('Resolução insuficiente para a moldura.')
    output = BytesIO()
    image.save(output, format='PNG')
    return output.getvalue()


def attach_source(body, reference, *, transparent=True):
    info = resources.inspect_image(body)
    with Image.open(BytesIO(body)) as image:
        if info['mime'] != 'image/png' or image.mode != 'RGBA':
            raise ValueError('O recorte precisa ser um PNG transparente.')
        clear, opaque = image.getchannel('A').getextrema()
        if transparent and (clear != 0 or opaque < 200):
            raise ValueError('O recorte precisa conter fundo transparente e cabelo visível.')
        cutout = image.copy()
    metadata = PngImagePlugin.PngInfo()
    for key in ('title', 'creator', 'source_url', 'license', 'license_url'):
        metadata.add_itxt(key, reference[key])
    output = BytesIO()
    cutout.save(output, format='PNG', pnginfo=metadata)
    return output.getvalue()


def process_cutouts(candidates, mode='haircut'):
    if not candidates:
        return []
    worker = Path(os.getenv('DOSSIE_EDITOR_ROOT', '')) / 'haircut-worker.mjs'
    node = shutil.which('node')
    if not node or not worker.is_file():
        raise HTTPException(503, 'Configure o editor local para preparar os recortes de cabelo.')
    try:
        with tempfile.TemporaryDirectory(prefix='atelier-haircut-') as temporary:
            folder = Path(temporary)
            for index, (_, body) in enumerate(candidates):
                (folder / f'original-{index}.png').write_bytes(body)
            process = subprocess.run([node, str(worker.resolve()), str(folder), str(len(candidates)), str(MAX_SUGGESTIONS), mode],
                                     capture_output=True, timeout=100)
            if process.returncode:
                raise OSError('O motor de recorte não respondeu.')
            result = []
            for index, (reference, _) in enumerate(candidates):
                cutout = folder / f'cutout-{index}.png'
                if cutout.is_file():
                    result.append((reference, attach_source(cutout.read_bytes(), reference)))
            return result
    except (OSError, ValueError, subprocess.TimeoutExpired) as exc:
        raise HTTPException(503, 'Não foi possível preparar os recortes no editor local. Tente novamente.') from exc


def fetch_matches(query, match, *, limit=6):
    params = dict(q=query, license='cc0,pdm', source='wikimedia,flickr', mature='false', page_size=20)
    headers = {'User-Agent': 'AtelierConsultoria/1.0 (local Openverse haircut reference search)'}
    try:
        with httpx.Client(timeout=6, follow_redirects=False, trust_env=False, headers=headers) as client:
            response = client.get(OPENVERSE, params=params)
            response.raise_for_status()
            data = response.json()
            records = data['results']
            if not isinstance(records, list):
                raise ValueError()
            found, seen = [], set()
            for record in records[:20]:
                reference = match(record)
                if not reference or reference['source_url'] in seen:
                    continue
                if len(seen) >= limit:
                    break
                seen.add(reference['source_url'])
                url = reference.pop('image_url')
                try:
                    prepared = normalize_image(fetch_image(client, url))
                except (httpx.HTTPError, ValueError, OSError):
                    continue
                found.append((reference, prepared))
    except (httpx.HTTPError, ValueError, KeyError, TypeError) as exc:
        raise HTTPException(503, 'A busca de referências está indisponível neste momento. Tente novamente.') from exc
    return found


def find_references(terms):
    # Choose the salient style and texture for retrieval. Match every chosen criterion locally.
    retrieval = [terms[k] for k in ('cut', 'texture') if k in terms]
    if not retrieval:
        retrieval = [terms.get('length', 'haircut')]
    query = ' '.join(retrieval)
    if 'cut' in terms and 'hair' not in query:
        query += ' haircut'
    return process_cutouts(fetch_matches(query, lambda record: describe(record, terms)))


def remember(pid, found):
    if not found:
        return {'batch': None, 'suggestions': []}
    now, ident = monotonic(), token_urlsafe(24)
    assets = {}
    suggestions = []
    for reference, body in found[:MAX_SUGGESTIONS]:
        key = sha256(body).hexdigest()
        if key in assets:
            continue
        assets[key] = body
        suggestions.append(dict(reference, id=key, preview=b64encode(body).decode('ascii')))
    with batch_lock:
        for key in [key for key, value in batches.items() if value.expires <= now]:
            del batches[key]
        if len(batches) >= MAX_BATCHES:
            del batches[next(iter(batches))]
        batches[ident] = Batch(pid, now + TTL_SECONDS, assets)
    return {'batch': ident, 'suggestions': suggestions}


@router.post('/search')
def search(sid: str, criteria: Criteria):
    with projects.connect() as con:
        row, slots = eligible_scope(con, sid)
        if not slots:
            raise ValueError('As molduras de corte já estão preenchidas ou indisponíveis.')
        pid = row['id']
    return remember(pid, find_references(query_terms(criteria)))


@router.post('/approve', status_code=201)
def approve(sid: str, approval: Approval):
    with projects.connect() as con:
        resources.schema(con)
        con.execute('BEGIN IMMEDIATE')
        row, slots = eligible_scope(con, sid)
        if row['revision'] != approval.expected_revision:
            raise HTTPException(409, 'A revisão mudou durante a busca. Confira as molduras novamente.')
        chosen = {item.slot: item.candidate for item in approval.selections}
        if len(chosen) != len(approval.selections) or not chosen.keys() <= slots or len(set(chosen.values())) != len(chosen):
            raise ValueError('Escolha uma referência diferente para cada moldura disponível.')
        with batch_lock:
            batch = batches.get(approval.batch)
            if not batch or batch.project != row['id'] or batch.expires <= monotonic():
                raise HTTPException(404, 'Busca expirada ou indisponível. Faça uma nova busca.')
        if not set(chosen.values()) <= batch.assets.keys():
            raise ValueError('Escolha somente imagens da busca atual.')
        names = {}
        for slot, candidate in chosen.items():
            name = candidate + '.png'
            resources.put(con, row['id'], name, batch.assets[candidate], 'image/png')
            names[slot] = name
    return {'assets': names}
