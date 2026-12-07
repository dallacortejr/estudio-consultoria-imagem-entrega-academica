"""PDF/checklist de snapshot imutável; recursos autenticados, renderização isolada."""
import hashlib
import io
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
from uuid import uuid4
import zipfile

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field
from fastapi.responses import Response

from . import font_requirements, hair_color_policy, look_series, store, visual_projects as projects, visual_resources as resources

router = APIRouter()


def schema(con):
    con.execute('''CREATE TABLE IF NOT EXISTS visual_artifacts (
        id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES visual_projects(id),
        revision INTEGER NOT NULL, kind TEXT NOT NULL, sha256 TEXT NOT NULL,
        metadata TEXT NOT NULL, body BLOB NOT NULL, created_at TEXT NOT NULL)''')


def snapshot(con, row, revision):
    saved = projects.snapshot_body(con, row, revision)
    if not saved:
        if revision >= projects.WORKING_VERSION_START:
            raise HTTPException(409, 'O rascunho mudou. Atualize a visualização.')
        raise HTTPException(404, 'Revisão não encontrada.')
    project = json.loads(saved)
    projects.validate_project(project)
    media = {r['name']: dict(r) for r in con.execute('SELECT * FROM visual_resources WHERE project_id=?', (row['id'],))}
    count = len(project['pages'])
    visible = look_series.visible_numbers(project)
    issues = []
    selection = project.get('resources', {})
    for name, page in [('cover', 1), ('logo', 2)]:
        if name == 'cover' and not project['pages'][0]['locked']:
            cover = project['pages'][0]
            if not (cover['fields'] or any(i['visible'] and (i.get('slot') or {}).get('state') not in ('empty', 'unused', 'excluded') for i in cover['images'] + cover['graphics'])):
                issues.append({'page': 1, 'field': 'cover', 'problem': 'Capa vazia'})
            continue
        if selection.get(name) not in media:
            issues.extend({'page': n, 'field': name, 'problem': 'Capa ausente' if page == 1 else 'Logo ausente'} for n in ([1] if page==1 else range(2, count + 1)))
    required = ['layer-manifest.json'] + [f'layer-pages/{n:02d}.json' for n in range(2, count + 1)]
    missing = [name for name in required if name not in media]
    if missing:
        issues.append({'page': 0, 'field': 'reference', 'problem': 'Material de referência não preparado neste projeto'})
    catalog = json.loads(media['layer-manifest.json']['body']) if 'layer-manifest.json' in media else {'pages':[{'images':[], 'graphics':[]} for _ in range(count)]}
    templates = [json.loads(media[f'layer-pages/{n:02d}.json']['body']) if f'layer-pages/{n:02d}.json' in media else {'defs':'','sequence':[]} for n in range(1, count + 1)]
    if project['source'] != projects.MODEL_REFERENCE:
        projects.validate_catalog(project, catalog)
    visible_set = set(visible)
    visible_project = {**project, 'pages': [p for p in project['pages'] if p['number'] in visible_set]}
    system_fonts = font_requirements.dependencies([visible_project])
    for filename,item in system_fonts.items():
        if item['sha256'] is None:
            issues.append({'page':0,'field':filename,'problem':'Fonte do sistema ausente'})
    issues.extend(hair_color_policy.pending(project, media))
    for page in project['pages']:
        for item in page['images'] + page['graphics']:
            if 'hair_color' in project and item['id'] in (hair_color_policy.PHOTO, hair_color_policy.CHART):
                continue
            slot = item.get('slot')
            if not slot or slot['state'] in ('unused','excluded'):
                continue
            problem = None
            if item['asset'] == 'original' and (slot['role']=='foto_cliente' or slot['state']=='empty'):
                problem = 'Imagem não preenchida'
            elif item['asset'] not in ('original','shape') and item['asset'] not in media:
                problem = 'Arquivo de imagem ausente'
            if problem:
                issues.append({'page':page['number'],'field':item['id'],'name':item['name'],'problem':problem,'required':slot['required'],'kind':'image_pending'})
    display_number = {number: index for index, number in enumerate(visible, 1)}
    issues = [{**issue, 'page': display_number.get(issue['page'], 0)} for issue in issues
              if issue['page'] == 0 or issue['page'] in display_number]
    result = {'project': project, 'catalog': catalog, 'templates': templates, 'resources': list(media),
              'initialIssues': issues, 'systemFonts': system_fonts, 'visiblePages': visible}
    return result, media, issues, saved


