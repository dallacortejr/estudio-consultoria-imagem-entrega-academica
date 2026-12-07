"""Composição do círculo cromático e da abertura de looks do Exemplo 4."""
from colorsys import rgb_to_hls
from functools import cache
from hashlib import sha256
from itertools import combinations
from pathlib import Path

from PIL import ImageColor

from .color_layout import set_text

MIME = 'image/png'
ROOT = Path(__file__).with_name('chromatic-assets')
HEADINGS = {43: 'MONOCROMÁTICA', 44: 'ANÁLOGAS', 45: 'COMPLEMENTAR', 46: 'TRÍADE'}
GUIDANCE = {
    43: 'A coordenação monocromática usa variações de uma mesma cor. A continuidade de cor no look pode alongar visualmente a silhueta. Varie as texturas ou o claro e o escuro para dar ritmo à composição. Experimente também nos sapatos, na bolsa e nos acessórios.',
    44: 'A coordenação análoga usa cores vizinhas no círculo cromático. A proximidade entre os matizes mantém a continuidade visual, mesmo com cores diferentes. Uma cor pode dominar o look e as vizinhas podem aparecer nas outras peças ou nos acessórios.',
    45: 'A coordenação complementar usa cores em posições opostas no círculo cromático. O contraste entre as duas pode criar blocos de cor no look. Para um efeito mais discreto, mantenha uma como base e use a outra em uma peça menor ou nos acessórios.',
    46: 'A tríade combina três cores equidistantes no círculo cromático, formando um triângulo equilátero. Escolha uma delas como base e distribua as outras em detalhes, peças menores ou acessórios para dosar o contraste.',
}
# Caixas de recorte visíveis no Exemplo 4, na ordem coluna alta, foto superior e foto inferior.
FRAMES = {
    43: ((321.35, 28.58, 412.90, 285.75), (416.34, 28.58, 507.88, 158.75), (416.34, 162.19, 507.88, 285.75)),
    44: ((330.35, 28.31, 417.40, 279.40), (420.84, 28.31, 507.88, 152.14), (420.84, 155.57, 507.88, 279.40)),
    45: ((315.53, 28.58, 410.51, 274.90), (413.16, 28.58, 507.88, 150.28), (413.16, 152.93, 507.88, 274.90)),
    46: ((310.33, 28.58, 414.58, 275.17), (417.22, 28.58, 508.00, 150.55), (417.22, 153.19, 508.00, 275.17)),
}
WHEEL_BOXES = {43: (97, 37, 83), 44: (101, 35, 81), 45: (99, 35, 81), 46: (105, 35, 84)}
SWATCHES = {43: 4, 44: 3, 45: 2, 46: 3}
LOOK_OPENING = {
    'guia-p47-iu-esquerda': ('esquerda', 0, 475),
    'guia-p47-iu-centro': ('centro', 482, 958),
    'guia-p47-iu-direita': ('direita', 965, 1440),
}
WHEEL = ('#E84337', '#F06637', '#F4A240', '#F3C64E', '#F5EF4E', '#D1E04B',
         '#73B756', '#0093D1', '#4F6CB2', '#59439A', '#89499E', '#C23051')


@cache
def artwork():
    names = ['abertura', 'moldura-abertura', 'moldura-looks', 'looks-divisorias',
             *(f'looks-{side}' for side, _, _ in LOOK_OPENING.values()),
             *(f'circulo-{page}' for page in HEADINGS)]
    return {name: ((digest := sha256(body).hexdigest()) + '.png', body)
            for name in names if (body := (ROOT / (name + '.png')).read_bytes())}


def fill(item, **styles):
    item.update(visible=True, **styles)
    item['slot']['state'] = 'filled'


def retire(item):
    item['visible'] = False
    item['slot']['state'] = 'unused'


