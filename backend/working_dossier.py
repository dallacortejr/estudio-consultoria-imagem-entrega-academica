"""Rascunho único por atendimento e preenchimento a partir de fontes explícitas."""
from hashlib import sha256
import json
import re
import sqlite3

from fastapi import HTTPException

from . import standard_layout, store, visual_projects as projects

PANEL = 'guia-p36-vu-fundo-diagnostico'
PALETTE_IMAGE = 'guia-p36-i001'
PALETTE_CAPTION = 'guia-p36-t004'
FIELDS = {
    'guia-p04-t003': ('temperamento', 'primario', 'Seu temperamento dominante é: '),
    'guia-p07-t003': ('temperamento', 'secundario', 'Seu temperamento complementar é: '),
    'guia-p10-t003': ('visagismo', 'contraste_faixa', ''),
    'guia-p12-t003': ('visagismo', 'formato_rosto', ''),
    'guia-p13-t003': ('visagismo', 'formato_rosto', ''),
    'guia-p14-t006': ('visagismo', 'terco_superior_cm', ''),
    'guia-p14-t009': ('visagismo', 'terco_medio_cm', ''),
    'guia-p14-t011': ('visagismo', 'terco_inferior_cm', ''),
    'guia-p27-t005': ('medidas', 'biotipo_confirmado', ''),
    'guia-p28-t003': ('medidas', 'tronco_cm', ''),
    'guia-p28-t004': ('medidas', 'pernas_cm', ''),
    'guia-p29-t004': ('medidas', 'objetivo_cintura', ''),
    'guia-p60-t003': ('coloracao', 'metais', ''),
}


def digest(value):
    return sha256(value.encode('utf-8')).hexdigest()


def document_text(content):
    return '\n'.join(text_of(block) for block in content.get('content', []))


def text_of(node):
    return node.get('text', '') + ''.join(text_of(child) for child in node.get('content', []))


def document(lines):
    return {'type': 'doc', 'content': [
        {'type': 'paragraph', **({'content': [{'type': 'text', 'text': line}]} if line else {})}
        for line in (lines or [''])
    ]}


def value(raw):
    return str(raw).strip() if raw is not None else ''


def session_for(con, sid):
    owner = store.owner()
    projects.owned_session(con, sid, owner)
    return json.loads(con.execute('SELECT body FROM sessions WHERE id=? AND consultant_id=?',
                                  (sid, owner)).fetchone()[0])


def open_project(con, sid):
    from . import visual_models, visual_resources

    session = session_for(con, sid)
    owner = store.owner()
    visual_models.schema(con)
    visual_resources.schema(con)
    try:
        row = projects.current(con, sid, owner)
    except HTTPException as exc:
        if exc.status_code != 404:
            raise
        if not standard_layout.enabled():
            raise HTTPException(409, 'Ative o modelo padrão de 69 páginas.')
        created = visual_models.create_from_model(con, sid, standard_layout.PRODUCT_ID, working=True)
        row = projects.current(con, created['sid'], owner)
    current = projects.response(con, row)
    if len(current['project']['pages']) != 69:
        raise HTTPException(409, 'Este dossiê pertence ao acervo histórico. Abra um atendimento com o modelo de 69 páginas.')
    if session.get('entrega'):
        return current
    if not current.get('working'):
        draft = projects.working_row(con, row['id'])
        version = draft['version'] + 1 if draft else projects.WORKING_VERSION_START
        applied = draft['applied'] if draft else '{}'
        con.execute('INSERT INTO visual_working_drafts VALUES (?,?,?,?,?) '
                    'ON CONFLICT(project_id) DO UPDATE SET version=excluded.version, body=excluded.body, updated_at=excluded.updated_at',
                    (row['id'], version, json.dumps(current['project'], ensure_ascii=False), applied, store.now()))
    synchronize(con, session)
    return projects.response(con, projects.current(con, sid, owner))