def run_renderer(payload, media, mode):
    editor = Path(os.getenv('DOSSIE_EDITOR_ROOT', ''))
    if not str(editor) or not (editor / 'render-worker.mjs').is_file() or not (editor / 'dist/index.html').is_file():
        raise ValueError('Configure DOSSIE_EDITOR_ROOT e gere o build do editor antes da renderização.')
    node = shutil.which('node')
    if not node:
        raise ValueError('Node não disponível no PATH da API.')
    with tempfile.TemporaryDirectory(prefix='dossie-render-') as temporary:
        root = Path(temporary)
        folder = root / 'resources'
        folder.mkdir()
        for name, item in media.items():
            target = folder / name
            if not target.resolve().is_relative_to(folder.resolve()):
                raise ValueError('Caminho de recurso inválido.')
            target.parent.mkdir(parents=True, exist_ok=True)
            if hashlib.sha256(item['body']).hexdigest() != item['sha256']:
                raise ValueError('Recurso alterado ou corrompido.')
            target.write_bytes(item['body'])
        (root / 'snapshot.json').write_text(json.dumps(payload, ensure_ascii=False), encoding='utf-8')
        try:
            process = subprocess.run([node, str(editor / 'render-worker.mjs'), str(root / 'snapshot.json'), str(folder), str(root / 'result'), mode], capture_output=True, text=True, encoding='utf-8', timeout=240)
        except subprocess.TimeoutExpired:
            raise ValueError('A renderização excedeu 240 segundos. Nenhum PDF foi registrado; o projeto continua preservado.') from None
        if process.returncode:
            raise ValueError('Renderização não concluída: ' + process.stderr[-1500:])
        result = json.loads((root / 'result/render-result.json').read_text(encoding='utf-8'))
        files = {p.name: p.read_bytes() for p in (root / 'result').iterdir() if p.is_file()}
        return result, files


def report(project_id, revision, digest, issues, page_count):
    text = f'# Checklist visual do dossiê\n\nProjeto: `{project_id}` · Revisão: **{revision}** · SHA256: `{digest}`\n\nNenhuma correção automática. Ausência de alerta não comprova qualidade estética ou correção profissional. Formas/traços legítimos não são considerados placeholders.\n\n'
    for number in range(1, page_count + 1):
        text += f'## Página {number:02d}\n\n![Página {number:02d}](pagina-{number:02d}.png)\n\n'
        matches = [i for i in issues if i.get('page') in (0, number)]
        text += ''.join('- **' + str(i['field']).replace('\n', ' ') + '**: ' + str(i['problem']).replace('\n', ' ') + '\n' for i in matches) or 'Nenhum alerta automatizado nesta página. Conferir com a consultora.\n'
        text += '\n'
    return text


def issue_key(issue):
    return issue['page'], issue['field'], issue['problem']


def preview_response(artifact, revision, digest, metadata):
    return {'id': artifact, 'revision': revision, 'kind': 'preview', 'sha256': digest,
            'issues': metadata['issues'], 'pages': metadata['pages'], 'pdf_ready': metadata['pdf_ready'],
            'working': revision >= projects.WORKING_VERSION_START}


def preview_build():
    editor = Path(os.getenv('DOSSIE_EDITOR_ROOT', ''))
    build_files = [editor / 'render-worker.mjs', editor / 'dist/index.html']
    return [hashlib.sha256(p.read_bytes()).hexdigest() for p in build_files if p.is_file()]


