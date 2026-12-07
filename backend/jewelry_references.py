"""Busca, prévia e confirmação de referências visuais nas páginas 21 a 24."""
import re
from time import monotonic
from typing import Annotated
from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field

from . import face_references, haircut_references as catalog, standard_layout, visual_projects as projects, visual_resources as resources

router = APIRouter(prefix='/sessions/{sid}/visual-project/jewelry')
PAGE = 21
BACKGROUND = 'guia-p21-v001'
PageNumber = Annotated[int, Query(ge=21, le=24)]
SLOTS = {
    'guia-p21-i001': ('earring', 'Brinco em uso', 279.3, 61.05),
    'guia-p21-i002': ('earring', 'Detalhe do brinco', 381.6, 61.05),
    'guia-p21-i003': ('necklace', 'Colar em uso — exemplo 1', 279.3, 174.48),
    'guia-p21-i004': ('necklace', 'Colar em uso — exemplo 2', 381.6, 174.48),
}
TYPES = {
    'earring': {
        'any': ('Sem preferência', ()),
        'hoop': ('Argola', ('hoop', 'hoops', 'creole')),
        'volume': ('Volume próximo ao rosto', ('chunky', 'bold', 'statement', 'wide', 'oversized')),
        'short': ('Curto junto à orelha', ('stud', 'studs', 'huggie', 'huggies', 'button')),
        'drop': ('Pendente', ('drop', 'dangle', 'dangling')),
    },
    'necklace': {
        'any': ('Sem preferência', ()),
        'choker': ('Choker ou gargantilha', ('choker', 'collar necklace')),
        'statement': ('Maxicolar', ('statement', 'chunky', 'bib necklace', 'bold')),
        'layered': ('Sobreposição de colares', ('layered', 'layering', 'multi strand', 'multistrand')),
        'pendant': ('Colar com pingente', ('pendant', 'pendants')),
    },
}
SUBJECT = {
    'earring': re.compile(r'\b(?:earrings?|ear rings?|ear studs?|earring studs?)\b', re.I),
    'necklace': re.compile(r'\b(?:necklaces?|chokers?|collar necklaces?)\b', re.I),
}
ARTIFACT = re.compile(r'\b(?:goddess|goddesses|deity|artifact|archaeolog\w*|excavation|statue|sculpture)\b', re.I)


class Search(BaseModel):
    model_config = ConfigDict(extra='forbid')
    kind: str = Field(min_length=1, max_length=20)
    style: str | None = Field(default=None, min_length=1, max_length=20)
    filters: dict[str, str] | None = Field(default=None, max_length=3)


class Selection(BaseModel):
    model_config = ConfigDict(extra='forbid')
    slot: str = Field(max_length=40)
    batch: str = Field(min_length=16, max_length=80)
    candidate: str = Field(pattern=r'^[a-f0-9]{64}$')


class Approval(BaseModel):
    model_config = ConfigDict(extra='forbid')
    expected_revision: int = Field(ge=1)
    selections: list[Selection] = Field(min_length=1, max_length=4)


def activate(project):
    page = project['pages'][PAGE - 1]
    face_references.configure_background(page)
    for item in page['images']:
        _, name, x, y = SLOTS[item['id']]
        item.update(name=name, x=x, y=y, width=98.425, height=98.425)
    face_references.text_field(page, 2, 'DETALHAMENTO')
    face_references.activate(project)


def scope(con, sid, number):
    row = resources.scope(con, sid)
    project = projects.response(con, row)['project']
    if ((project.get('visual_model') or {}).get('id') not in standard_layout.EXAMPLE_4_FAMILY
            or len(project['pages']) != 69):
        raise HTTPException(404, 'A busca está disponível nas páginas 21 a 24 do Exemplo 4.')
    page = project['pages'][number - 1]
    definitions = SLOTS if number == PAGE else face_references.SLOTS[number]
    background = BACKGROUND if number == PAGE else f'guia-p{number}-v001'
    if page['locked'] or not any(item['id'] == background and item['locked']
                                 and item['asset'] == 'shape' and item['kind'] == 'rect'
                                 for item in page['graphics']):
        raise HTTPException(404, f'Este atendimento usa uma versão anterior da página {number}.')
    slots = {item['id']: definitions[item['id']][0] for item in page['images']
             if item['id'] in definitions and item['id'] == item['sourceId']
             and not item['locked'] and (item.get('slot') or {}).get('role') == 'referencia_sugerida'
             and item['slot']['state'] not in ('excluded', 'unused')}
    return row, slots