def synchronize(con, session):
    if session.get('entrega') or not con.execute(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='visual_working_drafts'"
    ).fetchone():
        return
    cursor = con.cursor()
    cursor.row_factory = sqlite3.Row
    draft = cursor.execute(
        'SELECT d.* FROM visual_working_drafts d JOIN visual_projects p ON p.id=d.project_id '
        'WHERE p.sid=? AND p.owner=? AND d.body IS NOT NULL', (session['id'], store.owner())
    ).fetchone()
    if not draft:
        return
    project = json.loads(draft['body'])
    before = json.dumps(project, ensure_ascii=False, sort_keys=True)
    applied = json.loads(draft['applied'])
    original_factory = con.row_factory
    try:
        con.row_factory = sqlite3.Row
        update_fields(con, project, session, applied, draft['project_id'])
    finally:
        con.row_factory = original_factory
    after = json.dumps(project, ensure_ascii=False, sort_keys=True)
    if before != after:
        encoded = projects.validate_project(project)
        con.execute('UPDATE visual_working_drafts SET body=?, version=version+1, applied=?, updated_at=? WHERE project_id=?',
                    (encoded, json.dumps(applied), store.now(), draft['project_id']))
    elif json.loads(draft['applied']) != applied:
        con.execute('UPDATE visual_working_drafts SET applied=? WHERE project_id=?',
                    (json.dumps(applied), draft['project_id']))


def update_fields(con, project, session, applied, project_id):
    fields = {f['id']: f for page in project['pages'] if not page['locked'] for f in page['fields']}
    integration = project.setdefault('integration', {'origin': None, 'bindings': []})
    bindings = {item['field_id']: item for item in integration['bindings']}
    for ident, binding in bindings.items():
        if binding.get('source_kind') or ident not in fields:
            continue
        field = fields[ident]
        block = session['paginas'].get(binding['block'], {})
        text = block.get('texto', '').strip()
        if (not block.get('aprovada') or not text or digest(document_text(field['content'])) != binding['source_hash']
                or digest(text) == binding['source_hash']):
            continue
        field['content'] = document(text.splitlines())
        binding.update(source_hash=digest(text), source_revision=session['revision'])

    assessment = session['avaliacao']
    title = ' '.join(value(session.get('cliente', {}).get('nome')).split())
    values = {projects.COVER_NAME_FIELD: title}
    if project.get('visual_model', {}).get('id') == standard_layout.PRODUCT_ID:
        color = assessment.get('coloracao', {})
        confirmed = value(color.get('confirmada_pelo_consultor')).lower() in ('sim', 'true', '1')
        for ident, (group, key, prefix) in FIELDS.items():
            raw = value(assessment.get(group, {}).get(key)) if group != 'coloracao' or confirmed else ''
            values[ident] = prefix + raw + (' cm' if key.endswith('_cm') else '') if raw else ''
        medidas = assessment.get('medidas', {})
        values['guia-p27-t003'] = '\n'.join(
            f'{label} · {value(medidas[key])} cm' for key, label in (
                ('ombro_cm', 'Ombros'), ('busto_cm', 'Busto'), ('torax_cm', 'Tórax'),
                ('cintura_cm', 'Cintura'), ('quadril_cm', 'Quadril'),
            ) if value(medidas.get(key))
        )
        set_palette(con, project, applied, project_id, session, fields)
        set_temperament_art(con, project, applied, project_id, assessment.get('temperamento', {}))
    for ident, text in values.items():
        field = fields.get(ident)
        if not field or field.get('category') == 'padrao_consultora':
            continue
        binding = bindings.get(ident)
        if binding:
            if ident != projects.COVER_NAME_FIELD or binding.get('source_kind') != 'ficha':
                continue
            if binding['source_hash'] != digest(text_of(field['content']).strip()):
                continue
            applied.setdefault(ident, field['content'])
        existing = field['content']
        if (ident in applied and applied[ident] != existing) or (ident not in applied and text_of(existing).strip()):
            applied[ident] = None
            continue
        if len(text) > 300 or (not text and ident not in applied):
            continue
        updated = document(text.splitlines())
        if updated != existing:
            field['content'] = updated
            if binding:
                integration['bindings'].remove(binding)
        applied[ident] = updated


