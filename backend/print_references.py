"""Busca e confirmação de referências de estampas no editor visual."""
from . import standard_layout

from hashlib import sha256
from io import BytesIO
import json
import re
from time import monotonic

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict, Field
from PIL import Image, ImageColor

from . import haircut_references as catalog, look_references, personal_color, visual_projects as projects
from . import visual_resources as resources

router = APIRouter(prefix='/sessions/{sid}/visual-project/prints')
PATTERNS = {
    'floral': ('floral', 'flower print'), 'watercolor': ('watercolor', 'watercolour', 'brushstroke'),
    'gingham': ('gingham', 'vichy', 'checkered'), 'stripe': ('stripe', 'striped'),
    'dots': ('polka dot', 'dotted'), 'geometric': ('geometric', 'geometrical'), 'abstract': ('abstract',),
}
ANIMALS = {
    'leopard': ('onca', 'leopardo', 'leopard', 'jaguar'), 'zebra': ('zebra',),
    'snakeskin': ('cobra', 'serpente', 'python'), 'tiger print': ('tigre', 'tiger'),
    'giraffe print': ('girafa', 'giraffe'), 'cow print': ('vaca', 'cow'),
}
ANIMAL_COLORS = {
    'gray': ('cinza', 'acinzentado', 'chumbo'), 'white': ('branco', 'gelo'),
    'ivory': ('creme', 'off white', 'marfim'), 'pink': ('rosa', 'rosado'),
    'blue': ('azul',), 'brown': ('marrom', 'caramelo'), 'black': ('preto',),
}
SCALES = {'small': 'small scale', 'medium': 'medium scale', 'large': 'large scale'}
SLOTS = {
    'guia-p55-i001': ('detail', 1), 'guia-p56-i001': ('look', 3),
    'guia-p57-i001': ('look', 1), 'guia-p57-i002': ('look', 1), 'guia-p57-i003': ('look', 3),
    'guia-p58-i001': ('look', 0), 'guia-p58-i002': ('detail', 0),
}
ANIMAL_SLOTS = {'guia-p58-i001', 'guia-p58-i002'}
SUGGESTION_SLOTS = SLOTS.keys() - ANIMAL_SLOTS
SUBJECT = {'detail': re.compile(r'\b(fabric|textile|cloth|swatch|garment|dress|blouse|gingham)\b', re.I),
           'look': re.compile(r'\b(dress|blouse|skirt|outfit|wearing|fashion|coat|shirt)\b', re.I)}
ASSET = re.compile(r'[0-9a-f]{64}\.(?:png|jpg|webp)')


class Criteria(BaseModel):
    model_config = ConfigDict(extra='forbid')
    slot: str = Field(max_length=20)
    kind: str = Field(default='', max_length=20)
    scale: str = Field(default='', max_length=20)
    description: str = Field(default='', max_length=140)


class Approval(BaseModel):
    model_config = ConfigDict(extra='forbid')
    criteria: Criteria
    batch: str = Field(min_length=8, max_length=80)
    candidate: str = Field(pattern=r'^[0-9a-f]{64}$')
    expected_revision: int = Field(ge=1)


def validate(project, require):
    if 'print_pages' not in project:
        return
    require((project.get('visual_model') or {}).get('id') in standard_layout.EXAMPLE_4_FAMILY and len(project['pages']) == 69)
    state = project['print_pages']
    require(isinstance(state, dict) and set(state) == {'settings', 'animal', 'reviewed'})
    settings, animal, reviewed = state['settings'], state['animal'], state['reviewed']
    require(isinstance(settings, dict) and set(settings) == SUGGESTION_SLOTS)
    require(isinstance(animal, str) and len(animal) <= 140)
    require(isinstance(reviewed, dict) and set(reviewed) <= set(SLOTS))
    for setting in settings.values():
        require(isinstance(setting, dict) and set(setting) == {'kind', 'scale'} and
                setting['kind'] in tuple(PATTERNS) and setting['scale'] in tuple(SCALES))
    for record in reviewed.values():
        require(isinstance(record, dict) and set(record) == {'asset', 'input'} and
                isinstance(record['asset'], str) and ASSET.fullmatch(record['asset']) and
                isinstance(record['input'], str) and len(record['input']) <= 140)


def pattern_terms(criteria):
    if criteria.slot not in ANIMAL_SLOTS:
        if criteria.kind not in PATTERNS or criteria.scale not in SCALES or criteria.description:
            raise HTTPException(422, 'Escolha o tipo e a escala da estampa.')
        return PATTERNS[criteria.kind], (), SCALES[criteria.scale]
    if criteria.kind or criteria.scale:
        raise HTTPException(422, 'Descreva o animal print a procurar.')
    text = personal_color.normalize(criteria.description.replace('-', ' '))
    kind = next((word for word, names in ANIMALS.items() if any(catalog.phrase(text, n) for n in names)), None)
    if not kind:
        raise HTTPException(422, 'Indique a estampa na descrição, como onça, zebra, cobra ou tigre.')
    desired = tuple(word for word, names in ANIMAL_COLORS.items() if any(catalog.phrase(text, n) for n in names))
    scale = next((SCALES[key] for key, names in {'small': ('pequena','miuda','delicada'),
                  'medium': ('media', 'mediana'), 'large': ('grande', 'ampla')}.items()
                  if any(catalog.phrase(text, name) for name in names)), '')
    synonyms = {'leopard': ('leopard print', 'leopard pattern', 'jaguar print'),
                'zebra': ('zebra print','zebra pattern'), 'snakeskin': ('snake print','snake skin', 'snakeskin')}
    return synonyms.get(kind, (kind,)), desired, scale