def generate(sid, revision, kind, *, latest_only=False, delivery=False):
    working = revision >= projects.WORKING_VERSION_START
    latest_only = latest_only or working
    with projects.connect() as con:
        resources.schema(con)
        schema(con)
        con.execute('BEGIN')
        row = resources.scope(con, sid)
        if delivery:
            session = json.loads(con.execute(
                'SELECT body FROM sessions WHERE id=? AND consultant_id=?', (sid, store.owner()),
            ).fetchone()['body'])
            previous = session.get('entrega')
            if previous:
                if revision in (previous['revision'], previous.get('working_version')) and previous.get('artifact_id'):
                    return {'id': previous['artifact_id'], 'revision': previous['revision'], 'session': session}
                raise HTTPException(409, 'Reabra o atendimento para gerar outra entrega.')
        if latest_only and row['revision'] != revision:
            raise HTTPException(409, 'Há uma revisão mais recente. Atualize a visualização para baixar o PDF.')
        payload, media, issues, original = snapshot(con, row, revision)
        pid = row['id']
        digest = hashlib.sha256(original.encode('utf-8')).hexdigest()
        resource_hashes = {name: item['sha256'] for name, item in media.items()}
        if kind == 'preview':
            build = preview_build()
            cached = con.execute(
                "SELECT id, sha256, metadata FROM visual_artifacts WHERE project_id=? AND revision=? AND kind='preview' ORDER BY rowid DESC LIMIT 1",
                (pid, revision),
            ).fetchone()
            if cached:
                previous = json.loads(cached['metadata'])
                if (previous['pdf_ready'] and previous['project_sha256'] == digest
                        and previous['resources'] == resource_hashes and previous['systemFonts'] == payload['systemFonts']
                        and previous.get('build') == build):
                    return preview_response(cached['id'], revision, cached['sha256'], previous)
    blockers = [i for i in issues if not (i.get('kind')=='image_pending' and (kind=='review-pdf' or i.get('required') is False))]
    if kind in ('pdf','review-pdf') and blockers:
        raise HTTPException(422, {'message': 'Recursos incompletos; prepare-os antes de gerar PDF/checklist com miniaturas.', 'issues': issues})
    payload['review'] = kind in ('preview', 'review-pdf')
    result, files = run_renderer(payload, media, kind if kind in ('pdf','review-pdf') else 'audit')
    page_count = len(payload['visiblePages'])
    if result['pages'] != page_count:
        raise HTTPException(503, 'O renderizador devolveu uma quantidade incorreta de páginas.')
    if kind in ('preview', 'acceptance'):
        expected = {f'pagina-{n:02d}.png' for n in range(1, page_count + 1)}
        if expected != {name for name in files if name.endswith('.png')}:
            raise HTTPException(503, 'A renderização não gerou todas as miniaturas. Tente novamente.')
    issues += result['issues']
    if delivery and result.get('pdfBlockers'):
        raise HTTPException(422, {'message': 'A revisão tem pendências para entrega.', 'issues': result['pdfBlockers']})
    metadata = {'revision': revision, 'project_sha256': digest, 'renderer': result['renderer'], 'issues': issues,
                'systemFonts': payload['systemFonts'], 'resources': resource_hashes, 'pages': result['pages']}
    if kind == 'preview':
        pdf_blockers = {issue_key(i) for i in blockers + result['pdfBlockers']}
        unique = {issue_key(i): i for i in result['pdfBlockers'] + issues}
        issues = [{**i, 'blocking': k in pdf_blockers} for k, i in unique.items()]
        metadata.update(issues=issues, pdf_ready=not pdf_blockers, build=build)
    if kind in ('pdf','review-pdf'):
        body = files['dossie.pdf']
    else:
        if kind == 'acceptance':
            files['relatorio.md'] = report(pid, revision, digest, issues, page_count).encode('utf-8')
        stream = io.BytesIO()
        with zipfile.ZipFile(stream, 'w', zipfile.ZIP_STORED if kind == 'preview' else zipfile.ZIP_DEFLATED) as archive:
            for name, data in files.items():
                archive.writestr(name, data)
        body = stream.getvalue()
    artifact = str(uuid4())
    checksum = hashlib.sha256(body).hexdigest()
    with projects.connect() as con:
        schema(con)
        con.execute('BEGIN IMMEDIATE')
        current = resources.scope(con, sid)
        if current['id'] != pid:
            raise HTTPException(409, 'Projeto alterado durante a renderização.')
        if latest_only and current['revision'] != revision:
            raise HTTPException(409, 'Há uma revisão mais recente. Atualize a visualização para baixar o PDF.')
        when = store.now()
        saved_revision = revision
        if working and delivery:
            official = projects.official_current(con, sid, current['owner'])
            saved_revision = official['revision']
            if projects.snapshot_body(con, official, saved_revision) is not None:
                saved_revision += 1
            con.execute('INSERT INTO visual_project_revisions VALUES (?,?,?,?)',
                        (pid, saved_revision, original, when))
            con.execute('UPDATE visual_projects SET revision=?, updated_at=? WHERE id=?',
                        (saved_revision, when, pid))
            con.execute('UPDATE visual_working_drafts SET body=NULL, updated_at=? WHERE project_id=?',
                        (when, pid))
        if working:
            con.execute("DELETE FROM visual_artifacts WHERE project_id=? AND revision>=? AND kind=?",
                        (pid, projects.WORKING_VERSION_START, kind))
        metadata['revision'] = saved_revision
        con.execute('INSERT INTO visual_artifacts VALUES (?,?,?,?,?,?,?,?)',
                    (artifact, pid, saved_revision, kind, checksum, json.dumps(metadata, ensure_ascii=False), body, when))
        if delivery:
            entrega = {'artifact_id': artifact, 'revision': saved_revision, 'quando': when}
            if working:
                entrega['working_version'] = revision
            closed = store.mutate_in_transaction(
                con, sid, session['revision'], 'dossie_entregue',
                lambda record: record.update(entrega=entrega),
            )
            return {'id': artifact, 'revision': saved_revision, 'session': closed}
    if kind == 'preview':
        return preview_response(artifact, revision, checksum, metadata)
    return {'id': artifact, 'revision': revision, 'kind': kind, 'sha256': checksum, 'issues': issues}


