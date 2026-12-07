"""Composições e critérios de decotes e óculos do Exemplo 4."""
import re

from . import haircut_references as catalog

# Recortes visíveis do PDF de referência, em pontos de uma página de 1440 × 810.
FRAMES = {
    22: (
        ('neckline', 'Decote em uso — exemplo 1', (844.9, 145.8, 1098.4, 466.0)),
        ('neckline', 'Decote em uso — exemplo 2', (1105.9, 145.8, 1358.6, 466.0)),
        ('neckline', 'Decote em uso — exemplo 3', (844.9, 472.9, 1098.4, 793.2)),
        ('neckline', 'Decote em uso — exemplo 4', (1105.9, 472.9, 1358.6, 793.2)),
    ),
    23: (
        ('glasses', 'Formato e proporção — exemplo 1', (834.2, 245.4, 1098.2, 483.9)),
        ('glasses', 'Formato e proporção — exemplo 2', (1105.7, 245.4, 1369.7, 483.9)),
        ('glasses', 'Formato e proporção — exemplo 3', (834.2, 492.4, 1098.2, 766.2)),
        ('glasses', 'Formato e proporção — exemplo 4', (1105.7, 492.4, 1369.7, 766.2)),
    ),
    24: (
        ('low', 'Baixo contraste — exemplo 1', (823.7, 521.1, 1087.7, 759.6)),
        ('low', 'Baixo contraste — exemplo 2', (1095.2, 521.1, 1359.2, 759.6)),
        ('high', 'Contraste médio ou alto — exemplo 1', (823.7, 232.2, 1087.7, 505.9)),
        ('high', 'Contraste médio ou alto — exemplo 2', (1095.2, 232.2, 1359.2, 505.9)),
    ),
}
SLOTS = {
    page: {f'guia-p{page}-i{i:03d}': frame[:2] for i, frame in enumerate(frames, 1)}
    for page, frames in FRAMES.items()
}
ANY = ('Sem preferência', ())
NECKLINE = {
    'shape': ('Formato', {
        'v': ('Em V', ('v-neck', 'v neck', 'plunging v')),
        'square': ('Quadrado', ('square neck', 'square neckline')),
        'round': ('Redondo', ('round neck', 'scoop neck', 'crew neck')),
        'sweetheart': ('Coração', ('sweetheart neckline', 'sweetheart neck')),
        'halter': ('Frente única', ('halter neck', 'halter neckline', 'halter')),
        'off-shoulder': ('Ombro a ombro', ('off the shoulder', 'off-the-shoulder', 'bardot')),
    }),
    'depth': ('Profundidade', {
        'any': ANY,
        'shallow': ('Raso', ('shallow', 'high neck', 'high-neck', 'high neckline')),
        'medium': ('Médio', ('medium depth', 'mid depth', 'medium neckline')),
        'deep': ('Profundo', ('deep', 'plunging', 'low cut', 'low-cut')),
    }),
}
GLASSES = {
    'shape': ('Formato', {
        'any': ANY,
        'cat-eye': ('Gatinho', ('cat eye', 'cat-eye', 'cateye')),
        'rectangular': ('Retangular', ('rectangular', 'rectangle')),
        'round': ('Redondo', ('round', 'rounded', 'circular')),
        'square': ('Quadrado', ('square',)),
        'aviator': ('Aviador', ('aviator', 'pilot')),
    }),
    'size': ('Proporção', {
        'any': ANY,
        'narrow': ('Estreita', ('narrow', 'small', 'petite')),
        'balanced': ('Média', ('medium', 'regular fit', 'standard fit')),
        'wide': ('Larga', ('wide', 'oversized', 'large')),
    }),
    'type': ('Tipo', {
        'optical': ('Grau', ('eyeglasses', 'eyeglass', 'spectacles', 'optical frames', 'optical glasses')),
        'sun': ('Sol', ('sunglasses', 'sun glasses', 'sunglass')),
    }),
}
COLOR = {
    'color': ('Cor da armação', {
        'black': ('Preta', ('black',)),
        'brown': ('Marrom', ('brown', 'chocolate')),
        'beige': ('Bege', ('beige', 'nude', 'sand')),
        'blue': ('Azul', ('blue', 'navy')),
        'red': ('Vermelha', ('red', 'burgundy', 'wine')),
        'clear': ('Incolor', ('transparent', 'clear')),
        'gold': ('Dourada', ('gold', 'golden')),
        'silver': ('Prateada', ('silver', 'silver tone')),
        'gray': ('Cinza', ('gray', 'grey')),
        'green': ('Verde', ('green', 'olive')),
        'tortoise': ('Tartaruga', ('tortoiseshell', 'tortoise shell')),
    }),
    'finish': ('Acabamento', {
        'any': ANY,
        'matte': ('Fosco', ('matte', 'mat finish', 'satin')),
        'glossy': ('Brilhante', ('glossy', 'shiny', 'polished')),
        'transparent': ('Translúcido', ('translucent', 'transparent', 'clear')),
        'metallic': ('Metálico', ('metallic', 'metal frame', 'metal')),
    }),
}
FILTERS = {22: {'neckline': NECKLINE}, 23: {'glasses': GLASSES}, 24: {'high': COLOR, 'low': COLOR}}
GARMENT = re.compile(r'\b(?:dress(?:es)?|blouse(?:s)?|top(?:s)?|gown(?:s)?|shirt(?:s)?|outfit(?:s)?|neckline(?:s)?)\b', re.I)
EYEWEAR = re.compile(r'\b(?:eye[ -]?glasses|glasses|spectacles|eyewear|sunglasses?|optical frames?)\b', re.I)
OTHER_SUBJECT = re.compile(r'\b(?:museum|engraving|sketch|clip art|liqueur|wine glasses|drinking glasses|glasses case)\b', re.I)


