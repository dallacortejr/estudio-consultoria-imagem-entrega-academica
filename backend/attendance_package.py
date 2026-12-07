"""Backup portátil autenticado; validação integral antes de uma transação de importação."""
from copy import deepcopy
import hashlib
import io
import json
import re
from pathlib import PurePosixPath
from uuid import uuid4
import zipfile

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import Response

from academic import pacotes
from . import font_requirements, photos, store, visual_projects as projects, visual_resources as resources, intake

router = APIRouter()
MAX_BYTES = 384 * 1024 * 1024


def encode(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',', ':'), allow_nan=False).encode('utf-8')


def sha(body):
    return hashlib.sha256(body).hexdigest()


def project_assets(project):
    return {
        layer['asset'] for page in project['pages']
        for layer in page['images'] + page['graphics']
    } | {project.get('resources', {}).get(key) for key in ('cover', 'logo')}


@router.get('/work-folder/versions')
def folder_versions():
    """Small change feed for the browser that owns the directory permission."""
    owner = store.owner()
    with projects.connect() as con:
        rows = con.execute(
            """SELECT s.id, json_extract(s.body, '$.revision') AS revision,
                      json_extract(s.body, '$.entrega') AS delivery,
                      p.revision AS visual, d.version AS draft
               FROM sessions s
               LEFT JOIN visual_projects p ON p.sid=s.id AND p.owner=s.consultant_id
               LEFT JOIN visual_working_drafts d ON d.project_id=p.id AND d.body IS NOT NULL
               WHERE s.consultant_id=? ORDER BY s.id""", (owner,)
        )
        return {'owner': owner, 'items': [
            {'id': row['id'], 'version': f"{row['revision']}:{row['visual']}:{row['draft']}",
             'delivery': json.loads(row['delivery']) if row['delivery'] else None}
            for row in rows
        ]}


