"""Dependências de fontes proprietárias: conferir, nunca redistribuir."""
import hashlib
import os
from pathlib import Path

FILES = {
 'Arial': ('arial.ttf','arialbd.ttf','ariali.ttf','arialbi.ttf'),
 'Georgia': ('georgia.ttf','georgiab.ttf','georgiai.ttf','georgiaz.ttf'),
 'Verdana': ('verdana.ttf','verdanab.ttf','verdanai.ttf','verdanaz.ttf'),
 'Times New Roman': ('times.ttf','timesbd.ttf','timesi.ttf','timesbi.ttf'),
 'Tahoma': ('tahoma.ttf','tahomabd.ttf','tahoma.ttf','tahomabd.ttf'),
 'Trebuchet MS': ('trebuc.ttf','trebucbd.ttf','trebucit.ttf','trebucbi.ttf'),
}


def dependencies(projects):
    root = Path(os.getenv('WINDIR','C:/Windows'))/'Fonts'
    result = {}
    for project in projects:
        for page in project['pages']:
            for field in page['fields']:
                family=field['fontFamily']
                if family not in FILES:
                    continue
                file=FILES[family][int(field['bold'])+2*int(field['italic'])]
                path=root/file
                result[file]={'family':family,'sha256':hashlib.sha256(path.read_bytes()).hexdigest() if path.is_file() else None}
    return result


def validate(expected):
    root=Path(os.getenv('WINDIR','C:/Windows'))/'Fonts'
    allowed={file for values in FILES.values() for file in values}
    if not isinstance(expected,dict) or len(expected)>24:
        raise ValueError('Dependências de fontes inválidas.')
    for name,item in expected.items():
        if name not in allowed or not isinstance(item,dict) or not item.get('sha256'):
            raise ValueError('Fonte do sistema ausente ou inválida: '+str(name))
        path=root/name
        if not path.is_file() or hashlib.sha256(path.read_bytes()).hexdigest()!=item['sha256']:
            raise ValueError('Instale a mesma versão autorizada da fonte antes de importar: '+name)
