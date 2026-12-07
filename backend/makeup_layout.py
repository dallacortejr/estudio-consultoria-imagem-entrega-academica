"""Composição fixa da página 20 com um recorte provisionado localmente."""
from pathlib import Path
import os

from . import face_references, visual_resources as resources

PHOTO = 'guia-p20-i001'
DEFAULT_ASSET = Path(__file__).resolve().parents[1] / 'runtime/template-assets/exemplo4/20-maquiagem.png'
PIXELS = (936, 660)
LEGEND = ('bronzer', 'blush', 'iluminador', 'corretivo')


def portrait():
    filename = Path(os.getenv('DOSSIE_MAKEUP_P20_IMAGE') or DEFAULT_ASSET)
    if not filename.is_file():
        return None
    if filename.stat().st_size > resources.MAX_IMAGE:
        raise ValueError('O recorte fixo de maquiagem excede o limite da imagem.')
    body = filename.read_bytes()
    info = resources.inspect_image(body)
    if info['mime'] != 'image/png' or (info['width'], info['height']) != PIXELS:
        raise ValueError('Prepare o recorte fixo de maquiagem no formato da página 20.')
    return info['filename'], body


def apply(project, image):
    if image is None:
        return
    page = project['pages'][19]
    photo = next(item for item in page['images'] if item['id'] == PHOTO)
    photo.update(asset=image[0], name='Retratos fixos de maquiagem', visible=True, locked=True,
                 x=273, y=82, width=234, height=165, fit='contain', zoom=1, panX=0, panY=0)
    photo['slot']['state'] = 'filled'
    for graphic in page['graphics']:
        if graphic['id'] in {f'guia-p20-v{n:03}' for n in range(2, 10)}:
            graphic.update(asset='shape', kind='ellipse', visible=True, locked=True)
            graphic['slot']['state'] = 'filled'
    face_references.configure_background(page, centered_on=photo)
    for field in page['fields']:
        suffix = field['id'][-3:]
        if suffix in ('006', '007', '008', '009'):
            label = LEGEND[int(suffix) - 6]
            field['category'] = 'padrao_consultora'
            field['content'] = {
                'type': 'doc', 'content': [{'type': 'paragraph', 'content': [{'type': 'text', 'text': label}]}],
            }


def legacy_legend(field):
    # Nas primeiras edições, os quatro rótulos fixos recebiam a categoria da caixa vazia.
    for suffix, label in enumerate(LEGEND, 6):
        if field['id'] == f'guia-p20-t{suffix:03}':
            return field['content'] == {'type': 'doc', 'content': [{'type': 'paragraph', 'content': [
                {'type': 'text', 'text': label}]}]}
    return False