def context(con, sid, request):
    row, project, confirmed, entry = personal_color.scope(con, sid)
    slot = request.slot
    if not project.get('print_pages') or slot not in SLOTS:
        raise HTTPException(404, 'Moldura de estampas indisponível.')
    page = project['pages'][int(slot[6:8])-1]
    if page['locked'] or not any(i['id']==slot and i['sourceId']==slot and not i['locked']
            and i.get('slot',{}).get('state') not in ('excluded','unused') for i in page['images']):
        raise HTTPException(404, 'Moldura de estampas indisponível.')
    if not confirmed or not entry:
        raise HTTPException(409, 'Confirme a cartela da cliente antes de buscar estampas.')
    ficha = con.execute('SELECT body FROM sessions WHERE id=? AND consultant_id=?', (sid,row['owner'])).fetchone()
    contrast = personal_color.normalize(json.loads(ficha['body']).get('avaliacao',{}).get('teste_coloracao',{}).get('contraste_observado'))
    contrast = {'baixo':'low contrast','medio':'medium contrast','alto':'high contrast'}.get(contrast, '')
    motif, words, scale = pattern_terms(request)
    role, index = SLOTS[slot]
    hint = words or (look_references.tone(entry['colors'][index]),)
    plan = (role, motif, hint, scale, contrast, tuple(entry['colors']))
    # Excludes all uncontrolled text from the external query.
    identity = sha256(json.dumps([row['id'],row['revision'],entry['id'],request.model_dump(),plan],
                                ensure_ascii=False).encode()).hexdigest()
    return row, plan, identity


def quality(body, palette, contrast):
    with Image.open(BytesIO(body)) as image:
        rgb = image.convert('RGB')
        w,h = rgb.size
        sample = list(rgb.crop((w//4,h//5,3*w//4,4*h//5)).resize((18,18)).get_flattened_data())
    rgb_palette = [ImageColor.getrgb(color) for color in palette]
    matches = sum(any(sum((a-b)**2 for a,b in zip(pixel, ref))<=74**2 for ref in rgb_palette) for pixel in sample)
    values = sorted(.2126*r+.7152*g+.0722*b for r,g,b in sample)
    span = values[9*len(values)//10]-values[len(values)//10]
    expected = {'low contrast':55,'medium contrast':100,'high contrast':165}.get(contrast)
    return matches/len(sample) - (abs(span-expected)/510 if expected is not None else 0)


def find_prints(role, motif, hints, scale, contrast, palette):
    subject = SUBJECT[role]
    def match(record):
        if record.get('category') not in (None,'','photograph'):
            return None
        return catalog.describe(record, {'pattern': motif[0]}, subject=subject, synonyms={motif[0]: motif[1:]})

    subject_query = 'fabric texture' if role=='detail' else 'fashion outfit'
    first = ' '.join(filter(None, (*hints, motif[0], scale, contrast, subject_query)))
    second = f'{motif[0]} {subject_query}'
    found = {}
    for query in dict.fromkeys((first,second)):
        for ref, body in catalog.fetch_matches(query, match, limit=6):
            if ref['source_url'] in found:
                continue
            score = quality(body, palette, contrast)
            if score >= .17:
                found[ref['source_url']] = (score,ref,body)
        if len(found)>=catalog.MAX_SUGGESTIONS:
            break
    best=sorted(found.values(),key=lambda item:item[0],reverse=True)[:catalog.MAX_SUGGESTIONS]
    return [(ref,catalog.attach_source(body,ref,transparent=False)) for _,ref,body in best]


@router.post('/search')
def search(sid: str, request: Criteria):
    with projects.connect() as con:
        _, plan, identity = context(con,sid,request)
    return catalog.remember(identity,find_prints(*plan))


@router.post('/apply',status_code=201)
def apply(sid: str, request: Approval):
    with projects.connect() as con:
        resources.schema(con)
        con.execute('BEGIN IMMEDIATE')
        row, _, identity = context(con,sid,request.criteria)
        if row['revision']!=request.expected_revision:
            raise HTTPException(409, 'A revisão mudou. Confira as estampas novamente.')
        with catalog.batch_lock:
            batch = catalog.batches.get(request.batch)
            if not batch or batch.project!=identity or batch.expires<=monotonic():
                raise HTTPException(409, 'Busca expirada ou critérios alterados. Faça outra busca.')
            body=batch.assets.get(request.candidate)
        if body is None:
            raise HTTPException(404, 'A imagem não pertence a esta busca.')
        name=request.candidate+'.png'
        resources.put(con,row['id'],name,body,'image/png')
    return {'asset':name}