def activate_looks_opening(page, art):
    if any(item['id'] in LOOK_OPENING for item in page['images']):
        return
    title = page['fields'][0]
    set_text(title, 'Inspirações de Looks')
    title.update(x=143.91, width=220.18, fontFamily='Montserrat', fontSize=46,
                 align='center', bold=False, italic=False, color='#E6DBF6')
    background = page['images'][0]
    fill(background, asset=art['looks-divisorias'][0], fit='cover', locked=True, name='Divisórias da abertura')
    frames = []
    for ident,(side,left,right) in LOOK_OPENING.items():
        frame = dict(background, id=ident, sourceId=None, locked=False, x=left*508/1440,
                     width=(right-left)*508/1440, order=len(frames)+1,
                     name='Abertura · '+side, slot=dict(background['slot'],role='referencia_sugerida'))
        fill(frame,asset=art['looks-'+side][0])
        frames.append(frame)
    page['images'].extend(frames)
    after_background = page['layers'].index(background['id'])+1
    page['layers'][after_background:after_background] = list(LOOK_OPENING)
    for element in page['graphics']:
        if element['id'] == 'guia-p47-v003':
            fill(element, asset=art['moldura-looks'][0], fit='contain', locked=True,
                 x=137.5833, y=125.2361, width=232.8333, height=35.2778)
        else:
            retire(element)


def activate(project):
    art = artwork()
    opening = project['pages'][41]
    title = opening['fields'][0]
    set_text(title, 'Círculo Cromático')
    title.update(x=170, y=136.14, width=177, fontFamily='Montserrat', fontSize=42,
                 align='center', bold=False, color='#F5F5F5')
    fill(opening['images'][0], asset=art['abertura'][0], fit='cover')
    for element in opening['graphics']:
        if element['id'] == 'guia-p42-v003':
            fill(element, asset=art['moldura-abertura'][0], fit='contain', locked=True)
        else:
            retire(element)

    for number, heading in HEADINGS.items():
        page = project['pages'][number-1]
        title, subtitle, body = page['fields']
        for field in (title, subtitle, body):
            field['fontFamily'] = 'Montserrat'
        set_text(subtitle, heading)
        subtitle.update(x=190, y=53, width=104, height=12, align='left', fontSize=20, bold=True)
        set_text(body, GUIDANCE[number])
        body.update(x=55, y=129, width=246, height=129, align='left', fontSize=24, bold=False,
                    originalFont='Montserrat-Regular')
        for image, (x0,y0,x1,y1) in zip(page['images'], FRAMES[number], strict=True):
            image.update(x=x0, y=y0, width=round(x1-x0,2), height=round(y1-y0,2), fit='cover')
        for element in page['graphics']:
            index = int(element['id'][-3:])
            if index == 1:
                x,y,size = WHEEL_BOXES[number]
                fill(element, asset=art[f'circulo-{number}'][0], x=x, y=y, width=size, height=size,
                     fit='contain', locked=True, name='Círculo cromático · exemplo didático')
            elif 13 <= index < 13+SWATCHES[number]:
                fill(element, asset='shape', kind='rect', stroke='none', locked=True,
                     name=f'Amostra da harmonia · {index-12}')
            else:
                retire(element)
    activate_looks_opening(project['pages'][46], art)
    return {name: (body, MIME) for name,body in art.values()}


def space(color):
    rgb = ImageColor.getrgb(color)
    hue, light, _ = rgb_to_hls(*(value/255 for value in rgb))
    return hue, light, max(rgb)-min(rgb)


def hue_gap(a, b):
    return min(abs(a-b), 1-abs(a-b))


WHEEL_HUES = tuple(space(color)[0] for color in WHEEL)


def palette_match(number, colors, approved=None):
    if number in (43,44) and approved:
        return tuple(approved)
    samples = [(color, *space(color)) for color in colors]
    samples = [(color,hue,light,min(range(12),key=lambda i:hue_gap(hue,WHEEL_HUES[i])))
               for color,hue,light,chroma in samples if chroma >= 28]
    count = 3 if number == 46 else 2
    matches = []
    for group in combinations(samples,count):
        sectors = sorted([item[3] for item in group])
        if number == 43:
            qualifies = sectors[0] == sectors[1] and abs(group[0][2]-group[1][2]) >= .07
        elif number == 44:
            qualifies = (sectors[1]-sectors[0]) in (1,11)
        elif number == 45:
            qualifies = sectors[1]-sectors[0] == 6
        else:
            qualifies = len(set(sectors)) == 3 and sectors[1]-sectors[0] == sectors[2]-sectors[1] == 4
        if qualifies:
            matches.append(group)
    if not matches:
        return ()
    return tuple(item[0] for item in max(matches,key=lambda group:max(i[2] for i in group)-min(i[2] for i in group)))
