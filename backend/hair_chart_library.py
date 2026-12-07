"""Lê a série de cartelas capilares instalada no acervo privado local."""

import json
import os
from hashlib import sha256
from pathlib import Path

from . import visual_resources as resources


def catalog_path():
    index = os.getenv('DOSSIE_HAIR_CHART_INDEX')
    if index:
        return Path(index)
    editor = os.getenv('DOSSIE_EDITOR_ROOT')
    if editor:
        return Path(editor).resolve().parent.parent / 'Curadoria_do_Acervo' / 'Referencias_do_Dossie' / 'indice.json'
    return None


def chart_for(palette_id):
    path = catalog_path()
    if path is None:
        return None
    try:
        catalog = json.loads(path.read_text(encoding='utf-8-sig'))
        entry = catalog['estacoes'][palette_id]['cabelo']['cinco_mechas']
        if entry['status'] != 'verificada':
            return None
        file = (path.parent / entry['arquivo']).resolve()
        if not file.is_relative_to(path.parent.resolve()) or file.stat().st_size > resources.MAX_IMAGE:
            return None
        body = file.read_bytes()
        if sha256(body).hexdigest() != entry['sha256']:
            return None
        return entry, resources.inspect_image(body), body
    except (OSError, ValueError, KeyError, TypeError):
        return None
