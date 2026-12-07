"""Sugestões de looks e referências para a abertura do Exemplo 4."""
from collections import OrderedDict
from colorsys import rgb_to_hls
from concurrent.futures import Future
from threading import Lock
from hashlib import sha256
from io import BytesIO
import json
import re
from time import monotonic

from fastapi import APIRouter, HTTPException
from PIL import Image, ImageColor
from pydantic import BaseModel, ConfigDict, Field

from . import chromatic_layout, haircut_references as catalog, look_series, personal_color as colors
from . import standard_layout, visual_projects as projects, visual_resources as resources

router = APIRouter(prefix=colors.ROUTE + '/looks')
SLOTS = tuple(f'guia-p41-i{i:03}' for i in range(1, 4))
HEX = re.compile(r'#[0-9A-F]{6}', re.I)
FASHION = re.compile(r'\b(?:outfit|fashion|street style|wearing|model|blazer|dressed|dress)\b', re.I)
EDITORIAL_TITLE = re.compile(r'\b(?:street style|outfit|full[- ](?:length|body)|fashion model|fashion shoot|'
                             r'lookbook|wearing|(?:woman|man) standing)\b', re.I)
UNSUITABLE = re.compile(
    r'\b(?:flat lay|mannequin|doll|catalogue page|sewing pattern|fabric swatch|runway backstage|'
    r'lingerie|underwear|thong|sexy|nude|swimsuit|bikini|costume design|archive drawing|'
    r'headshot|post.apocalyptic|fantasy character|black hoodie)\b', re.I)
PERSON = {
    'woman': ('women', 'female', 'lady', 'femme', 'mujer', 'mulher'),
    'man': ('men', 'male', 'gentleman', 'homme', 'hombre', 'homem'),
}
COLOR_WORDS = {'gray': ('grey', 'slate', 'charcoal'), 'cream': ('ivory', 'ecru', 'beige'),
               'pink': ('rose', 'fuchsia', 'mauve'), 'purple': ('mauve', 'berry', 'plum'),
               'violet': ('lavender', 'lilac'), 'teal': ('turquoise', 'petrol', 'aqua'),
               'blue': ('navy', 'denim', 'slate'), 'red': ('burgundy', 'crimson')}
FALLBACK_COLD_SUMMER = (('#A4B6CB', '#E7E1CD'), ('#EAB5C9', '#964F6F'), ('#66C6BA', '#115C66'))
OPENING_QUERIES = {
    'esquerda': ('full length walking outfit', 'street style full body'),
    'centro': ('color block fashion outfit', 'full length fashion model'),
    'direita': ('street style coat details', 'coat layered outfit'),
}
OPENING_EVIDENCE = {
    'esquerda': re.compile(r'\b(?:full[- ](?:body|length)|walking|runway|hands in pockets)\b', re.I),
    'centro': re.compile(r'\b(?:color[- ]?block(?:ing)?|colour[- ]?block(?:ing)?|fashion model|lookbook)\b', re.I),
    'direita': re.compile(r'\b(?:overcoat|coat|trench|jacket|outerwear|layered)\b', re.I),
}
CLOTHING_TONES = ('red', 'orange', 'yellow', 'green', 'green', 'teal', 'blue', 'blue', 'violet', 'purple', 'pink', 'pink')
TRAITS = (
    {'fria': 'frios', 'neutra fria': 'frios', 'quente': 'quentes', 'neutra quente': 'quentes'},
    {'suave': 'suaves', 'baixa': 'suaves', 'intensa': 'intensos', 'brilhante': 'brilhantes', 'alta': 'intensos'},
    {'clara': 'claros', 'media': 'de profundidade média', 'escura': 'escuros'},
)


class Choice(BaseModel):
    model_config = ConfigDict(extra='forbid')
    batch: str = Field(min_length=8, max_length=80)
    candidate: str = Field(pattern=r'^[a-f0-9]{64}$')


class Approval(BaseModel):
    model_config = ConfigDict(extra='forbid')
    expected_revision: int = Field(ge=1)
    criteria: str = Field(pattern=r'^[a-f0-9]{64}$')
    selections: dict[str, Choice] = Field(max_length=3)


