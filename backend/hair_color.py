"""Busca e aplicação conjunta do retrato frontal e da cartela de mechas."""
import binascii
from base64 import b64decode, b64encode
import re
from time import monotonic
from typing import Literal

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field, ValidationError

from . import hair_color_policy as policy, haircut_references as images
from . import hair_chart_library, personal_color
from . import visual_projects as projects, visual_resources as resources

router = APIRouter(prefix='/sessions/{sid}/visual-project/hair-color')
CHART_SUBJECT = re.compile(r'\b(?:swatch(?:es)?|colour chart|color chart|shade chart|colour sample|color sample|sample ring)\b', re.I)
PHOTO_SUBJECT = re.compile(images.HAIR.pattern + r'|\b(?:highlights|babylights|balayage|ombr[eé])\b', re.I)


class Criteria(BaseModel):
    model_config = ConfigDict(extra='forbid')
    nuance: str = Field(min_length=1, max_length=40)
    technique: str = Field(min_length=1, max_length=40)


class Search(Criteria):
    kind: Literal['photo', 'chart']


class Candidate(BaseModel):
    model_config = ConfigDict(extra='forbid')
    batch: str = Field(min_length=16, max_length=80)
    id: str = Field(pattern=r'^[a-f0-9]{64}$')


class OwnChart(BaseModel):
    model_config = ConfigDict(extra='forbid')
    file: str = Field(min_length=1)


class LibraryChart(BaseModel):
    model_config = ConfigDict(extra='forbid')
    library_sha256: str = Field(pattern=r'^[a-f0-9]{64}$')


class Approval(Criteria):
    expected_revision: int = Field(ge=1)
    detail_hash: str = Field(pattern=r'^[a-f0-9]{64}$')
    photo: Candidate | Literal['saved']
    chart: Candidate | OwnChart | LibraryChart | Literal['saved']


def scope(con, sid):
    row = resources.scope(con, sid)
    project = projects.response(con, row)['project']
    frames = policy.frames(project)
    if set(frames) != {policy.PHOTO, policy.CHART} or any(i['locked'] or not i.get('slot') for i in frames.values()):
        raise HTTPException(404, 'O fluxo de cor está disponível na página 18 do Exemplo 4.')
    return row, project


def terms(criteria):
    try:
        return policy.NUANCES[criteria.nuance][1], policy.TECHNIQUES[criteria.technique][1]
    except KeyError:
        raise ValueError('Escolha uma nuance e uma técnica da lista.') from None


def batch_scope(pid, criteria, kind):
    return f'{pid}:hair-color:{kind}:{criteria.nuance}:{criteria.technique}'


def find_color_references(criteria, kind):
    nuance, technique = terms(criteria)
    subject = CHART_SUBJECT if kind == 'chart' else PHOTO_SUBJECT
    details = {'nuance': nuance[0], 'technique': technique[0]}
    synonyms = {nuance[0]: nuance[1:], technique[0]: technique[1:]}
    def match(record):
        if kind == 'photo' and isinstance(record, dict) and CHART_SUBJECT.search(str(record.get('title', ''))):
            return None
        return images.describe(record, details, subject=subject, synonyms=synonyms)

    exact = f'{nuance[0]} {technique[0]} hair'
    queries = (exact + ' swatch', f'{nuance[0]} hair swatch', f'{technique[0]} hair color chart') if kind == 'chart' else (
        exact, f'{nuance[-1]} {technique[-1]}', technique[0],
    )
    limit = 3 if kind == 'chart' else 6
    candidates = []
    seen = set()
    for query in dict.fromkeys(queries):
        for reference, body in images.fetch_matches(query, match, limit=limit):
            if reference['source_url'] not in seen:
                seen.add(reference['source_url'])
                candidates.append((reference, body))
                if len(candidates) == limit:
                    break
        if len(candidates) == limit:
            break
    if kind == 'photo':
        return images.process_cutouts(candidates, 'hair-color')
    return [(reference, images.attach_source(body, reference, transparent=False)) for reference, body in candidates]