@router.post('/sessions/{sid}/visual-project/revisions/{revision}/pdf', status_code=201)
def create_pdf(sid: str, revision: int, latest_only: bool = False):
    return generate(sid, revision, 'pdf', latest_only=latest_only)


@router.post('/sessions/{sid}/visual-project/revisions/{revision}/delivery', status_code=201)
def deliver(sid: str, revision: int):
    return generate(sid, revision, 'pdf', latest_only=True, delivery=True)


class ReopenInput(BaseModel):
    revision: int = Field(ge=0)


@router.post('/sessions/{sid}/reopen')
def reopen(sid: str, body: ReopenInput):
    def reopen_record(record):
        if not record.get('entrega'):
            raise HTTPException(409, 'O atendimento já está em andamento.')
        record.pop('entrega')

    return store.mutate(sid, body.revision, 'atendimento_reaberto', reopen_record)


@router.post('/sessions/{sid}/visual-project/revisions/{revision}/preview', status_code=201)
def create_preview(sid: str, revision: int):
    return generate(sid, revision, 'preview')


@router.get('/sessions/{sid}/visual-project/previews/{artifact_id}/pages/{page}')
def preview_page(sid: str, artifact_id: str, page: int):
    with projects.connect() as con:
        schema(con)
        project = resources.scope(con, sid)
        row = con.execute(
            "SELECT rowid, metadata FROM visual_artifacts WHERE id=? AND project_id=? AND kind='preview'",
            (artifact_id, project['id']),
        ).fetchone()
        if not row:
            raise HTTPException(404, 'Visualização não encontrada.')
        if not 1 <= page <= json.loads(row['metadata'])['pages']:
            raise HTTPException(404, 'Página não encontrada.')
        with con.blobopen('visual_artifacts', 'body', row['rowid'], readonly=True) as blob:
            from .visual_models import SeekableModelBlob
            with zipfile.ZipFile(SeekableModelBlob(blob)) as archive:
                try:
                    image = archive.read(f'pagina-{page:02d}.png')
                except KeyError:
                    raise HTTPException(404, 'Miniatura não encontrada.') from None
    return Response(image, media_type='image/png', headers={
        'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
    })


@router.post('/sessions/{sid}/visual-project/revisions/{revision}/acceptance', status_code=201)
def create_acceptance(sid: str, revision: int):
    return generate(sid, revision, 'acceptance')


@router.post('/sessions/{sid}/visual-project/revisions/{revision}/review-pdf', status_code=201)
def create_review_pdf(sid: str, revision: int):
    return generate(sid, revision, 'review-pdf')


@router.get('/sessions/{sid}/visual-project/artifacts/{artifact_id}')
def download(sid: str, artifact_id: str):
    with projects.connect() as con:
        schema(con)
        row = resources.scope(con, sid)
        artifact = con.execute("SELECT * FROM visual_artifacts WHERE id=? AND project_id=? AND kind<>'preview'", (artifact_id, row['id'])).fetchone()
        if not artifact:
            raise HTTPException(404, 'Arquivo não encontrado.')
        extension, mime = ('pdf', 'application/pdf') if artifact['kind'] in ('pdf','review-pdf') else ('zip', 'application/zip')
        suffix = '-conferencia' if artifact['kind']=='review-pdf' else ''
        return Response(artifact['body'], media_type=mime, headers={'Content-Disposition': f'attachment; filename="dossie-revisao-{artifact["revision"]}{suffix}.{extension}"', 'Cache-Control': 'private, no-store'})
