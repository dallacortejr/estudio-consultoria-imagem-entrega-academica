"""Persistência e conferência das duas referências de cor da página 18."""
from . import standard_layout

from hashlib import sha256
import re

EXAMPLE_4 = 'shared-exemplo4-069'
PHOTO = 'guia-p18-i001'
CHART = 'guia-p18-i002'
DETAIL = 'guia-p18-t004'
CIRCLE = 'guia-p18-v001'
DIGEST = re.compile(r'[a-f0-9]{64}')
ASSET = re.compile(r'[a-f0-9]{64}\.(?:png|jpg|webp)')
NUANCES = {
    'cool-medium-blonde': ('Loiro médio frio', ('cool medium blonde', 'ash blonde')),
    'beige-blonde': ('Loiro bege', ('beige blonde', 'sandy blonde')),
    'golden-blonde': ('Loiro dourado', ('golden blonde', 'honey blonde')),
    'copper-brown': ('Castanho acobreado', ('copper brown', 'auburn')),
    'chocolate-brown': ('Castanho chocolate', ('chocolate brown', 'chocolate brunette', 'chocolate')),
    'caramel': ('Caramelo', ('caramel', 'toffee')),
    'natural-brown': ('Castanho natural', ('natural brown', 'brunette')),
    'copper': ('Cobre', ('copper', 'ginger')),
}
TECHNIQUES = {
    'face-framing': ('Mechas no contorno do rosto', ('face framing highlights', 'money piece')),
    'fine-highlights': ('Mechas finas', ('fine highlights', 'babylights')),
    'highlights': ('Mechas', ('highlights', 'highlighted')),
    'balayage': ('Balayage', ('balayage',)),
    'ombre': ('Ombré', ('ombre', 'ombré')),
    'all-over': ('Coloração global', ('all over color', 'solid color', 'all-over color')),
}


def page_for(project):
    pages = project.get('pages', [])
    if (project.get('visual_model') or {}).get('id') not in standard_layout.EXAMPLE_4_FAMILY or len(pages) != 69:
        return None
    return pages[17]


def frames(project):
    page = page_for(project)
    if not page or page['locked']:
        return {}
    return {item['id']: item for item in page['images']
            if item['id'] == item['sourceId'] and item['id'] in (PHOTO, CHART)}


def activate(project):
    project['hair_color'] = {'approval': None}
    for item in frames(project).values():
        item['slot']['required'] = True
    page = page_for(project)
    circle = next(item for item in page['graphics'] if item['id'] == CIRCLE)
    circle.update(asset='shape', visible=True)
    circle['slot']['state'] = 'filled'


def validate(project, require):
    if 'hair_color' not in project:
        return
    data = project['hair_color']
    require(isinstance(data, dict) and set(data) == {'approval'})
    items = frames(project)
    require(set(items) == {PHOTO, CHART} and all((i.get('slot') or {}).get('required') is True for i in items.values()))
    approved = data['approval']
    if approved is None:
        return
    require(isinstance(approved, dict) and set(approved) == {'nuance', 'technique', 'detail_hash', 'photo', 'chart'})
    require(isinstance(approved['nuance'], str) and approved['nuance'] in NUANCES)
    require(isinstance(approved['technique'], str) and approved['technique'] in TECHNIQUES)
    for key, pattern in [('detail_hash', DIGEST), ('photo', ASSET), ('chart', ASSET)]:
        require(isinstance(approved[key], str) and bool(pattern.fullmatch(approved[key])))
    require(approved['photo'] != approved['chart'])


def detail_hash(page):
    def content(node):
        if node['type'] == 'text':
            return node['text']
        if node['type'] == 'hardBreak':
            return '\n'
        divider = '' if node['type'] in ('paragraph', 'heading', 'codeBlock') else '\n'
        return divider.join(content(child) for child in node.get('content', []))

    detail = next((item['content'] for item in page['fields'] if item['id'] == DETAIL), None)
    return sha256((content(detail) if detail else '').encode('utf-8')).hexdigest()


def pending(project, media):
    if 'hair_color' not in project:
        return []
    page = page_for(project)
    approved = project['hair_color']['approval']
    changed = approved and approved['detail_hash'] != detail_hash(page)
    items = frames(project)
    issues = []
    for attr, ident, label in [('photo', PHOTO, 'Foto frontal de referência'), ('chart', CHART, 'Cartela de mechas')]:
        item = items[ident]
        if not item['visible'] or item['opacity'] <= 0 or item['slot']['state'] != 'filled' or item['asset'] not in media:
            problem = 'Imagem obrigatória ausente ou oculta'
        elif not approved or item['asset'] != approved[attr] or changed:
            problem = 'Imagem obrigatória aguarda confirmação para o detalhamento atual'
        else:
            continue
        issues.append({'page': 18, 'field': ident, 'name': label, 'problem': problem, 'required': True, 'kind': 'image_pending'})
    return issues
