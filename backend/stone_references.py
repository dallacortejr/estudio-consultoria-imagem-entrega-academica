"""Search and prepare a local cutout for a single stone on page 61."""
from hashlib import sha256
from io import BytesIO
from statistics import median
from time import monotonic
import json
import re

from fastapi import APIRouter, HTTPException
from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageOps
from pydantic import BaseModel, ConfigDict, Field

from . import haircut_references as catalog, personal_color, standard_layout
from . import visual_projects as projects, visual_resources as resources

router = APIRouter(prefix='/sessions/{sid}/visual-project/stones')
SLOTS = {f'guia-p61-i{i:03}' for i in range(1, 5)}
STONES = {
    'rose quartz': ('quartzo rosa',), 'green agate': ('agata verde', 'blue green agate'),
    'pink tourmaline': ('turmalina rosa', 'rubellite'), 'amethyst': ('ametista', 'amethyste'),
    'aquamarine': ('agua marinha',), 'sapphire': ('safira',), 'emerald': ('esmeralda',),
    'ruby': ('rubi',), 'diamond': ('diamante',), 'garnet': ('granada',),
    'moonstone': ('pedra da lua',), 'labradorite': ('labradorita',), 'opal': ('opala',),
    'pearl': ('perola',), 'topaz': ('topazio',), 'onyx': ('onix',),
    'citrine': ('citrino',), 'jade': ('jadeita',), 'turquoise': ('turquesa',),
    'agate': ('agata',), 'quartz': ('quartzo',), 'tourmaline': ('turmalina',),
}
HINTS = {
    'lilac': ('lilas', 'lavanda'), 'blue': ('azul',), 'green': ('verde',),
    'pink': ('rosa', 'rosada'), 'purple': ('roxo', 'roxa', 'violeta'),
    'white': ('branco', 'branca'), 'gray': ('cinza',), 'black': ('preto', 'preta'),
    'rough': ('bruto', 'bruta', 'cristal'), 'faceted': ('lapidada', 'lapidado', 'facetada', 'facetado', 'facetas'),
    'polished': ('polida', 'polido'), 'cabochon': ('cabochao',),
    'translucent': ('translucida', 'translucido'),
}
OTHER_SUBJECTS = re.compile(
    r'\b(?:ring|earrings?|necklace|bracelet|pendant|jewelry|jewellery|collection|collage|'
    r'flowers?|orchid|aquarium|hotel|pool|wallpaper|engraving|censer|visit)\b', re.I)
ROUGH = re.compile(r'\b(?:rough|uncut|raw|cluster|crystal points)\b', re.I)
FACETED = re.compile(r'\b(?:faceted|facet cut)\b', re.I)


class Criteria(BaseModel):
    model_config = ConfigDict(extra='forbid')
    slot: str = Field(max_length=20)
    description: str = Field(min_length=2, max_length=120)


class Approval(BaseModel):
    model_config = ConfigDict(extra='forbid')
    criteria: Criteria
    batch: str = Field(min_length=8, max_length=80)
    candidate: str = Field(pattern=r'^[0-9a-f]{64}$')
    expected_revision: int = Field(ge=1)


def search_terms(description):
    normalized = personal_color.normalize(description.replace('-', ' '))
    subject = next((key for key, synonyms in STONES.items()
                    if any(catalog.phrase(normalized, option) for option in (key, *synonyms))), None)
    if not subject:
        raise ValueError('Informe uma pedra reconhecida, como ágata verde, ametista, quartzo rosa ou água-marinha.')
    hints = tuple(key for key, synonyms in HINTS.items()
                  if key not in subject.split() and any(catalog.phrase(normalized, word) for word in synonyms))
    return subject, hints


def context(con, sid, criteria):
    row = resources.scope(con, sid)
    project = projects.response(con, row)['project']
    if ((project.get('visual_model') or {}).get('id') not in standard_layout.EXAMPLE_4_FAMILY
            or len(project['pages']) != 69 or criteria.slot not in SLOTS):
        raise HTTPException(404, 'Moldura de pedras indisponível.')
    page = project['pages'][60]
    if page['locked'] or not any(
        item['id'] == criteria.slot and item['sourceId'] == criteria.slot and not item['locked']
        and item.get('slot', {}).get('role') == 'referencia_sugerida'
        and item['slot']['state'] not in ('excluded', 'unused')
        for item in page['images']
    ):
        raise HTTPException(404, 'Moldura de pedras indisponível.')
    terms = search_terms(criteria.description)
    identity = sha256(json.dumps(['stones', row['id'], row['revision'], criteria.model_dump()],
                                ensure_ascii=False).encode()).hexdigest()
    return row, terms, identity


