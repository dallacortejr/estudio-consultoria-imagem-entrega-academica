"""Instala uma única cópia do PDF aprovado no volume de demonstração."""
import argparse
from hashlib import file_digest
from pathlib import Path
from shutil import copyfileobj
from tempfile import NamedTemporaryFile
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from backend.example_dossier import DEFAULT_PATH, SHA256


def install(source, target):
    target.parent.mkdir(parents=True, exist_ok=True)
    if target.exists():
        with target.open('rb') as current:
            if file_digest(current, 'sha256').hexdigest() == SHA256:
                return
        raise ValueError('O destino já contém outro arquivo.')
    with NamedTemporaryFile(dir=target.parent, delete=False) as temp:
        staged = Path(temp.name)
    try:
        with source.open('rb') as original, staged.open('wb') as output:
            copyfileobj(original, output)
        with staged.open('rb') as saved:
            if file_digest(saved, 'sha256').hexdigest() != SHA256:
                raise ValueError('O PDF fornecido não corresponde à revisão 106 aprovada.')
        # A criação do link é atômica e falha se outro instalador criou o destino.
        try:
            target.hardlink_to(staged)
        except FileExistsError:
            with target.open('rb') as current:
                if file_digest(current, 'sha256').hexdigest() != SHA256:
                    raise
    finally:
        staged.unlink(missing_ok=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('pdf', type=Path)
    parser.add_argument('--destino', type=Path, default=DEFAULT_PATH)
    args = parser.parse_args()
    install(args.pdf, args.destino)
    print(f'PDF da revisão 106 disponível em {args.destino}')