def criteria(selection):
    option = TYPES.get(selection.kind, {}).get(selection.style)
    if option is None or selection.filters is not None:
        raise ValueError('Escolha o estilo de referência na lista.')
    return option[1]


def find_references(selection):
    terms = criteria(selection)
    subject = selection.kind
    filters = {'style': terms[0]} if terms else {}
    synonyms = {terms[0]: terms[1:]} if terms else {}

    def match(record):
        if isinstance(record, dict):
            title = catalog.clean_label(record.get('title'), 130)
            if not SUBJECT[subject].search(title) or ARTIFACT.search(title):
                return None
        return catalog.describe(record, filters, subject=SUBJECT[subject], synonyms=synonyms)

    label = 'earrings' if subject == 'earring' else 'necklace'
    found = catalog.fetch_matches(' '.join((*terms[:1], label)), match, limit=catalog.MAX_SUGGESTIONS)
    if not found and terms:
        found = catalog.fetch_matches(label, match, limit=catalog.MAX_SUGGESTIONS)
    return [(reference, catalog.attach_source(body, reference, transparent=False)) for reference, body in found]


def batch_scope(pid, kind, page=PAGE):
    return f'{pid}:jewelry-p{page}:{kind}'


@router.get('/options')
def options(sid: str, page: PageNumber = PAGE):
    with projects.connect() as con:
        scope(con, sid, page)
    if page != PAGE:
        return face_references.options(page)
    return {kind: {key: item[0] for key, item in entries.items()} for kind, entries in TYPES.items()}


@router.post('/search')
def search(sid: str, request: Search, page: PageNumber = PAGE):
    with projects.connect() as con:
        row, slots = scope(con, sid, page)
    if request.kind not in slots.values():
        raise ValueError('Escolha um grupo de imagens disponível nesta página.')
    if page == PAGE:
        criteria(request)
        found = find_references(request)
    else:
        if request.style is not None or request.filters is None:
            raise ValueError('Selecione os critérios de busca da página.')
        found = face_references.find_references(page, request.kind, request.filters)
    return catalog.remember(batch_scope(row['id'], request.kind, page), found)


@router.post('/approve', status_code=201)
def approve(sid: str, request: Approval, page: PageNumber = PAGE):
    with projects.connect() as con:
        resources.schema(con)
        con.execute('BEGIN IMMEDIATE')
        row, slots = scope(con, sid, page)
        if row['revision'] != request.expected_revision:
            raise HTTPException(409, f'A revisão mudou. Reabra e confira a página {page}.')
        if (len({item.slot for item in request.selections}) != len(request.selections)
                or len({item.candidate for item in request.selections}) != len(request.selections)
                or any(item.slot not in slots for item in request.selections)):
            raise ValueError('Escolha referências distintas para as molduras disponíveis.')
        assets = {}
        with catalog.batch_lock:
            for item in request.selections:
                batch = catalog.batches.get(item.batch)
                kind = slots[item.slot]
                if not batch or batch.project != batch_scope(row['id'], kind, page) or batch.expires <= monotonic():
                    raise HTTPException(404, 'Sugestão expirada ou indisponível. Faça uma nova busca.')
                if item.candidate not in batch.assets:
                    raise ValueError('Selecione somente imagens da busca correspondente.')
                filename = item.candidate + '.png'
                assets[item.slot] = filename, batch.assets[item.candidate]
        for filename, body in assets.values():
            resources.put(con, row['id'], filename, body, 'image/png')
    return {'assets': {slot: filename for slot, (filename, _) in assets.items()}}
