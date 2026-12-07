"""Seleção de amostras nas posições de looks do Exemplo 4."""
from . import standard_layout

from colorsys import rgb_to_hls
import re

FIRST = 48
LAST = 54
PAGES = range(FIRST, LAST + 1)
MODEL = 'shared-exemplo4-069'
HEX = re.compile(r'#[0-9A-F]{6}')
ASSET = re.compile(r'[0-9a-f]{64}\.png')
COOL_SUMMER = ('creme claro', 'rosa frio', 'malva', 'azul acinzentado', 'índigo', 'petróleo', 'verde-água')


def tone_name(color):
    r, g, b = (int(color[i:i + 2], 16) / 255 for i in (1, 3, 5))
    hue, light, _ = rgb_to_hls(r, g, b)
    hue *= 360
    if max(r, g, b) - min(r, g, b) < .09:
        return 'branco' if light > .9 else 'preto' if light < .12 else 'cinza'
    if .78 < light and 27 <= hue < 62:
        return 'creme claro'
    families = ('vermelho', 'laranja', 'amarelo', 'verde', 'verde-azulado', 'azul', 'violeta', 'rosa', 'vermelho')
    limits = (12, 37, 66, 159, 191, 243, 319, 350, 360)
    family = next(label for limit, label in zip(limits, families) if hue < limit)
    if light >= .70:
        return family + ' claro'
    if light <= .32:
        return family + ' escuro'
    return family


def palette_spec(entry):
    names = COOL_SUMMER if entry['id'] == 'verao-frio' else tuple(map(tone_name, entry['colors']))
    return {
        'palette': entry['asset'],
        'tones': [
            {'hex': hex_color, 'name': name if names.count(name) == 1 else f'{name} {1 + names[:i].count(name)}'}
            for i, (hex_color, name) in enumerate(zip(entry['colors'], names))
        ],
    }


def validate(project, require):
    if 'look_series' not in project:
        return
    require((project.get('visual_model') or {}).get('id') in standard_layout.EXAMPLE_4_FAMILY and len(project['pages']) == 69)
    series = project['look_series']
    require(isinstance(series, dict) and set(series) == {'palette', 'tones', 'selected'})
    require(isinstance(series['palette'], str) and ASSET.fullmatch(series['palette']))
    tones, selected = series['tones'], series['selected']
    require(isinstance(tones, list) and len(tones) == len(PAGES))
    require(all(isinstance(t, dict) and set(t) == {'hex', 'name'}
                and isinstance(t['hex'], str) and HEX.fullmatch(t['hex'])
                and isinstance(t['name'], str) and 1 <= len(t['name'].strip()) <= 40 for t in tones))
    require(isinstance(selected, list) and all(type(n) is int and 0 <= n < len(PAGES) for n in selected)
            and sorted(set(selected)) == selected)


def visible_numbers(project):
    series = project.get('look_series')
    if series is None:
        return [page['number'] for page in project['pages']]
    selected = {FIRST + i for i in series['selected']}
    return [page['number'] for page in project['pages'] if page['number'] not in PAGES or page['number'] in selected]
