"""Layout compartilhado sem dados de nenhuma conta."""
import json
import os
from functools import cache
from pathlib import Path

DIRECTORY = Path(__file__).resolve().parent
SHARED_ID = 'shared-layout-007'
EXAMPLE_4_ID = 'shared-exemplo4-069'
PRODUCT_ID = 'shared-layout-069-r106'
EXAMPLE_4_FAMILY = frozenset((EXAMPLE_4_ID, PRODUCT_ID))
SHARED_MODELS = {
    PRODUCT_ID: 'standard-069-r106.zip',
    'shared-layout-006': 'default-visual-model-006.zip',
    SHARED_ID: 'default-visual-model-007.zip',
    EXAMPLE_4_ID: 'shared-visual-model-exemplo4-069.zip',
}
SHARED_CHOICES = (
    (PRODUCT_ID, 69, 'Dossiê de consultoria'),
)
CLOSING_LINE_LEFT = 69.25391235351562
CLOSING_LINE_TOP = 147.05946858723956


def enabled():
    return os.getenv('DOSSIE_SHARED_LAYOUT', 'true').lower() == 'true'


@cache
def rules():
    return json.loads((DIRECTORY / 'default-layout-006.json').read_text(encoding='utf-8'))


def shared_bundle(model_id=PRODUCT_ID):
    filename = SHARED_MODELS[model_id]
    path = DIRECTORY / filename
    if model_id != PRODUCT_ID and not path.is_file():
        archive = os.getenv('DOSSIE_LEGACY_MODELS_DIR')
        if archive:
            path = Path(archive) / filename
    if not path.is_file():
        from fastapi import HTTPException
        raise HTTPException(404, 'Este modelo não está instalado nesta instância.')
    return path.read_bytes()


def apply_closing(page):
    """Aplica apenas a decoração original do encerramento."""
    graphics = {
        item['id']: item for item in page['graphics']
        if item['asset'] == 'original' and item['sourceId'] == item['id']
    }
    for suffix, kind in (('001', 'graphic'), ('002', 'line'), ('004', 'line')):
        item = graphics.get(f'guia-p65-v{suffix}')
        if item and item['kind'] == kind:
            item['visible'] = False

    message = next((field for field in page['fields'] if field['id'] == 'guia-p65-t001'), None)
    line = graphics.get('guia-p65-v003')
    star = graphics.get('guia-p65-v012')
    if not (message and line and line['kind'] == 'line' and star and star['kind'] == 'graphic'):
        return
    if any(item.get('slot', {}).get('state') not in (None, 'filled') for item in (line, star)):
        return
    right = 2 * (message['x'] + message['width'] / 2) - CLOSING_LINE_LEFT
    if not CLOSING_LINE_LEFT + 1 <= right <= 508 - star['width'] / 2:
        return
    line.update(x=CLOSING_LINE_LEFT, y=CLOSING_LINE_TOP, width=right-CLOSING_LINE_LEFT,
                height=1, line=[1, .5, 0, .5], rotation=0, visible=True)
    star.update(x=right-star['width']/2, y=CLOSING_LINE_TOP+.5-star['height']/2, visible=True)


def apply(project):
    """Transfere geometria sem copiar conteúdo ou atribuir mídias a outro dono."""
    standard = rules()
    for page in project['pages']:
        n = page['number']
        for field in page['fields']:
            field.update(standard['fields'].get(field['id'], {}))
        for graphic in page['graphics']:
            if 44 <= n <= 50 and graphic['id'] == f'guia-p{n:02}-v001' and graphic['asset'] == 'original':
                graphic.update(standard['band'], standardBand=True)
        if n == 65:
            apply_closing(page)
    return project
