"""Artes neutras aprovadas das folhas de abertura, provisionadas por instalação."""
from hashlib import sha256
import os
from pathlib import Path

from . import store

ART = {
    (1, 'guia-p01-i001'): '4c5511f29433445807fce4540d2148c86c13169f0b621cac4ab97a0b3b073b8d.png',
    (36, 'guia-p36-iu-leques-de-cor'): '0ee0473e44455ad1ac025f3fcb84d35ce84d57298a92138b947bfe75b8791013.png',
    (42, 'guia-p42-i001'): '692cafaa10ffffc08091ee45c8fdc08eee828a10b13c3dcd666b63037a511726.png',
    (55, 'guia-p55-i001'): '988bb5c95654eb122246debfdb72b7a3e332f77c092bb6ddf831899c0e58340e.png',
    (59, 'guia-p59-i001'): '003b60a6efae5b0183c99f160d32f2443e65750655b40bb8619bb5d484deda47.png',
    (62, 'guia-p62-i001'): '16a6f3dc963c89d9b5b8a62e52fabd2dafe33f4a410bfe68fab00a86f53643b1.png',
}


def read(name):
    if name not in ART.values():
        return None
    directory = Path(os.environ.get('DOSSIE_LAYOUT_ART_DIR') or store.DB.parent / 'layout-art-106')
    try:
        data = (directory / name).read_bytes()
    except FileNotFoundError:
        return None
    if sha256(data).hexdigest() != name[:-4]:
        raise ValueError('Uma arte do modelo diverge da edição aprovada. Verifique o volume de recursos.')
    return data


def apply(project):
    media = {}
    for (number, ident), name in ART.items():
        data = read(name)
        if data is None:
            continue
        image = next(item for item in project['pages'][number - 1]['images'] if item['id'] == ident)
        image.update(asset=name, visible=True)
        image['slot']['state'] = 'filled'
        media[name] = (data, 'image/png')
    return media