def configure_background(page, *, centered_on=None):
    background = f'guia-p{page["number"]:02}-v001'
    rectangle = next(item for item in page['graphics'] if item['id'] == background)
    rectangle.update(name='Fundo dourado dos acessórios' if page['number'] == 21 else 'Fundo dourado arredondado',
                     visible=True, locked=True, asset='shape', kind='rect')
    if centered_on is not None:
        rectangle.update(width=223.49613410101995, height=156.32516954210064)
        rectangle['x'] = centered_on['x'] + (centered_on['width'] - rectangle['width']) / 2
        rectangle['y'] = centered_on['y'] + (centered_on['height'] - rectangle['height']) / 2
    rectangle['slot']['state'] = 'filled'
    page['layers'].remove(background)
    page['layers'].insert(0, background)


def text_field(page, index, value):
    field = next(item for item in page['fields'] if item['id'] == f'guia-p{page["number"]:02}-t{index:03}')
    field['category'] = 'padrao_consultora'
    field['content'] = {
        'type': 'doc', 'content': [{'type': 'paragraph', 'content': [{'type': 'text', 'text': value}]}],
    }


def activate(project):
    mm = 25.4 / 72
    for number, frames in FRAMES.items():
        page = project['pages'][number - 1]
        configure_background(page)
        text_field(page, 2, 'DETALHAMENTO')
        text_field(page, 3, 'DECOTES' if number == 22 else 'ÓCULOS')
        images = {item['id']: item for item in page['images']}
        for index, (_, name, (left, top, right, bottom)) in enumerate(frames, 1):
            images[f'guia-p{number}-i{index:03}'].update(name=name, x=left*mm, y=top*mm,
                width=(right-left)*mm, height=(bottom-top)*mm)


def options(page):
    return {
        group: [
            {'key': key, 'label': label, 'values': {name: option[0] for name, option in values.items()}}
            for key, (label, values) in fields.items()
        ]
        for group, fields in FILTERS[page].items()
    }


def criteria(page, kind, values):
    fields = FILTERS[page].get(kind)
    if fields is None or fields.keys() != values.keys():
        raise ValueError('Selecione os critérios da moldura desta página.')
    chosen = {}
    for key, value in values.items():
        option = fields[key][1].get(value)
        if option is None:
            raise ValueError('Selecione os critérios disponíveis no editor.')
        if option[1]:
            chosen[key] = option[1]
    return chosen


def find_references(page, kind, values):
    chosen = criteria(page, kind, values)
    subject = GARMENT if page == 22 else EYEWEAR
    noun = 'dress' if page == 22 else 'eyeglasses'
    if page == 23 and values['type'] == 'sun':
        noun = 'sunglasses'
    terms = {key: names[0] for key, names in chosen.items()}
    synonyms = {names[0]: names[1:] for names in chosen.values()}

    def match(record):
        if isinstance(record, dict):
            title = catalog.clean_label(record.get('title'), 130)
            if not subject.search(title) or OTHER_SUBJECT.search(title):
                return None
        return catalog.describe(record, terms, subject=subject, synonyms=synonyms)

    keywords = [value for key, value in terms.items() if key != 'type']
    found = catalog.fetch_matches(' '.join([*keywords, noun]), match, limit=catalog.MAX_SUGGESTIONS)
    if not found and keywords:
        alternate = 'neckline' if page == 22 else 'glasses'
        found = catalog.fetch_matches(f'{keywords[0]} {alternate}', match, limit=catalog.MAX_SUGGESTIONS)
    return [(reference, catalog.attach_source(body, reference, transparent=False)) for reference, body in found]
