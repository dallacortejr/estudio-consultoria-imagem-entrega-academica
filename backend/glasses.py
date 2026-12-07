"""Comparação de armações da página 25. A composição facial é local no editor."""
import base64
from io import BytesIO
import json
import re

from fastapi import APIRouter, HTTPException, Request
from PIL import Image, ImageChops
from pydantic import BaseModel, ConfigDict

from . import face_references, haircut_references as catalog, standard_layout
from . import visual_projects as projects, visual_resources as resources

router = APIRouter(prefix='/sessions/{sid}/visual-project/glasses')
PAGE = 25
FRAME = (760, 880)
IDS = ('guia-p25-i001', 'guia-p25-i002')
FIELDS = ('guia-p25-t004', 'guia-p25-t005')
DESIGNS = {
    'any': ('Sem preferência', ()),
    'angular': ('Linhas angulares', ('angular', 'rectangular', 'square', 'geometric')),
    'soft': ('Linhas suaves', ('round', 'oval', 'rounded')),
    'minimal': ('Linhas discretas', ('rimless', 'thin frame', 'minimal', 'wire frame')),
    'pronounced': ('Contorno marcado', ('thick frame', 'bold', 'chunky', 'full rim')),
}
FILTERS = {
    'shape': {**face_references.GLASSES['shape'][1], 'oval': ('Oval', ('oval',))},
    'design': DESIGNS,
    'color': {
        'any': face_references.ANY, **face_references.COLOR['color'][1],
        'dark': ('Escura', ('dark', 'black', 'navy', 'dark brown')),
        'light': ('Clara', ('light', 'beige', 'transparent', 'clear', 'cream')),
    },
}


class Search(BaseModel):
    model_config = ConfigDict(extra='forbid')
    shape: str
    design: str
    color: str


def activate(project):
    page = project['pages'][PAGE - 1]
    for item, x in zip(page['images'], (161, 249)):
        item.update(x=x, y=109.75, width=152, height=176, fit='contain')
    for field_id, x, align, letter in zip(FIELDS, (52, 397), ('left', 'right'), ('A', 'B')):
        field = next(item for item in page['fields'] if item['id'] == field_id)
        field.update(x=x, y=82, width=101, height=130, align=align, fontSize=20, lineHeight=1.28)
        field['content'] = {'type': 'doc', 'content': [
            {'type': 'paragraph', 'content': [{'type': 'text', 'text': f'Armação {letter}', 'marks': [{'type': 'bold'}]}]},
        ]}


def scope(con, sid):
    row = resources.scope(con, sid)
    project = projects.response(con, row)['project']
    if (project.get('visual_model') or {}).get('id') not in standard_layout.EXAMPLE_4_FAMILY or len(project['pages']) != 69:
        raise HTTPException(404, 'Comparação disponível na página 25 do Exemplo 4.')
    page = project['pages'][PAGE - 1]
    slots = {i['id']: i for i in page['images'] if i['id'] in IDS and i['id'] == i['sourceId']
             and (i.get('slot') or {}).get('role') == 'foto_cliente' and not i['locked'] and i['slot']['state'] != 'excluded'}
    if page['locked'] or len(slots) != 2:
        raise HTTPException(404, 'As duas molduras da página 25 não estão disponíveis.')
    return row, slots


def candidate_frame(body):
    """Conserva a armação e verifica duas aberturas de lente no recorte."""
    with Image.open(BytesIO(body)) as raw:
        rgba = raw.convert('RGBA')
    rgba.thumbnail((800, 400), Image.Resampling.LANCZOS)
    alpha = rgba.getchannel('A')
    if alpha.getextrema()[0] >= 245:
        # Fotos de produto só entram com fundo claro e uniforme.
        spots = [rgba.getpixel((x, y))[:3] for x, y in [(0, 0), (rgba.width-1, 0), (0, rgba.height-1), (rgba.width-1, rgba.height-1)]]
        color = tuple(round(sum(spot[n] for spot in spots)/4) for n in range(3))
        if min(color) < 225 or any(abs(spot[n]-color[n]) > 13 for spot in spots for n in range(3)):
            raise ValueError('Fundo incompatível para a sobreposição.')
        rgb = rgba.convert('RGB')
        distance = ImageChops.difference(rgb, Image.new('RGB', rgb.size, color))
        a, b, c = distance.split()
        rgba.putalpha(ImageChops.lighter(ImageChops.lighter(a, b), c).point(
            lambda change: max(0, min(255, (change-16)*9))))
        alpha = rgba.getchannel('A')
    bounds = alpha.point(lambda x: 255 if x >= 65 else 0).getbbox()
    if not bounds:
        raise ValueError('Armação sem contorno visível.')
    rgba = rgba.crop(bounds)
    width, height = rgba.size
    if width < 120 or not 1.65 <= width/height <= 6:
        raise ValueError('Use uma vista frontal de armação.')
    alpha = rgba.getchannel('A')
    for center in (.25, .75):
        lens = alpha.crop((int(width*(center-.10)), int(height*.31), int(width*(center+.10)), int(height*.66)))
        if sum(lens.histogram()[:48]) < lens.width*lens.height*.65:
            raise ValueError('As lentes precisam deixar os olhos visíveis.')
    if sum(alpha.histogram()[90:]) < width*height*.06:
        raise ValueError('Contorno pouco visível.')
    stream = BytesIO()
    rgba.save(stream, format='PNG')
    return stream.getvalue()


