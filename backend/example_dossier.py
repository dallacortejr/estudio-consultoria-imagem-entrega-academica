"""Entrega autenticada do PDF de demonstração provisionado pelo operador."""
from functools import lru_cache
from hashlib import file_digest
import os
from pathlib import Path

from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse

router = APIRouter()
SHA256 = '2dabc0ed24b4231dd03a9ea29354809faff9618acfc9ac31fd215d74f012550c'
FILENAME = 'dossie-exemplo-r106.pdf'
DEFAULT_PATH = Path(__file__).resolve().parents[1] / 'runtime' / 'examples' / FILENAME


@lru_cache(maxsize=4)
def verified(path, signature):
    # Um leitor de PDF pode pedir o mesmo arquivo em várias requisições Range.
    with path.open('rb') as stream:
        return file_digest(stream, 'sha256').hexdigest() == SHA256


@router.api_route('/visual-models/example/pdf', methods=['GET', 'HEAD'])
def example_pdf():
    path = Path(os.getenv('DOSSIE_EXAMPLE_PDF') or DEFAULT_PATH)
    try:
        stat = path.stat()
        available = path.is_file() and verified(path, (stat.st_dev, stat.st_ino, stat.st_size, stat.st_mtime_ns, stat.st_ctime_ns))
    except OSError:
        available = False
    if not available:
        raise HTTPException(503, 'O PDF de exemplo da revisão 106 precisa ser instalado nesta instância.')
    return FileResponse(path, media_type='application/pdf', filename=FILENAME,
                        content_disposition_type='inline', headers={'X-Content-Type-Options': 'nosniff',
                                                                    'Cache-Control': 'private, no-store'})