def set_palette(con, project, applied, project_id, session, fields):
    from . import personal_color, visual_resources

    page = project['pages'][35]
    chart = next((item for item in page['images'] if item['id'] == PALETTE_IMAGE), None)
    caption = fields.get(PALETTE_CAPTION)
    if (not chart or not caption or chart['locked'] or
            chart['slot']['state'] in ('unused', 'excluded')):
        return
    current = [chart['asset'], caption['content']]
    if PALETTE_IMAGE in applied:
        if applied[PALETTE_IMAGE] != current:
            applied[PALETTE_IMAGE] = None
            return
    elif chart['asset'] != 'original' or text_of(caption['content']).strip():
        return
    confirmed, item = personal_color.session_palette(con, session['id'], store.owner())
    if not confirmed or not item:
        if PALETTE_IMAGE in applied:
            chart.update(asset='original', visible=False)
            chart['slot']['state'] = 'empty'
            caption['content'] = document([])
            applied[PALETTE_IMAGE] = [chart['asset'], caption['content']]
        return
    palette, image = personal_color.palette_asset(personal_color.CATALOG, item['id'])
    visual_resources.put(con, project_id, palette['asset'], image, 'image/png')
    chart.update(asset=palette['asset'], visible=True, name='Cartela padrão — ' + palette['name'])
    chart['slot']['state'] = 'filled'
    caption['content'] = document(['Sua cartela é:', palette['name'].upper()])
    applied[PALETTE_IMAGE] = [chart['asset'], caption['content']]


def set_temperament_art(con, project, applied, project_id, temperament):
    import base64
    from . import dossier_visual, visual_resources

    if not con.execute("SELECT 1 FROM sqlite_master WHERE name='dossier_support' AND type='table'").fetchone():
        return
    for number, key in ((4, 'primario'), (7, 'secundario')):
        ident = f'guia-p{number:02d}-i001'
        layer = next((i for i in project['pages'][number-1]['images'] if i['id'] == ident), None)
        if not layer or layer['locked'] or layer['slot']['state'] in ('unused', 'excluded'):
            continue
        current = [layer['asset'], layer['visible']]
        if ident in applied and applied[ident] != current or ident not in applied and current != ['original', False]:
            applied[ident] = None
            continue
        support = con.execute('SELECT body FROM dossier_support WHERE owner=? AND kind=?',
                              (store.owner(), dossier_visual.normalized(temperament.get(key)))).fetchone()
        if support:
            data = base64.b64decode(json.loads(support[0])['data_url'].partition(',')[2])
            info = visual_resources.inspect_image(data)
            asset = info['filename']
            visual_resources.put(con, project_id, asset, data, info['mime'])
            layer.update(asset=asset, visible=True)
            layer['slot']['state'] = 'filled'
        elif ident in applied:
            layer.update(asset='original', visible=False)
            layer['slot']['state'] = 'empty'
        else:
            continue
        applied[ident] = [layer['asset'], layer['visible']]


def save_editor(con, row, project):
    before = projects.response(con, row)['project']
    if len(before['pages']) == 69:
        old = next((g for g in before['pages'][35]['graphics'] if g['id'] == PANEL), None)
        new = next((g for g in project['pages'][35]['graphics'] if g['id'] == PANEL), None)
        if old and (not new or not re.fullmatch(r'#[0-9a-fA-F]{6}', new.get('fill', '')) or
                    {**old, 'fill': new['fill']} != new):
            raise HTTPException(422, 'Altere somente a cor de fundo do diagnóstico.')
    if project != before:
        con.execute('UPDATE visual_working_drafts SET body=?, version=version+1, updated_at=? WHERE project_id=?',
                    (json.dumps(project, ensure_ascii=False), store.now(), row['id']))