def has_clean_alpha(alpha):
    width, height = alpha.size
    clear = alpha.histogram()[0]
    solid = alpha.point(lambda value: 255 if value >= 200 else 0).getbbox()
    corners = ((0, 0), (width-1, 0), (0, height-1), (width-1, height-1))
    return (clear >= width*height*.06 and solid is not None
            and (solid[2]-solid[0])*(solid[3]-solid[1]) >= width*height*.05
            and all(alpha.getpixel(point) <= 5 for point in corners))


def cutout(body):
    """Keep existing alpha or remove only a uniform light backdrop connected to the edge."""
    with Image.open(BytesIO(body)) as original:
        image = original.convert('RGBA')
    alpha = image.getchannel('A')
    if not has_clean_alpha(alpha):
        if alpha.getextrema() != (255, 255):
            return None
        rgb = image.convert('RGB')
        width, height = rgb.size
        borders = ((0, 0, width, 1), (0, height-1, width, height),
                   (0, 0, 1, height), (width-1, 0, width, height))
        pixels = [pixel for box in borders for pixel in rgb.crop(box).get_flattened_data()]
        backdrop = tuple(round(median(channel)) for channel in zip(*pixels))
        if min(backdrop) < 182 or max(backdrop)-min(backdrop) > 28:
            return None
        similar = sum(max(abs(a-b) for a,b in zip(pixel, backdrop)) <= 18 for pixel in pixels)
        if similar < len(pixels)*.98:
            return None
        delta = ImageChops.difference(rgb, Image.new('RGB', rgb.size, backdrop))
        red, green, blue = delta.split()
        distance = ImageChops.lighter(red, ImageChops.lighter(green, blue))
        mask = distance.point(lambda value: 0 if value <= 22 else 255)
        padded = ImageOps.expand(mask, border=1, fill=0)
        ImageDraw.floodfill(padded, (0, 0), 127)
        opaque = padded.crop((1, 1, width+1, height+1)).point(lambda value: 0 if value == 127 else 255)
        bounds = opaque.getbbox()
        if not bounds:
            return None
        left, top, right, bottom = bounds
        if left < 2 or top < 2 or right > width-2 or bottom > height-2:
            return None
        if opaque.histogram()[255] < (right-left)*(bottom-top)*.48:
            return None
        alpha = opaque.filter(ImageFilter.GaussianBlur(.55))
        if not has_clean_alpha(alpha):
            return None
        image.putalpha(alpha)
    output = BytesIO()
    image.save(output, format='PNG')
    return output.getvalue()


def find_references(subject, hints):
    stone_words = '|'.join(map(re.escape, (subject, *STONES[subject])))
    subject_pattern = re.compile(r'\b(?:' + stone_words + r')\b', re.I)

    def match(record):
        if not isinstance(record, dict) or record.get('category') not in (None, '', 'photograph'):
            return None
        title = catalog.clean_label(record.get('title'), 130)
        if (OTHER_SUBJECTS.search(title) or ('rough' in hints and FACETED.search(title))
                or ('faceted' in hints and ROUGH.search(title) and not FACETED.search(title))):
            return None
        return catalog.describe(record, {}, subject=subject_pattern)

    found, seen = [], set()
    query_detail = ' '.join((subject, *hints, 'gemstone'))
    specimen = f'{subject} crystal cluster' if 'rough' in hints or subject == 'amethyst' else f'{subject} mineral specimen'
    queries = dict.fromkeys((query_detail, specimen, subject))
    for query in queries:
        for reference, image in catalog.fetch_matches(query, match, limit=6):
            if reference['source_url'] in seen:
                continue
            seen.add(reference['source_url'])
            cropped = cutout(image)
            if cropped:
                found.append((reference, catalog.attach_source(cropped, reference)))
                if len(found) == catalog.MAX_SUGGESTIONS:
                    return found
    return found


@router.post('/search')
def search(sid: str, request: Criteria):
    with projects.connect() as con:
        _, terms, identity = context(con, sid, request)
    return catalog.remember(identity, find_references(*terms))


@router.post('/apply', status_code=201)
def apply(sid: str, request: Approval):
    with projects.connect() as con:
        resources.schema(con)
        con.execute('BEGIN IMMEDIATE')
        row, _, identity = context(con, sid, request.criteria)
        if row['revision'] != request.expected_revision:
            raise HTTPException(409, 'A revisão mudou. Confira a pedra novamente.')
        with catalog.batch_lock:
            batch = catalog.batches.get(request.batch)
            if not batch or batch.project != identity or batch.expires <= monotonic():
                raise HTTPException(409, 'Busca expirada ou critérios alterados. Faça outra busca.')
            body = batch.assets.get(request.candidate)
        if body is None:
            raise HTTPException(404, 'A imagem não pertence a esta busca.')
        name = request.candidate + '.png'
        resources.put(con, row['id'], name, body, 'image/png')
    return {'asset': name}