@router.get('/sessions/{sid}/complete-package')
def export(sid: str, latest_only: bool = False):
    with projects.connect() as con:
        resources.schema(con)
        con.execute('BEGIN')
        owner = store.owner()
        projects.owned_session(con, sid, owner)
        session = json.loads(con.execute('SELECT body FROM sessions WHERE id=? AND consultant_id=?', (sid, owner)).fetchone()[0])
        visual = projects.current(con, sid, owner)
        files = {'attendance.json': encode(session)}
        related = {}
        forms, form_files = intake.archive_documents(con,sid)
        if forms:
            related['formularios'] = forms
            files.update(form_files)
        tables={r[0] for r in con.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        if 'dossier_visual' in tables:
            prior=con.execute('SELECT body FROM dossier_visual WHERE owner=? AND sid=?',(owner,sid)).fetchone()
            if prior:related['visual_previous']=json.loads(prior['body'])
        if 'dossier_sources' in tables:
            prior=con.execute('SELECT body FROM dossier_sources WHERE consultant_id=? AND session_id=?',(owner,sid)).fetchone()
            if prior:related['source_metadata']=json.loads(prior['body'])
        files['attendance-related.json']=encode(related)
        latest_only = latest_only or isinstance(visual, dict) and bool(visual.get('managed'))
        revisions = []
        source_projects = []
        revision_sql = 'SELECT * FROM visual_project_revisions WHERE project_id=?'
        revision_args = (visual['id'],)
        draft = projects.working_row(con, visual['id']) if isinstance(visual, dict) and visual.get('working') else None
        if draft:
            official = projects.official_current(con, sid, owner)
            archive_number = official['revision'] + bool(projects.snapshot_body(con, official, official['revision']))
            rows = [{'revision': archive_number, 'body': draft['body'], 'created_at': draft['updated_at']}]
            latest_only = True
        elif latest_only:
            revision_sql += ' AND revision=?'
            revision_args += (visual['revision'],)
        if not draft:
            rows = con.execute(revision_sql + ' ORDER BY revision', revision_args)
        for row in rows:
            name = f'visual/revision-{row["revision"]:06d}.json'
            files[name] = row['body'].encode('utf-8')
            source_projects.append(json.loads(row['body']))
            revisions.append({'revision': row['revision'], 'created_at': row['created_at'], 'file': name})
        assets = set()
        if latest_only:
            assets = project_assets(source_projects[0])
            base = con.execute(
                "SELECT body FROM visual_resources WHERE project_id=? AND name='model-base.json'", (visual['id'],)
            ).fetchone()
            if base:
                assets |= project_assets(json.loads(base['body']))
        entries = []
        for row in con.execute('SELECT * FROM visual_resources WHERE project_id=? ORDER BY name', (visual['id'],)):
            if latest_only and resources.ASSET.fullmatch(row['name']) and row['name'] not in assets:
                continue
            name = 'resources/' + row['name']
            files[name] = row['body']
            entries.append({'name': row['name'], 'file': name, 'mime': row['mime'], 'sha256': row['sha256'], 'created_at': row['created_at']})
        index = {'revision': revisions[-1]['revision'], 'model_reference': visual['model_reference'],
                 'created_at': visual['created_at'], 'updated_at': visual['updated_at'],
                 'revisions': revisions, 'resources': entries}
        if latest_only:
            index['single_version'] = True
        if draft:
            index['working'] = True
            index['applied'] = json.loads(draft['applied'])
        if revisions[0]['revision'] != 1:
            index['first_revision'] = revisions[0]['revision']
        files['visual/index.json'] = encode(index)
        # Signed provenance is not claimed: hashes detect corruption, not authorship.
        manifest = {'format': 'consultoria-attendance-package', 'version': 1, 'visual_version': 3,
                    'source_sid': sid, 'source_project': visual['id'], 'created_at': store.now(),
                    'system_font_dependencies': font_requirements.dependencies(source_projects),
                    'files': {name: {'sha256': sha(body), 'bytes': len(body)} for name, body in files.items()},
                    'system_fonts': 'Fontes proprietárias do sistema não são redistribuídas; a instalação de destino deve dispor das mesmas fontes.'}
        files['manifest.json'] = encode(manifest)
    stream = io.BytesIO()
    with zipfile.ZipFile(stream, 'w', zipfile.ZIP_DEFLATED) as archive:
        for name, body in files.items():
            archive.writestr(name, body)
    return Response(stream.getvalue(), media_type='application/zip', headers={'Content-Disposition': 'attachment; filename="atendimento-completo.zip"', 'Cache-Control': 'private, no-store'})


def unpack(body):
    try:
        with zipfile.ZipFile(io.BytesIO(body)) as archive:
            infos = archive.infolist()
            if len(infos) > 6000 or len(set(i.filename for i in infos)) != len(infos) or sum(i.file_size for i in infos) > MAX_BYTES:
                raise ValueError('Pacote excede o limite ou possui nomes duplicados.')
            files = {}
            for info in infos:
                path = PurePosixPath(info.filename)
                if path.is_absolute() or '..' in path.parts or '\\' in info.filename or ':' in info.filename or info.is_dir() or info.flag_bits & 1:
                    raise ValueError('Caminho ou entrada ZIP inválida.')
                files[info.filename] = archive.read(info)
    except (zipfile.BadZipFile, KeyError, RuntimeError):
        raise ValueError('Pacote ZIP inválido ou corrompido.') from None
    try:
        manifest = json.loads(files['manifest.json'])
        if manifest['format'] != 'consultoria-attendance-package' or manifest['version'] != 1 or manifest['visual_version'] != 3:
            raise ValueError('Versão do pacote incompatível.')
        if set(manifest['files']) != set(files) - {'manifest.json'}:
            raise ValueError('Manifest não corresponde aos arquivos do pacote.')
        for name, metadata in manifest['files'].items():
            if metadata != {'sha256': sha(files[name]), 'bytes': len(files[name])}:
                raise ValueError('Hash ou tamanho divergente: ' + name)
        font_requirements.validate(manifest.get('system_font_dependencies',{}))
        session, index = json.loads(files['attendance.json']), json.loads(files['visual/index.json'])
        if not isinstance(session, dict) or session.get('pacote') not in pacotes.PACOTES:
            raise ValueError('Atendimento incompatível.')
        for key in ('questionario', 'avaliacao', 'paginas', 'fotos'):
            if not isinstance(session.get(key), dict):
                raise ValueError('Estrutura de atendimento inválida.')
        if not isinstance(session.get('identificador'),str) or not 1<=len(session['identificador'])<=200 or session.get('modo') not in ('feminino','masculino'):
            raise ValueError('Identificação ou modo do atendimento inválido.')
        for key,page in session['paginas'].items():
            if key not in pacotes.paginas(session['pacote']) or not isinstance(page,dict) or not isinstance(page.get('texto'),str) or len(page['texto'])>20000 or type(page.get('aprovada')) is not bool:
                raise ValueError('Bloco de texto inválido.')
        for key,items in session['fotos'].items():
            if key not in pacotes.paginas(session['pacote']) or not isinstance(items,list) or len(items)>6:
                raise ValueError('Lista de fotos inválida.')
            for photo in items:
                if not isinstance(photo,dict) or not isinstance(photo.get('nome'),str) or not isinstance(photo.get('data_url'),str):
                    raise ValueError('Foto inválida.')
                photos.safe_name(photo['nome'])
                photos.validate(photo['data_url'])
        numbers = [r['revision'] for r in index['revisions']]
        first, last = index.get('first_revision', 1), index['revision']
        if (type(first) is not int or type(last) is not int or not 1 <= first <= last
                or not numbers or len(numbers) != last - first + 1
                or any(type(number) is not int or number != expected
                       for expected, number in enumerate(numbers, first))):
            raise ValueError('Histórico de revisões incompleto.')
        if (type(index.get('working', False)) is not bool or
                (index.get('working') and (len(numbers) != 1 or session.get('entrega') or
                 not isinstance(index.get('applied', {}), dict)))):
            raise ValueError('Rascunho visual inválido.')
        allowed = {'attendance.json', 'attendance-related.json', 'visual/index.json', 'manifest.json'}
        related=json.loads(files['attendance-related.json'])
        if not isinstance(related,dict) or set(related)-{'visual_previous','source_metadata','formularios'}:
            raise ValueError('Dados relacionados inválidos.')
        forms=intake.inspect_documents(related.get('formularios',[]),files)
        allowed.update(doc['file'] for doc in forms)
        if session.get('cliente') is not None:
            intake.validate_client(session['cliente'])
        approved_project = None
        catalog = None
        versioned = index['model_reference'] != projects.MODEL_REFERENCE
        if versioned:
            catalog = json.loads(files['resources/layer-manifest.json'])
        for revision in index['revisions']:
            expected = f'visual/revision-{revision["revision"]:06d}.json'
            if revision['file'] != expected:
                raise ValueError('Caminho de revisão inválido.')
            project = json.loads(files[expected])
            projects.validate_project(project, catalog)
            if revision['revision'] == first and project.get('visual_model'):
                if (first > 1 or index.get('working') or index.get('single_version')) and versioned:
                    # O pacote começa em uma revisão preenchida. Valide o modelo pela base limpa.
                    approved_project = json.loads(files['resources/model-base.json'])
                    approved_project['visual_model'] = project['visual_model']
                else:
                    approved_project = project
            if versioned and (not approved_project or project.get('visual_model') != approved_project['visual_model']):
                raise ValueError('A versão do modelo mudou no histórico.')
            if project['source'] != index['model_reference']:
                raise ValueError('Referência divergente no histórico.')
            allowed.add(expected)
        from .visual_models import inspect_bundle, walk
        contract = json.loads(resources.CONTRACT.read_text(encoding='utf-8'))
        names = set()
        for item in index['resources']:
            name = item['name']
            if name in names or item['file'] != 'resources/' + name:
                raise ValueError('Recurso duplicado ou inválido.')
            names.add(name)
            data = files[item['file']]
            if resources.ASSET.fullmatch(name):
                info = resources.inspect_image(data)
                if info['filename'] != name or info['mime'] != item['mime']:
                    raise ValueError('Imagem não corresponde ao seu identificador.')
            elif approved_project and (name == 'layer-manifest.json' or re.fullmatch(r'layer-pages/\d{2}\.json|image-assets/[a-f0-9]{64}\.(?:png|jpg|webp)',name)):
                if name.startswith('image-assets/'):
                    info = resources.inspect_image(data)
                    if info['filename'] != name.split('/')[-1] or info['mime'] != item['mime']:
                        raise ValueError('Imagem do modelo inválida.')
                elif item['mime'] != 'application/json':
                    raise ValueError('Catálogo do modelo inválido.')
            elif versioned and name == 'model-base.json':
                baseline = json.loads(data)
                projects.validate_project(baseline, catalog)
                if item['mime'] != 'application/json' or baseline.get('visual_model') or any(
                    field.get('category') != 'padrao_consultora' and any(node.get('text') for node in walk(field['content']))
                    for page in baseline['pages'] for field in page['fields']
                ):
                    raise ValueError('Base limpa incompatível com este modelo.')
            elif name in contract['files']:
                expected = contract['files'][name]
                if expected['sha256'] != sha(data) or expected['mime'] != item['mime']:
                    raise ValueError('Referência ou fonte incompatível com esta instalação.')
            else:
                raise ValueError('Recurso desconhecido.')
            if item['sha256'] != sha(data):
                raise ValueError('Recurso corrompido.')
            allowed.add(item['file'])
        if versioned and 'model-base.json' not in names:
            raise ValueError('Base limpa do modelo ausente.')
        if approved_project:
            # The filtered reference is validated as a whole, including dead definitions.
            selected = {'project.json': encode(approved_project)}
            initial = {i['asset'] for p in approved_project['pages'] for i in p['images']+p['graphics'] if i['asset'] not in ('original','shape')}
            initial |= {v for k,v in approved_project.get('resources',{}).items() if k in ('cover','logo') and v}
            for item in index['resources']:
                name = item['name']
                if name in initial or name.startswith(('fonts/','image-assets/','layer-pages/')) or name == 'layer-manifest.json':
                    selected['resources/'+name] = files[item['file']]
            spec = {'format':'dossie-approved-model','mapping_revision':8,'visual_revision':18,'files':{k:sha(v) for k,v in selected.items()}}
            output=io.BytesIO()
            with zipfile.ZipFile(output,'w') as archive:
                archive.writestr('manifest.json',encode(spec))
                for name,data in selected.items():archive.writestr(name,data)
            inspect_bundle(output.getvalue(), attendance_snapshot=True)
        if set(files) != allowed:
            raise ValueError('Pacote contém arquivos não reconhecidos.')
        return manifest, session, index, files
    except (KeyError, TypeError, json.JSONDecodeError, OverflowError, RecursionError):
        raise ValueError('Estrutura do pacote inválida.') from None


@router.post('/complete-packages/import', status_code=201)
async def import_package(request: Request):
    body = await resources.limited_body(request, MAX_BYTES)
    manifest, original, index, files = unpack(body)
    owner, sid, pid, when = store.owner(), 'S' + uuid4().hex[:10], str(uuid4()), store.now()
    session = deepcopy(original)
    session['id'] = sid
    session['revision'] = 1
    # Complete packages carry the editable project. Rendered artifacts are local to the source.
    session.pop('entrega', None)
    session['import_provenance'] = {'source_sid': manifest['source_sid'], 'source_project': manifest['source_project'], 'manifest_sha256': sha(files['manifest.json']), 'imported_at': when}
    # Historic approval stays in the original snapshot; importing never approves.
    for page in session['paginas'].values():
        page['aprovada'] = False
        page['aprovada_em'] = None
    session['audit'] = [{'evento': 'pacote_completo_importado', 'ator': 'consultor', 'quando': when, 'revision': 1}]
    with projects.connect() as con:
        resources.schema(con)
        con.execute('''CREATE TABLE IF NOT EXISTS attendance_import_snapshots (
            sid TEXT PRIMARY KEY REFERENCES sessions(id), manifest TEXT NOT NULL,
            original TEXT NOT NULL, imported_at TEXT NOT NULL)''')
        con.execute('''CREATE TABLE IF NOT EXISTS attendance_import_related (sid TEXT PRIMARY KEY REFERENCES sessions(id), body TEXT NOT NULL)''')
        con.execute('BEGIN IMMEDIATE')
        con.execute('INSERT INTO sessions VALUES (?,?,?)', (sid, json.dumps(session, ensure_ascii=False), owner))
        con.execute('INSERT INTO attendance_import_snapshots VALUES (?,?,?,?)', (sid, files['manifest.json'].decode('utf-8'), files['attendance.json'].decode('utf-8'), when))
        con.execute('INSERT INTO attendance_import_related VALUES (?,?)',(sid,files['attendance-related.json'].decode('utf-8')))
        con.execute('INSERT INTO visual_projects VALUES (?,?,?,?,?,?,?)', (pid, sid, owner, index['revision'], index['model_reference'], index['created_at'], index['updated_at']))
        for revision in index['revisions']:
            project_body = files[revision['file']].decode('utf-8')
            if index.get('working'):
                con.execute('INSERT INTO visual_working_drafts VALUES (?,?,?,?,?)',
                            (pid, projects.WORKING_VERSION_START, project_body,
                             json.dumps(index.get('applied', {})), revision['created_at']))
            else:
                con.execute('INSERT INTO visual_project_revisions VALUES (?,?,?,?)',
                            (pid, revision['revision'], project_body, revision['created_at']))
        for item in index['resources']:
            resources.put(con, pid, item['name'], files[item['file']], item['mime'])
        related=json.loads(files['attendance-related.json'])
        intake.restore_documents(con,sid,intake.inspect_documents(related.get('formularios',[]),files))
    return {'sid': sid, 'project_id': pid, 'revision': index['revision'], 'working': index.get('working', False), 'source_hashes': manifest['files'], 'approvals': 'Pendente de nova revisão humana; originais preservados no snapshot de importação.'}