def find_frames(criteria):
    terms = {}
    aliases = {}
    for key, value in criteria.model_dump().items():
        option = FILTERS[key].get(value)
        if option is None:
            raise ValueError('Selecione os critérios de armação disponíveis no editor.')
        if option[1]:
            main, *alternatives = option[1]
            terms[key] = main
            aliases[main] = alternatives

    def match(record):
        if not isinstance(record, dict):
            return None
        title = catalog.clean_label(record.get('title'), 130)
        if face_references.OTHER_SUBJECT.search(title) or re.search(r'\bsunglasses\b', title, re.I):
            return None
        return catalog.describe(record, terms, subject=face_references.EYEWEAR, synonyms=aliases)

    query = ' '.join([*terms.values(), 'eyeglasses'])
    ready = []
    seen = set()
    for keywords in (query, ' '.join([*terms.values(), 'glasses'])):
        for descriptor, body in catalog.fetch_matches(keywords, match):
            if descriptor['source_url'] in seen:
                continue
            seen.add(descriptor['source_url'])
            try:
                ready.append((descriptor, catalog.attach_source(candidate_frame(body), descriptor)))
            except (ValueError, OSError):
                continue
            if len(ready) == catalog.MAX_SUGGESTIONS:
                return ready
        if ready:
            break
    return ready


@router.get('/options')
def options(sid: str):
    with projects.connect() as con:
        scope(con, sid)
    return {key: {name: value[0] for name, value in choices.items()} for key, choices in FILTERS.items()}


@router.post('/search')
def search(sid: str, criteria: Search):
    with projects.connect() as con:
        row, _ = scope(con, sid)
    return catalog.remember(f'{row["id"]}:eyeglass-fitting', find_frames(criteria))


def decode_portrait(value):
    try:
        if not isinstance(value, str):
            raise ValueError()
        body = base64.b64decode(value, validate=True)
        info = resources.inspect_image(body)
        with Image.open(BytesIO(body)) as image:
            if image.size != FRAME or image.mode != 'RGBA' or image.format != 'PNG':
                raise ValueError()
            red, green, blue, alpha = image.split()
            if (alpha.getextrema()[0] != 0 or alpha.getextrema()[1] < 235
                    or ImageChops.difference(red, green).getbbox() or ImageChops.difference(red, blue).getbbox()):
                raise ValueError()
        return body, info
    except (OSError, TypeError, ValueError) as exc:
        raise ValueError('Prepare o retrato monocromático com fundo transparente na página 25.') from exc


@router.post('/assets', status_code=201)
async def apply(sid: str, request: Request):
    with projects.connect() as con:
        scope(con, sid)
    try:
        data = json.loads(await resources.limited_body(request, 12 * 1024 * 1024))
    except (ValueError, RecursionError) as exc:
        raise ValueError('Dados da comparação inválidos.') from exc
    if (not isinstance(data, dict) or set(data) != {'expected_revision', 'selections'}
            or type(data['expected_revision']) is not int or not isinstance(data['selections'], dict)
            or not data['selections'] or not data['selections'].keys() <= set(IDS)):
        raise ValueError('Selecione as molduras e confira a comparação.')
    prepared = {}
    for slot, value in data['selections'].items():
        if (not isinstance(value, dict) or set(value) != {'mode', 'portrait'}
                or value['mode'] not in ('real', 'simulation')):
            raise ValueError('Confirme o tipo de foto da moldura.')
        body, info = decode_portrait(value['portrait'])
        prepared[slot] = (body, info['filename'], value['mode'])
    if len({item[1] for item in prepared.values()}) != len(prepared):
        raise ValueError('As armações precisam de prévias diferentes.')
    with projects.connect() as con:
        resources.schema(con)
        con.execute('BEGIN IMMEDIATE')
        row, slots = scope(con, sid)
        if row['revision'] != data['expected_revision']:
            raise HTTPException(409, 'A revisão mudou. Reabra e confira a página 25.')
        for slot, (body, filename, mode) in prepared.items():
            image = slots[slot]
            has_real_photo = (image['asset'] != 'original' and image['slot']['state'] != 'unused'
                              and (image['visible'] or image['slot']['state'] == 'filled')
                              and image.get('fitting', {}).get('mode') != 'simulation')
            if mode == 'simulation' and has_real_photo:
                raise HTTPException(409, 'A moldura já tem uma foto. Preserve a foto real ou escolha outra moldura.')
            resources.put(con, row['id'], filename, body, 'image/png')
    return {'assets': {slot: {'asset': name, 'mode': mode} for slot, (_, name, mode) in prepared.items()}}
