"""Verifica ou importa somente os binários conhecidos do motor, por hash.

Uso: python scripts/provision-models.py --source CAMINHO/backend/engine/v1
Sem --source, apenas verifica. Não baixa arquivos nem lê runtime/acervo.
"""
import argparse
import hashlib
import json
from pathlib import Path
import shutil

root=Path(__file__).resolve().parents[1]/'backend/engine/v1'
parser=argparse.ArgumentParser()
parser.add_argument('--source',type=Path)
args=parser.parse_args()
manifest=json.loads((root/'manifest.json').read_text(encoding='utf-8'))
errors=[]
for item in manifest['files']:
    if not item['path'].endswith('.onnx'):
        continue
    target=root/item['path']
    if not target.is_file() and args.source:
        source=args.source/item['path']
        if not source.is_file() or hashlib.sha256(source.read_bytes()).hexdigest()!=item['sha256']:
            errors.append(item['path']+': origem ausente ou hash divergente')
            continue
        target.parent.mkdir(parents=True,exist_ok=True)
        # Exclusive creation; nunca sobrescrever um modelo instalado.
        with target.open('xb') as dest,source.open('rb') as src:
            shutil.copyfileobj(src,dest)
    if not target.is_file() or hashlib.sha256(target.read_bytes()).hexdigest()!=item['sha256']:
        errors.append(item['path']+': ausente ou hash divergente')
if errors:
    raise SystemExit('\n'.join(errors))
print('Modelos locais conferidos pelos hashes do motor v1.')
