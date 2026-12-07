"""Instala os três modelos de visão do editor a partir das origens e hashes documentados."""
import argparse
from contextlib import closing
from hashlib import file_digest
from pathlib import Path
import re
from shutil import copyfileobj
from tempfile import NamedTemporaryFile
from urllib.request import urlopen


def install(directory, source):
    origin = (directory / 'ORIGEM.txt').read_text(encoding='utf-8')
    entries = re.findall(
        r'^([a-z0-9_]+\.(?:task|tflite))\n'
        r'(https://storage\.googleapis\.com/mediapipe-models/[^\s]+)\n'
        r'SHA-256 ([0-9a-f]{64})$', origin, re.M,
    )
    if len({name for name, _, _ in entries}) != 3 or len(entries) != 3:
        raise ValueError('A lista de origem dos três modelos está incompleta.')
    for name, url, expected in entries:
        target = directory / name
        if target.exists():
            with target.open('rb') as stream:
                if file_digest(stream, 'sha256').hexdigest() != expected:
                    raise ValueError(f'Modelo instalado com hash divergente: {name}')
            continue
        with NamedTemporaryFile(dir=directory, delete=False) as tmp:
            staged = Path(tmp.name)
        try:
            with closing((source / name).open('rb') if source else urlopen(url, timeout=60)) as data:
                with staged.open('wb') as out:
                    copyfileobj(data, out)
            with staged.open('rb') as data:
                if file_digest(data, 'sha256').hexdigest() != expected:
                    raise ValueError(f'Hash divergente: {name}')
            try:
                target.hardlink_to(staged)
            except FileExistsError:
                with target.open('rb') as stream:
                    if file_digest(stream, 'sha256').hexdigest() != expected:
                        raise
        finally:
            staged.unlink(missing_ok=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--diretorio', type=Path,
                        default=Path(__file__).resolve().parents[1] / 'editor/public/photo-models')
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument('--source', type=Path, help='Pasta local com os três pesos oficiais.')
    mode.add_argument('--download', action='store_true', help='Baixar das três URLs em ORIGEM.txt.')
    args = parser.parse_args()
    install(args.diretorio, args.source)
    print('Os três modelos de visão conferem com os hashes de origem.')