@router.get('/options')
def options(sid: str):
    with projects.connect() as con:
        row, _ = scope(con, sid)
        confirmed, palette = personal_color.session_palette(con, sid, row['owner'])
    available = hair_chart_library.chart_for(palette['id']) if confirmed and palette else None
    library = None
    if available:
        entry, info, body = available
        library = {'name': info['filename'], 'sha256': entry['sha256'], 'creator': entry['credito'],
                   'source_url': entry['fonte_url'], 'title': palette['name'],
                   'mime': info['mime'], 'preview': b64encode(body).decode('ascii')}
    return {key: {value: label for value, (label, _) in catalog.items()}
            for key, catalog in [('nuances', policy.NUANCES), ('techniques', policy.TECHNIQUES)]} | {
                'palette': palette['name'] if confirmed and palette else None, 'local_chart': library,
            }


@router.post('/search')
def search(sid: str, criteria: Search):
    with projects.connect() as con:
        row, _ = scope(con, sid)
    return images.remember(batch_scope(row['id'], criteria, criteria.kind),
                           find_color_references(criteria, criteria.kind))


def selection(con, row, project, approval, kind):
    chosen = getattr(approval, kind)
    if chosen == 'saved':
        previous = (project.get('hair_color') or {}).get('approval')
        if not previous or any(previous[key] != getattr(approval, key) for key in ('nuance', 'technique')):
            raise ValueError('Para reutilizar as imagens salvas, mantenha a nuance e a técnica.')
        name = previous[kind]
        resource = con.execute('SELECT 1 FROM visual_resources WHERE project_id=? AND name=?', (row['id'], name)).fetchone()
        if not resource:
            raise ValueError('Imagem salva indisponível. Selecione outra.')
        return name
    if isinstance(chosen, OwnChart):
        try:
            body = b64decode(chosen.file, validate=True)
        except (binascii.Error, ValueError):
            raise ValueError('Arquivo da cartela inválido.') from None
        info = resources.inspect_image(body)
    elif isinstance(chosen, LibraryChart):
        confirmed, palette = personal_color.session_palette(con, row['sid'], row['owner'])
        available = hair_chart_library.chart_for(palette['id']) if confirmed and palette else None
        if not available or available[0]['sha256'] != chosen.library_sha256:
            raise ValueError('A cartela local mudou ou ficou indisponível. Atualize a ficha e selecione novamente.')
        _, info, body = available
    else:
        with images.batch_lock:
            batch = images.batches.get(chosen.batch)
            if not batch or batch.project != batch_scope(row['id'], approval, kind) or batch.expires <= monotonic():
                raise HTTPException(404, 'Opções expiradas ou indisponíveis. Faça uma nova busca.')
            if chosen.id not in batch.assets:
                raise ValueError('Selecione uma imagem da busca de nuance e técnica atual.')
            body = batch.assets[chosen.id]
        info = {'filename': chosen.id + '.png', 'mime': 'image/png'}
    resources.put(con, row['id'], info['filename'], body, info['mime'])
    return info['filename']


@router.post('/approve', status_code=201)
async def approve(sid: str, request: Request):
    with projects.connect() as con:
        scope(con, sid)
    body = await resources.limited_body(request, ((resources.MAX_IMAGE + 2) // 3) * 4 + 2048)
    try:
        approval = Approval.model_validate_json(body)
    except ValidationError:
        raise HTTPException(422, 'Escolha uma foto e uma cartela válidas antes de confirmar.') from None
    terms(approval)
    with projects.connect() as con:
        resources.schema(con)
        con.execute('BEGIN IMMEDIATE')
        row, project = scope(con, sid)
        if row['revision'] != approval.expected_revision:
            raise HTTPException(409, 'A revisão mudou. Reabra e confira a página 18.')
        accepted = {kind: selection(con, row, project, approval, kind) for kind in ('photo', 'chart')}
        if accepted['photo'] == accepted['chart']:
            raise ValueError('A foto e a cartela precisam ser imagens diferentes.')
    return {'approval': dict(accepted, nuance=approval.nuance, technique=approval.technique, detail_hash=approval.detail_hash)}
