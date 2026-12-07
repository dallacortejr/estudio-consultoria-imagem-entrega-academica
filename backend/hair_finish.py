"""Referências de penteados e acessórios na página 19 do Exemplo 4."""
import re
from time import monotonic
from typing import Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict, Field

from . import haircut_references as catalog, standard_layout, visual_projects as projects, visual_resources as resources

router = APIRouter(prefix='/sessions/{sid}/visual-project/hair-finish')
PHOTO = ('guia-p19-i001', 'guia-p19-i002', 'guia-p19-i003')
ACCESSORY = ('guia-p19-i004', 'guia-p19-i005')
CIRCLE = 'guia-p19-v001'
STYLES = {
    'loose': ('Solto natural', ('loose hair', 'hair down')),
    'half-up': ('Semipreso', ('half up', 'half-up')),
    'bun': ('Coque', ('hair bun', 'bun hairstyle', 'low bun', 'updo', 'chignon')),
    'ponytail': ('Rabo de cavalo', ('ponytail', 'pony tail')),
    'braid': ('Trança', ('braid', 'braided hair', 'plait')),
    'waves': ('Ondas definidas', ('defined waves', 'wavy hair', 'beach waves')),
}
ACCESSORIES = {
    'clip': ('Presilha', ('hair clip', 'barrette', 'claw clip')),
    'tie': ('Elástico ou scrunchie', ('hair tie', 'scrunchie')),
    'bow': ('Laço', ('hair bow', 'hair ribbon')),
    'pin': ('Grampo', ('hair pin', 'hairpin', 'bobby pin')),
    'headband': ('Tiara', ('headband', 'hair band')),
}
STYLE_SUBJECT = re.compile(catalog.HAIR.pattern + r'|\b(?:updo|chignon|ponytail)\b', re.I)
NON_HAIR = re.compile(r'\b(?:mushroom|bolete|bread|bakery|palm|paper clip)\b', re.I)
HAIR_PRODUCTS = re.compile(r'\b(?:wigs?|hairpieces?|extensions?|mannequins?)\b', re.I)
ACCESSORY_SUBJECT = re.compile(r'\b(?:clip|barrette|scrunchie|hair tie|hair bow|hair ribbon|hairpin|hair pin|headband|hair band|bobby pin)\b', re.I)


class Search(BaseModel):
    model_config = ConfigDict(extra='forbid')
    kind: Literal['photo', 'accessory']
    type: str = Field(min_length=1, max_length=30)
    texture: str = Field(default='any', max_length=20)
    length: str = Field(default='any', max_length=20)


class Selection(BaseModel):
    model_config = ConfigDict(extra='forbid')
    slot: str = Field(max_length=40)
    batch: str = Field(min_length=16, max_length=80)
    candidate: str = Field(pattern=r'^[a-f0-9]{64}$')


class Approval(BaseModel):
    model_config = ConfigDict(extra='forbid')
    expected_revision: int = Field(ge=1)
    selections: list[Selection] = Field(min_length=3, max_length=5)


def activate(project):
    circle = next(item for item in project['pages'][18]['graphics'] if item['id'] == CIRCLE)
    circle.update(kind='ellipse', asset='shape', visible=True)
    circle['slot']['state'] = 'filled'


def scope(con, sid):
    row = resources.scope(con, sid)
    project = projects.response(con, row)['project']
    if ((project.get('visual_model') or {}).get('id') not in standard_layout.EXAMPLE_4_FAMILY
            or len(project['pages']) != 69 or project['pages'][18]['locked']):
        raise HTTPException(404, 'A busca de finalização está disponível na página 19 do Exemplo 4.')
    slots = {item['id'] for item in project['pages'][18]['images']
             if item['id'] == item['sourceId'] and item['id'] in PHOTO + ACCESSORY and not item['locked']
             and (item.get('slot') or {}).get('role') == 'referencia_sugerida'
             and item['slot']['state'] != 'excluded'}
    if not set(PHOTO) <= slots:
        raise HTTPException(404, 'As três molduras de penteado precisam estar disponíveis.')
    return row, slots


