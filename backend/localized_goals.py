"""Ilustração de tipologia do Exemplo 4, extraída sem texto ou fotos."""
import hashlib
from functools import cache
from pathlib import Path

MIME = 'image/png'
PT_TO_MM = 25.4 / 72
LEFT = 1250 * PT_TO_MM - 12
TOP = 110 * PT_TO_MM
HEIGHT = (783 - 110) * PT_TO_MM


@cache
def illustration():
    body = Path(__file__).with_name('exemplo4-manequim-sem-topo.png').read_bytes()
    return hashlib.sha256(body).hexdigest() + '.png', body


def activate(project, filename):
    for number in range(32, 36):
        page = project['pages'][number - 1]
        layer = next(item for item in page['images'] if item['id'] == f'guia-p{number}-i001')
        layer.update(asset=filename, name='Ilustração padrão — manequim', visible=True,
                     x=LEFT, y=TOP, width=508 - LEFT, height=HEIGHT,
                     fit='contain', zoom=1, panX=0, panY=0)
        layer['slot']['state'] = 'filled'