def look_slots(number):
    if number == 47:
        return tuple(chromatic_layout.LOOK_OPENING)
    return tuple(f'guia-p{number}-i{i:03}' for i in range(1,4))


def frames(project, number=41):
    page = project['pages'][number-1]
    return {item['id']: item for item in page['images'] if item['id'] in look_slots(number)
            and (item['sourceId'] == item['id'] or (number == 47 and item['sourceId'] is None)) and not item['locked']
            and (item.get('slot') or {}).get('role') == 'referencia_sugerida'
            and item['slot']['state'] not in ('unused', 'excluded')} if not page['locked'] else {}


def tone(color):
    rgb = ImageColor.getrgb(color)
    hue, light, saturation = rgb_to_hls(*(channel / 255 for channel in rgb))
    if light > .73 and (max(rgb) - min(rgb)) <= 30 and .05 < hue < .20:
        return 'cream'
    if saturation < .16 or light > .94 or light < .12:
        return 'cream' if light > .73 and saturation >= .08 else 'gray' if light >= .23 else 'black'
    return CLOTHING_TONES[int((hue * 12 + .5) % 12)]


def confirmed_pair(project, entry, index):
    if project.get('color_pages', {}).get('combinations', {}).get('palette') != entry['asset']:
        return ()
    swatches = {item['id']: item for item in project['pages'][38]['graphics']}
    group = [swatches.get(f'guia-p39-v{i:03}', {}) for i in (2*index+1, 2*index+2)]
    if all(x.get('visible') and x.get('asset') == 'shape' and x.get('slot', {}).get('state') == 'filled'
           and HEX.fullmatch(x.get('fill', '')) for x in group):
        return tuple(item['fill'].upper() for item in group)
    return ()


def combinations(project, entry):
    fallback = FALLBACK_COLD_SUMMER if entry['id'] == 'verao-frio' else tuple(
        (entry['colors'][a], entry['colors'][b]) for a, b in ((0, 3), (1, 4), (2, 6)))
    return [list(confirmed_pair(project,entry,index) or pair) for index,pair in enumerate(fallback)]


def orientation(name, observations):
    values = [choices.get(colors.normalize(observations.get(key)), '') for key, choices in
              zip(('temperatura', 'intensidade', 'profundidade'), TRAITS)]
    contrast = colors.normalize(observations.get('contraste_observado'))
    details = [value for value in values if value]
    emphasis = ''
    if details:
        emphasis = 'Priorize tons ' + ' e '.join(filter(None, (', '.join(details[:-1]), details[-1]))) + '. '
    use = 'Combine as cores da sua cartela nos looks.'
    if contrast in ('baixo', 'medio', 'alto'):
        label = 'médio' if contrast == 'medio' else contrast
        use = f'Experimente combinações de {label} contraste.'
    return f'{name}. {emphasis}{use}'


def context(con, sid, number=41):
    row, project, confirmed, item = colors.scope(con, sid)
    series_page = number in look_series.PAGES and 'look_series' in project
    if not series_page and number not in (41,47) and (number not in chromatic_layout.HEADINGS or not any(
            layer['id']==f'guia-p{number}-v001' and layer['asset']!='original' and
            (layer.get('slot') or {}).get('state')=='filled' for layer in project['pages'][number-1]['graphics'])):
        raise HTTPException(404, 'Página de looks indisponível neste projeto.')
    eligible = frames(project,number)
    if not eligible:
        raise HTTPException(404, 'Molduras de looks indisponíveis neste projeto.')
    if not confirmed or not item:
        return row, eligible, None
    entry = colors.palette_asset(colors.CATALOG, item['id'])[0]
    ficha = con.execute('SELECT body FROM sessions WHERE id=? AND consultant_id=?', (sid, row['owner'])).fetchone()
    session = json.loads(ficha['body'])
    note = orientation(entry['name'], session.get('avaliacao', {}).get('teste_coloracao') or {})
    gender = 'man' if colors.normalize(session.get('modo')) in ('masculino', 'masc', 'm', 'male') else 'woman'
    if number == 41:
        pairs = combinations(project, entry)
        selection = ()
    elif series_page:
        selection = (entry['colors'][number - look_series.FIRST],)
        pairs = [selection] * 3
    elif number == 47:
        neutral, analogous, monochromatic = combinations(project,entry)
        pairs = (analogous,monochromatic,neutral)
        selection = ()
    else:
        index = {43:2, 44:1}.get(number)
        approved = confirmed_pair(project,entry,index) if index is not None else ()
        selection = chromatic_layout.palette_match(number,entry['colors'],approved)
        pairs = [selection]*3
    key = sha256(json.dumps([entry['asset'], note, gender, pairs] + ([number] if number!=41 else []),
                            ensure_ascii=False).encode()).hexdigest()
    return row, eligible, {'palette': entry['asset'], 'name': entry['name'], 'note': note,
                           'key': key, 'gender': gender, 'pairs': dict(zip(look_slots(number), pairs)),
                           'page': number, 'colors': selection, 'pending': number in chromatic_layout.HEADINGS and not selection}