def search_terms(criteria):
    types = STYLES if criteria.kind == 'photo' else ACCESSORIES
    if criteria.type not in types:
        raise ValueError('Escolha um tipo de referência da lista.')
    if criteria.kind == 'accessory' and (criteria.texture != 'any' or criteria.length != 'any'):
        raise ValueError('Textura e comprimento se aplicam aos penteados.')
    aliases = types[criteria.type][1]
    terms = {'type': aliases[0]}
    synonyms = dict(catalog.SYNONYMS, **{aliases[0]: aliases[1:]})
    for field in ('texture', 'length'):
        value = getattr(criteria, field)
        if value != 'any':
            if value not in catalog.TERMS[field]:
                raise ValueError('Escolha textura e comprimento na lista.')
            terms[field] = catalog.TERMS[field][value]
    return terms, synonyms


def find_references(criteria):
    terms, synonyms = search_terms(criteria)
    photo = criteria.kind == 'photo'
    subject = STYLE_SUBJECT if photo else ACCESSORY_SUBJECT

    def match(record):
        if isinstance(record, dict):
            title = str(record.get('title', ''))
            if NON_HAIR.search(title) or photo and HAIR_PRODUCTS.search(title):
                return None
        return catalog.describe(record, terms, subject=subject, synonyms=synonyms)

    candidates = catalog.fetch_matches(' '.join(terms.values()), match)
    if not candidates and len(terms) > 1:
        candidates = catalog.fetch_matches(terms['type'], match)
    if photo:
        return catalog.process_cutouts(candidates, 'hair-finish')
    cutouts = []
    for reference, body in candidates:
        try:
            cutouts.append((reference, catalog.attach_source(body, reference)))
        except ValueError:
            continue
        if len(cutouts) == catalog.MAX_SUGGESTIONS:
            break
    return cutouts


def batch_scope(pid, kind):
    return f'{pid}:hair-finish:{kind}'


@router.get('/options')
def options(sid: str):
    with projects.connect() as con:
        scope(con, sid)
    return {'styles': {key: value[0] for key, value in STYLES.items()},
            'accessories': {key: value[0] for key, value in ACCESSORIES.items()}}


@router.post('/search')
def search(sid: str, criteria: Search):
    with projects.connect() as con:
        row, _ = scope(con, sid)
    search_terms(criteria)
    return catalog.remember(batch_scope(row['id'], criteria.kind), find_references(criteria))


@router.post('/approve', status_code=201)
def approve(sid: str, approval: Approval):
    with projects.connect() as con:
        resources.schema(con)
        con.execute('BEGIN IMMEDIATE')
        row, slots = scope(con, sid)
        if row['revision'] != approval.expected_revision:
            raise HTTPException(409, 'A revisão mudou. Reabra e confira a página 19.')
        choices = {item.slot: item for item in approval.selections}
        if (len(choices) != len(approval.selections) or not set(PHOTO) <= choices.keys() <= slots
                or len({item.candidate for item in choices.values()}) != len(choices)):
            raise ValueError('Escolha três penteados diferentes e até dois acessórios diferentes.')
        with catalog.batch_lock:
            bodies = {}
            for slot, item in choices.items():
                kind = 'photo' if slot in PHOTO else 'accessory'
                batch = catalog.batches.get(item.batch)
                if not batch or batch.project != batch_scope(row['id'], kind) or batch.expires <= monotonic():
                    raise HTTPException(404, 'Sugestão expirada ou indisponível. Faça uma nova busca.')
                if item.candidate not in batch.assets:
                    raise ValueError('Selecione somente imagens da busca correspondente.')
                bodies[slot] = batch.assets[item.candidate]
        names = {}
        for slot, item in choices.items():
            name = item.candidate + '.png'
            resources.put(con, row['id'], name, bodies[slot], 'image/png')
            names[slot] = name
    return {'assets': names}
