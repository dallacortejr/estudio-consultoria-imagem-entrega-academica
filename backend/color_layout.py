"""Conteúdo padrão das páginas 38 a 41 do Exemplo 4."""
from . import standard_layout

import re

UNIVERSALS = {
    1: '#F05B7E', 2: '#ED1C24', 3: '#F1EACF', 5: '#A39382',
    7: '#099051', 8: '#005C2D', 9: '#636D9B', 10: '#1C3A5C',
    11: '#009990', 12: '#005456', 13: '#605095', 14: '#6F1847',
}
UNIVERSAL_REFERENCE = (
    'As chamadas cores universais são referências do método para ampliar as combinações. '
    'Experimente esses tons considerando sua cartela, seu contraste e o efeito que deseja criar.'
)
PAIR_LABELS = ('Neutro claro com colorido claro', 'Matizes vizinhas', 'Monocromático')
STANDARD_TEXTS = {
    38: ('CORES UNIVERSAIS', UNIVERSAL_REFERENCE),
    39: ('COMO COMBINAR SUAS CORES', *PAIR_LABELS),
    40: ('CORES PARA EVITAR',),
    41: ('CORES PARA ABUSAR',),
}
PALETTE_ASSET = re.compile(r'[a-f0-9]{64}\.png')
MAX_OBSERVATION = 160


def set_text(field, value):
    field['category'] = 'padrao_consultora'
    field['content'] = {'type': 'doc', 'content': [{'type': 'paragraph', 'content': [
        {'type': 'text', 'text': value},
    ]}]}


def universal_layer(layer):
    number = int(layer['id'][-3:])
    if number in UNIVERSALS:
        layer.update(kind='ellipse', fill=UNIVERSALS[number], stroke='none',
                     name='Cor universal · ' + UNIVERSALS[number])
    elif number in (4, 6):
        layer.update(kind='ellipse', fill='none', stroke='#737373', strokeWidth=.16,
                     name='Contorno da amostra clara')
    elif number in (15, 16):
        layer.update(kind='rect', fill='#FFFFFF', stroke='none', colorDecoration='sparkle',
                     name='Estrela do título')
    elif number == 17:
        layer.update(kind='rect', fill='none', stroke='#737373', strokeWidth=.3,
                     colorDecoration='outline', name='Contorno do título de cores universais')
    else:
        return
    layer.update(asset='shape', visible=True, locked=True, colorUniversal=True)
    layer['slot']['state'] = 'filled'


def layout_looks(page):
    """Aplica o enquadramento e a tipografia aprovados à página 41."""
    if page['number'] != 41:
        raise ValueError('A composição de looks é exclusiva da página 41.')
    fields = {field['id']: field for field in page['fields']}
    for number, size in ((1, 36), (2, 22), (3, 24)):
        field = fields[f'guia-p41-t{number:03}']
        field.update(x=55, align='left', fontFamily='Montserrat', fontSize=size, bold=number != 3)
    fields['guia-p41-t003'].update(y=46.7, height=37, originalFont='Montserrat-Regular')

    frames = {frame['id']: frame for frame in page['images']}
    # Janela visível do PDF original, com largura unificada e sangria até o fim da folha.
    for number, x in enumerate((89.59, 207.86, 325.87), 1):
        frames[f'guia-p41-i{number:03}'].update(
            x=x, y=84.45, width=114.57, height=201.3, fit='cover', zoom=1, panX=0, panY=0,
        )


def activate(project):
    for number, values in STANDARD_TEXTS.items():
        page = project['pages'][number-1]
        for index, text in enumerate(values, 2):
            field = next(item for item in page['fields'] if item['id'] == f'guia-p{number}-t{index:03}')
            set_text(field, text)
        if number == 41:
            layout_looks(page)
        for index, layer in enumerate(page['graphics']):
            if number == 38:
                universal_layer(layer)
            elif number == 39:
                layer['name'] = f'{PAIR_LABELS[index//2]} · cor {index%2+1}'
                layer['slot']['role'] = 'referencia_sugerida'
            elif number == 40:
                layer['name'] = f'Cor com ressalva · exemplo {index+1}'
                layer['slot']['role'] = 'referencia_sugerida'


def validate(project, require):
    if 'color_pages' not in project:
        return
    require((project.get('visual_model') or {}).get('id') in standard_layout.EXAMPLE_4_FAMILY and len(project['pages']) == 69)
    data = project['color_pages']
    require(isinstance(data, dict) and set(data) <= {'combinations','cautions','looks',*(f'looks_{n}' for n in range(43,55))})
    for kind, record in data.items():
        require(isinstance(record, dict))
        keys = {'palette', 'observations'} if kind == 'cautions' else {'palette'}
        is_look = kind.startswith('looks')
        if is_look:
            keys |= {'criteria', 'images'}
        require(set(record) == keys)
        require(isinstance(record['palette'], str) and bool(PALETTE_ASSET.fullmatch(record['palette'])))
        if is_look:
            page = 41 if kind == 'looks' else int(kind.split('_')[1])
            require(isinstance(record['criteria'], str) and bool(re.fullmatch(r'[a-f0-9]{64}', record['criteria'])))
            slot_pattern = r'guia-p47-iu-(?:esquerda|centro|direita)' if page==47 else fr'guia-p{page}-i00[1-3]'
            require(isinstance(record['images'], dict) and all(re.fullmatch(slot_pattern, key)
                    and isinstance(value, str) and bool(PALETTE_ASSET.fullmatch(value))
                    for key, value in record['images'].items()))
        if kind == 'cautions':
            values = record['observations']
            require(isinstance(values, list) and len(values) == 4
                    and all(isinstance(value, str) and len(value) <= MAX_OBSERVATION for value in values))