def find_looks(mode, pair, *, compact=False, profile=None):
    terms = ['white'] if tuple(pair) == ('#FFFFFF',) else list(dict.fromkeys(tone(color) for color in pair))
    color_tags = tuple(dict.fromkeys(word for term in terms for word in (term, *COLOR_WORDS.get(term, ()))))
    synonyms = {**PERSON, terms[0]: color_tags}

    def match(record):
        if record.get('category') not in (None, '', 'photograph'):
            return None
        result = catalog.describe(record, {'person': mode, 'color': terms[0]}, subject=FASHION, synonyms=synonyms)
        if not result or not EDITORIAL_TITLE.search(result['title']) or UNSUITABLE.search(result['title']):
            return None
        if profile and not OPENING_EVIDENCE[profile].search(' '.join([result['title'], *[
                str(tag.get('name','')) for tag in (record.get('tags') or []) if isinstance(tag,dict)]])):
            return None
        return result

    queries = (' '.join((mode, *terms, 'fashion outfit')), f'{mode} {terms[0]} outfit',
               f'{mode} fashion outfit', 'street style')
    if profile:
        queries = tuple(' '.join((mode,*terms,brief)) for brief in OPENING_QUERIES[profile])
    ranked = []
    seen = set()
    targets = [ImageColor.getrgb(color) for color in pair]
    for query in dict.fromkeys(queries[:2] if compact else queries):
        for reference, body in catalog.fetch_matches(query, match, limit=6):
            if reference['source_url'] in seen:
                continue
            seen.add(reference['source_url'])
            with Image.open(BytesIO(body)) as source:
                if source.height < source.width:
                    continue
                w, h = source.size
                pixels = source.convert('RGB').crop((w//4, h//5, 3*w//4, 9*h//10)).resize((24, 32)).get_flattened_data()
            amounts = [0]*len(targets)
            if len(set(targets)) == 1:
                count = sum(sum((a-b)**2 for a, b in zip(pixel, targets[0])) <= 65**2 for pixel in pixels)
                amounts = [count]*len(targets)
            else:
                for pixel in pixels:
                    distances = [sum((rgb-target_rgb)**2 for rgb,target_rgb in zip(pixel,target)) for target in targets]
                    best = min(range(len(distances)),key=distances.__getitem__)
                    if distances[best] <= 65**2:
                        amounts[best] += 1
            if min(amounts) >= len(pixels)*.025:
                ranked.append((min(amounts), sum(amounts), reference, body))
        if len(ranked) >= catalog.MAX_SUGGESTIONS:
            break
    ranked.sort(key=lambda item: item[:2], reverse=True)
    return [(reference, catalog.attach_source(body, reference, transparent=False))
            for _, _, reference, body in ranked[:catalog.MAX_SUGGESTIONS]]


# Agrupa molduras com as mesmas cores na mesma conta durante a conferência.
_harmony_queries = OrderedDict()
_harmony_lock = Lock()


def cached_harmony(owner, plan, pair, profile=None):
    key = (owner, plan['palette'], plan['gender'], tuple(pair), profile)
    with _harmony_lock:
        now = monotonic()
        for expired in [k for k,(expires,item) in _harmony_queries.items() if expires<=now and item.done()]:
            del _harmony_queries[expired]
        if key in _harmony_queries:
            _, result = _harmony_queries[key]
            _harmony_queries.move_to_end(key)
            leader = False
        else:
            while len(_harmony_queries)>=8:
                completed = next((k for k,(_,item) in _harmony_queries.items() if item.done()), None)
                if completed is None:
                    raise HTTPException(503, 'Há outras buscas em andamento. Tente novamente.')
                del _harmony_queries[completed]
            result = Future()
            _harmony_queries[key] = (now+300,result)
            leader = True
    if leader:
        try:
            context_options = {'profile':profile} if profile else {}
            result.set_result(find_looks(plan['gender'],pair,compact=True,**context_options))
        except Exception as exc:
            result.set_exception(exc)
            with _harmony_lock:
                _harmony_queries.pop(key,None)
    return result.result()


def batch_key(row, plan, slot):
    return f"{row['id']}:p{plan['page']}:{row['revision']}:{plan['key']}:{slot}"


@router.get('/tones')
def series_tones(sid: str):
    with projects.connect() as con:
        _, project, confirmed, item = colors.scope(con, sid)
        if 'look_series' not in project and project['visual_model']['id'] != standard_layout.PRODUCT_ID:
            raise HTTPException(404, 'Páginas por cor indisponíveis neste projeto.')
    entry = colors.palette_asset(colors.CATALOG, item['id'])[0] if confirmed and item else None
    return {'series': look_series.palette_spec(entry) if entry else None}


@router.get('')
def options(sid: str, page: int = 41):
    with projects.connect() as con:
        row, eligible, plan = context(con, sid, page)
        legacy_opening = page == 47 and projects.response(con, row)['project']['visual_model']['id'] != standard_layout.PRODUCT_ID
    result = {'plan':plan}
    if legacy_opening:
        art = chromatic_layout.artwork()
        result['originals'] = {slot:art['looks-'+chromatic_layout.LOOK_OPENING[slot][0]][0] for slot in eligible}
    return result


@router.post('/search')
def search(sid: str, slot: str, criteria: str, page: int = 41):
    with projects.connect() as con:
        row, eligible, plan = context(con, sid, page)
        if slot not in eligible:
            raise HTTPException(404, f'Moldura indisponível na página {page}.')
        if not plan or plan['key'] != criteria:
            raise HTTPException(409, 'A ficha ou as combinações mudaram. Atualize a página.')
    pair = plan['pairs'][slot]
    if not pair:
        return catalog.remember(batch_key(row,plan,slot), [])
    profile = chromatic_layout.LOOK_OPENING[slot][0] if page == 47 else None
    found = find_looks(plan['gender'],pair) if page==41 else cached_harmony(row['owner'],plan,pair,profile)
    return catalog.remember(batch_key(row,plan,slot),found)


@router.post('/apply', status_code=201)
def apply(sid: str, request: Approval, page: int = 41):
    with projects.connect() as con:
        resources.schema(con)
        con.execute('BEGIN IMMEDIATE')
        row, eligible, plan = context(con, sid, page)
        if not plan or plan['pending'] or request.criteria != plan['key'] or request.expected_revision != row['revision']:
            raise HTTPException(409, 'A cartela, as combinações ou a revisão mudaram.')
        if (page == 47 or page in look_series.PAGES) and len(request.selections) != 1:
            raise HTTPException(422, 'Confirme uma foto por vez.')
        if set(request.selections) - eligible.keys():
            raise HTTPException(404, f'Moldura indisponível na página {page}.')
        media = {}
        with catalog.batch_lock:
            for slot, choice in request.selections.items():
                batch = catalog.batches.get(choice.batch)
                if not batch or batch.project != batch_key(row, plan, slot) or batch.expires <= monotonic():
                    raise HTTPException(404, 'Sugestão expirada. Refazer a busca nesta moldura.')
                body = batch.assets.get(choice.candidate)
                if body is None:
                    raise ValueError('A sugestão não pertence à busca desta moldura.')
                media[slot] = (choice.candidate + '.png', body)
        if len({name for name, _ in media.values()}) != len(media):
            raise ValueError('Escolha looks diferentes para cada moldura.')
        for name, body in media.values():
            resources.put(con, row['id'], name, body, 'image/png')
        return {'assets': {slot: name for slot, (name, _) in media.items()}}
