"""Modelos aprovados privados por conta. Nenhuma leitura do acervo na importação."""
import base64
import hashlib
import io
import json
import re
import zipfile
from uuid import uuid4
from xml.etree import ElementTree as ET

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import Response
from . import standard_art
from . import chromatic_layout, color_layout, glasses, jewelry_references, localized_goals, makeup_layout, standard_layout, store, visual_projects as projects, visual_resources as resources

router = APIRouter()
SVG = 'http://www.w3.org/2000/svg'
XLINK = 'http://www.w3.org/1999/xlink'
ET.register_namespace('', SVG)
ET.register_namespace('xlink', XLINK)
TAGS = {'svg','g','defs','path','rect','circle','ellipse','line','polyline','polygon','clipPath','mask','image','use','linearGradient','radialGradient','stop','pattern'}


def xml_root(markup):
    if not isinstance(markup, str) or re.search(r'<!|<\?', markup):
        raise ValueError('SVG inválido.')
    try:
        root = ET.fromstring(f'<svg xmlns="{SVG}" xmlns:xlink="{XLINK}">{markup}</svg>')
    except ET.ParseError:
        raise ValueError('SVG inválido.') from None
    for el in root.iter():
        if el.tag not in {f'{{{SVG}}}{t}' for t in TAGS}:
            raise ValueError('Elemento SVG não permitido.')
        for key, value in el.attrib.items():
            short = key.split('}')[-1]
            if short.lower().startswith('on') or short in {'style','class'}:
                raise ValueError('SVG ativo não permitido.')
            if short == 'href' and not re.fullmatch(r'#[\w.-]+|\./image-assets/[a-f0-9]{64}\.(?:png|jpg|webp)', value):
                raise ValueError('Referência SVG não permitida.')
            if re.search(r'url\((?!#[\w.-]+\))', value, re.I):
                raise ValueError('URL externa não permitida.')
    return root


def references(markup):
    root = xml_root(markup)
    refs = set(re.findall(r'url\(#([\w.-]+)\)', markup))
    assets = set()
    for element in root.iter():
        for key, value in element.attrib.items():
            if key.split('}')[-1] == 'href':
                if value.startswith('#'):
                    refs.add(value[1:])
                else:
                    assets.add(value[2:])
    return refs, assets


def prune_defs(defs, markup):
    """Mantém apenas definições alcançáveis; fotos ocultas não viajam no pacote."""
    root = xml_root(defs)
    definitions = {el.attrib['id']: el for el in root.iter() if 'id' in el.attrib}
    pending, assets = references(markup)
    seen = set()
    while pending:
        key = pending.pop()
        if key in seen:
            continue
        if key not in definitions:
            raise ValueError('Definição SVG ausente: ' + key)
        seen.add(key)
        more, images = references(ET.tostring(definitions[key], encoding='unicode'))
        pending |= more - seen
        assets |= images
    return '<defs>' + ''.join(ET.tostring(definitions[k], encoding='unicode') for k in sorted(seen)) + '</defs>', assets


def schema(con):
    con.execute('''CREATE TABLE IF NOT EXISTS visual_models (
        id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES consultants(id),
        project TEXT NOT NULL, bundle BLOB NOT NULL, sha256 TEXT NOT NULL,
        created_at TEXT NOT NULL)''')


def inspect_bundle(body, *, attendance_snapshot=False):
    try:
        return _inspect_bundle(body, attendance_snapshot)
    except (KeyError,TypeError,AttributeError,IndexError,RecursionError) as exc:
        raise ValueError('Estrutura do modelo inválida.') from exc


def _inspect_bundle(body, attendance_snapshot):
    try:
        with zipfile.ZipFile(io.BytesIO(body)) as z:
            infos = z.infolist()
            if len(infos) > 4000 or len({i.filename for i in infos}) != len(infos) or sum(i.file_size for i in infos) > resources.MAX_BUNDLE:
                raise ValueError('Pacote excede os limites ou contém duplicações.')
            if any(i.flag_bits & 1 or i.is_dir() for i in infos):
                raise ValueError('Pacote inválido.')
            files = {i.filename: z.read(i) for i in infos}
    except zipfile.BadZipFile:
        raise ValueError('Pacote ZIP inválido.') from None
    manifest = json.loads(files.get('manifest.json', b'{}'))
    if manifest.get('format') != 'dossie-approved-model' or manifest.get('mapping_revision') != 8 or manifest.get('visual_revision') != 18:
        raise ValueError('Use o pacote do mapa 008/revisão visual 018.')
    if set(files) != {'manifest.json'} | set(manifest.get('files', {})):
        raise ValueError('Manifesto incompleto.')
    for name, digest in manifest['files'].items():
        if hashlib.sha256(files[name]).hexdigest() != digest:
            raise ValueError('Hash inválido: ' + name)
    project = json.loads(files['project.json'])
    catalog = json.loads(files['resources/layer-manifest.json'])
    projects.validate_project(project, catalog)
    if project['source'] != projects.MODEL_REFERENCE:
        expected = {f'resources/layer-pages/{page["number"]:02d}.json' for page in project['pages']}
        if expected != {name for name in files if name.startswith('resources/layer-pages/')}:
            raise ValueError('Arquivos de página incompatíveis com o catálogo.')
    needed = set()
    for page, cat in zip(project['pages'], catalog['pages']):
        if cat['number'] != page['number']:
            raise ValueError('Catálogo fora de ordem.')
        for field in page['fields']:
            if field.get('category') != 'padrao_consultora' and any(n.get('text') for n in walk(field['content'])):
                legacy_label = (project.get('visual_model') or {}).get('id') == standard_layout.EXAMPLE_4_ID and makeup_layout.legacy_legend(field)
                if not (attendance_snapshot and (has_initial_cover_name(project, field) or legacy_label)):
                    raise ValueError('Modelo contém textos pessoais.')
        markup = ''
        by_id = {i['id']: i for i in page['images'] + page['graphics']}
        if (attendance_snapshot and page['number'] == 47 and
                (project.get('visual_model') or {}).get('id') == standard_layout.EXAMPLE_4_ID):
            # Esta edição acrescentou três molduras independentes depois de fechar seu catálogo.
            for image in page['images']:
                if (image['id'] in chromatic_layout.LOOK_OPENING and image.get('sourceId') is None and
                        image.get('slot', {}).get('role') == 'referencia_sugerida' and
                        image['slot'].get('state') == 'filled' and resources.ASSET.fullmatch(image['asset'])):
                    needed.add(image['asset'])
        for entry in cat['images'] + cat['graphics']:
            item = by_id.get(entry['id'])
            if not item:
                raise ValueError('Camada ausente no modelo.')
            slot = item.get('slot', {})
            if slot.get('role') not in {'foto_cliente','material_padrao','referencia_sugerida'}:
                raise ValueError('Camada sem classificação aprovada.')
            if slot['role']=='foto_cliente' and (slot['state'] not in ('empty','unused','excluded') or item['asset']!='original'):
                raise ValueError('O modelo deve começar sem fotos de clientes.')
            source_markup = entry.get('layerMarkup', entry.get('originalMarkup',''))
            if slot.get('state') in {'empty','excluded'}:
                if source_markup or entry.get('originalMarkup') or item['visible']:
                    raise ValueError('Espaço vazio contém imagem histórica.')
            else:
                markup += source_markup
                if item['asset'] not in ('original','shape'):
                    needed.add(item['asset'])
        scene = files[f'resources/layer-pages/{page["number"]:02d}.json']
        if project['source'] != projects.MODEL_REFERENCE and hashlib.sha256(scene).hexdigest() != cat.get('sceneSha256'):
            raise ValueError('Composição da página não corresponde ao catálogo.')
        template = json.loads(scene)
        markup += ''.join(e['markup'] for e in template['sequence'] if e['type'] == 'static')
        # Recompute reachability rather than trusting unused private definitions.
        clean, assets = prune_defs(template['defs'], markup)
        original_ids = {e.attrib['id'] for e in xml_root(template['defs']).iter() if 'id' in e.attrib}
        clean_ids = {e.attrib['id'] for e in xml_root(clean).iter() if 'id' in e.attrib}
        if original_ids != clean_ids:
            raise ValueError('Definições não utilizadas no modelo.')
        needed |= assets
    for key in ('cover','logo'):
        if project.get('resources',{}).get(key):
            needed.add(project['resources'][key])
    media = {}
    contract = json.loads(resources.CONTRACT.read_text(encoding='utf-8'))['files']
    for name, data in files.items():
        if name in ('manifest.json','project.json'):
            continue
        if not name.startswith('resources/'):
            raise ValueError('Caminho inválido.')
        relative = name[10:]
        if relative == 'layer-manifest.json' or re.fullmatch(r'layer-pages/\d{2}\.json', relative):
            mime = 'application/json'
        elif relative in needed:
            info = resources.inspect_image(data)
            if relative.split('/')[-1] != info['filename']:
                raise ValueError('Identificação da imagem inválida: ' + relative)
            mime = info['mime']
        elif relative.startswith('fonts/') and relative in contract and hashlib.sha256(data).hexdigest() == contract[relative]['sha256']:
            mime = contract[relative]['mime']
        else:
            raise ValueError('Recurso não utilizado ou desconhecido: ' + relative)
        media[relative] = (data, mime)
    if not needed <= set(media):
        raise ValueError('Imagens ausentes no modelo.')
    return project, media


def walk(node):
    yield node
    for child in node.get('content', []):
        yield from walk(child)


@router.post('/visual-models', status_code=201)
async def install(request: Request, authorized: bool = False):
    if not authorized:
        raise ValueError('Confirme que estes materiais pertencem à própria conta.')
    body = await resources.limited_body(request, resources.MAX_BUNDLE)
    project, _ = inspect_bundle(body)
    mid, when = str(uuid4()), store.now()
    with projects.connect() as con:
        schema(con)
        con.execute('INSERT INTO visual_models VALUES (?,?,?,?,?,?)', (mid,store.owner(),json.dumps(project,ensure_ascii=False),body,hashlib.sha256(body).hexdigest(),when))
    return {'id':mid,'mapping_revision':8,'visual_revision':18,'created_at':when}


def available_models(con, owner):
    return con.execute(
        'SELECT id, created_at, project FROM visual_models WHERE owner=? ORDER BY created_at DESC, rowid DESC', (owner,)
    ).fetchall()


def model_choices(con, owner):
    choices = []
    default = None
    for row in available_models(con, owner):
        project = json.loads(row['project'])
        legacy = project['source'] == projects.MODEL_REFERENCE
        if legacy and default is not None:
            continue
        choices.append({'id': row['id'], 'pages': len(project['pages']),
                        'label': 'Modelo da conta' if legacy else project['pages'][0]['title']})
        if legacy:
            default = row['id']
    if standard_layout.enabled():
        shared = [{'id': model_id, 'pages': pages, 'label': label}
                  for model_id, pages, label in standard_layout.SHARED_CHOICES]
        return {'models': shared + choices, 'default_id': standard_layout.PRODUCT_ID}
    return {'models': choices, 'default_id': default or (choices[0]['id'] if choices else None)}


@router.get('/visual-models/options')
def options():
    with projects.connect() as con:
        schema(con)
        return model_choices(con, store.owner())


@router.get('/visual-models/current')
def current_model():
    with projects.connect() as con:
        schema(con)
        owner = store.owner()
        selected = model_choices(con, owner)['default_id']
        row = con.execute('SELECT id,created_at FROM visual_models WHERE owner=? AND id=?', (owner, selected)).fetchone()
        return {'model':dict(row) if row else shared_model_info()}


def shared_model_info():
    if standard_layout.enabled():
        return {'id':standard_layout.PRODUCT_ID, 'created_at':None}
    return None


@router.get('/visual-models/base')
def approved_base(model_id: str | None = None):
    with projects.connect() as con:
        schema(con)
        owner = store.owner()
        selected = model_id or model_choices(con, owner)['default_id']
        if selected in standard_layout.SHARED_MODELS and standard_layout.enabled():
            with zipfile.ZipFile(io.BytesIO(standard_layout.shared_bundle(selected))) as archive:
                project = json.loads(archive.read('project.json'))
            if selected == standard_layout.PRODUCT_ID:
                standard_art.apply(project)
            if selected == standard_layout.EXAMPLE_4_ID:
                color_layout.activate(project)
                chromatic_layout.activate(project)
                makeup_layout.apply(project, makeup_layout.portrait())
                jewelry_references.activate(project)
                glasses.activate(project)
                localized_goals.activate(project, localized_goals.illustration()[0])
            return {'id': selected, 'project': project}
        row = con.execute('SELECT id,project FROM visual_models WHERE owner=? AND id=?', (owner, selected)).fetchone()
        if not row:
            raise HTTPException(404, 'Base aprovada indisponível para este atendimento.')
        project = json.loads(row['project'])
        if project['source'] == projects.MODEL_REFERENCE and standard_layout.enabled():
            standard_layout.apply(project)
        return {'id': row['id'], 'project': project}


@router.get('/visual-models/{model_id}/resources/{name:path}')
def base_resource(model_id: str, name: str):
    extension = name.rsplit('.', 1)[-1]
    mime = {'json':'application/json','png':'image/png','jpg':'image/jpeg','webp':'image/webp',
            'ttf':'font/ttf','txt':'text/plain'}.get(extension)
    if not mime or not re.fullmatch(r'layer-manifest\.json|layer-pages/\d{2}\.json|fonts/[\w.-]+|(?:image-assets/)?[a-f0-9]{64}\.(?:png|jpg|webp)', name):
        raise HTTPException(404, 'Recurso da base não encontrado.')
    if model_id in standard_layout.SHARED_MODELS and standard_layout.enabled():
        if model_id == standard_layout.PRODUCT_ID:
            data = standard_art.read(name)
            if data is not None:
                return Response(data, media_type='image/png', headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'})
        if model_id == standard_layout.EXAMPLE_4_ID and re.fullmatch(r'[a-f0-9]{64}\.png', name):
            filename, illustration = localized_goals.illustration()
            if name == filename:
                return Response(illustration, media_type=localized_goals.MIME, headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'})
            diagram = next((body for filename,body in chromatic_layout.artwork().values() if name == filename),None)
            if diagram is not None:
                return Response(diagram, media_type=chromatic_layout.MIME, headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'})
            portrait = makeup_layout.portrait()
            if portrait and name == portrait[0]:
                return Response(portrait[1], media_type='image/png', headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'})
        with zipfile.ZipFile(io.BytesIO(standard_layout.shared_bundle(model_id))) as archive:
            try:
                body = archive.read('resources/' + name)
            except KeyError:
                raise HTTPException(404, 'Recurso da base não encontrado.') from None
        return Response(body, media_type=mime, headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'})
    with projects.connect() as con:
        schema(con)
        row = con.execute('SELECT rowid FROM visual_models WHERE id=? AND owner=?',
                          (model_id, store.owner())).fetchone()
        if not row:
            raise HTTPException(404, 'Recurso da base não encontrado.')
        with con.blobopen('visual_models', 'bundle', row['rowid'], readonly=True) as blob:
            with zipfile.ZipFile(SeekableModelBlob(blob)) as archive:
                try:
                    body = archive.read('resources/' + name)
                except KeyError:
                    raise HTTPException(404, 'Recurso da base não encontrado.') from None
    return Response(body, media_type=mime, headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'})


class SeekableModelBlob:
    """Let ZipFile read selected resources without copying the whole SQLite bundle."""
    def __init__(self, blob):
        self.read = blob.read
        self.seek = blob.seek
        self.tell = blob.tell

    @staticmethod
    def seekable():
        return True


def profile_asset(value, media):
    if not value:
        return None
    _, separator, encoded = value.partition(',')
    if not separator:
        raise ValueError('Logo do perfil inválida. Atualize a imagem em Conta → Perfil.')
    data = base64.b64decode(encoded, validate=True)
    info = resources.inspect_image(data)
    media[info['filename']] = (data, info['mime'])
    return info['filename']


def apply_profile_logos(project, media, profile):
    selection = project.setdefault('resources', {})
    selection.pop('logo', None)
    inner = profile_asset(profile['inner_logo'], media)
    if inner:
        selection['logo'] = inner
    for image in project['pages'][0]['images']:
        if image['id'] == 'guia-p01-i002' and image.get('slot',{}).get('role') == 'material_padrao':
            cover = profile_asset(profile['logo'], media)
            image.update(asset=cover or 'original', visible=bool(cover), fit='contain')
            image['slot']['state'] = 'filled' if cover else 'empty'
            break


def name_document(name):
    return {'type': 'doc', 'content': [{'type': 'paragraph', 'content': [{'type': 'text', 'text': name}]}]}


def name_hash(name):
    return hashlib.sha256(name.encode('utf-8')).hexdigest()


def has_initial_cover_name(project, field):
    if field['id'] != projects.COVER_NAME_FIELD or field.get('category') != 'personalizado_atendimento':
        return False
    name = ''.join(node.get('text', '') for node in walk(field['content']))
    if not name or len(name) > 254 or name != ' '.join(name.split()) or field['content'] != name_document(name):
        return False
    return any(binding.get('source_kind') == 'ficha' and binding['block'] == 'cliente.nome'
               and binding['page'] == 1 and binding['field_id'] == field['id'] and binding['source_hash'] == name_hash(name)
               for binding in (project.get('integration') or {}).get('bindings', []))


def prefill_cover_name(project, session):
    name = ' '.join(((session.get('cliente') or {}).get('nome') or '').split())
    if not name or len(name) > 254:
        return
    cover = project['pages'][0]
    field = next((f for f in cover['fields'] if f['id'] == projects.COVER_NAME_FIELD), None)
    if (cover['locked'] or not field or field.get('category') != 'personalizado_atendimento'
            or any(node.get('text','').strip() for node in walk(field['content']))):
        return
    field['content'] = name_document(name)
    project['integration']['bindings'].append({
        'source_kind': 'ficha', 'block': 'cliente.nome', 'page': 1, 'field_id': field['id'],
        'source_revision': session['revision'], 'source_hash': name_hash(name),
    })


def create_from_model(con, sid, model_id=None, *, working=False):
    owner = store.owner()
    projects.owned_session(con,sid,owner)
    if con.execute('SELECT 1 FROM visual_projects WHERE sid=? AND owner=?',(sid,owner)).fetchone():
        raise HTTPException(409,'O atendimento já possui projeto visual; nenhuma alteração foi feita.')
    selected = model_id or model_choices(con, owner)['default_id']
    model = con.execute('SELECT bundle FROM visual_models WHERE owner=? AND id=?', (owner, selected)).fetchone()
    if model:
        bundle = model['bundle']
    elif selected in standard_layout.SHARED_MODELS and standard_layout.enabled():
        bundle = standard_layout.shared_bundle(selected)
    else:
        raise HTTPException(404, 'Modelo aprovado indisponível nesta conta.')
    project, media = inspect_bundle(bundle)
    if selected == standard_layout.PRODUCT_ID:
        media.update(standard_art.apply(project))
    if selected == standard_layout.EXAMPLE_4_ID:
        color_layout.activate(project)
        media.update(chromatic_layout.activate(project))
        glasses.activate(project)
        filename, illustration = localized_goals.illustration()
        localized_goals.activate(project, filename)
        media[filename] = (illustration, localized_goals.MIME)
    if project['source'] != projects.MODEL_REFERENCE:
        media['model-base.json'] = (json.dumps(project, ensure_ascii=False).encode('utf-8'), 'application/json')
    elif model and standard_layout.enabled():
        standard_layout.apply(project)
    profile = con.execute('SELECT logo,inner_logo,photo FROM consultants WHERE id=?', (owner,)).fetchone()
    apply_profile_logos(project, media, profile)
    if selected == standard_layout.PRODUCT_ID and profile['photo']:
        portrait = next(i for i in project['pages'][-1]['images'] if i['id'] == 'guia-p69-i001')
        portrait.update(asset=profile_asset(profile['photo'], media), visible=True)
        portrait['slot']['state'] = 'filled'
    project['visual_model'] = {'id':selected,'mapping_revision':8,'visual_revision':18}
    if selected == standard_layout.EXAMPLE_4_ID:
        from .hair_color_policy import activate
        from .hair_finish import activate as activate_hair_finish
        activate(project)
        activate_hair_finish(project)
        jewelry_references.activate(project)
        portrait = makeup_layout.portrait()
        if portrait is not None:
            makeup_layout.apply(project, portrait)
            media[portrait[0]] = (portrait[1], 'image/png')
    if selected == standard_layout.PRODUCT_ID:
        from .hair_color_policy import activate
        activate(project)
        project['print_pages'] = {
            'settings': {slot: {'kind': pattern, 'scale': scale} for slot, pattern, scale in (
                ('guia-p55-i001', 'gingham', 'medium'), ('guia-p56-i001', 'watercolor', 'small'),
                ('guia-p57-i001', 'floral', 'small'), ('guia-p57-i002', 'gingham', 'medium'),
                ('guia-p57-i003', 'watercolor', 'medium'))},
            'animal': '', 'reviewed': {},
        }
    project['integration'] = {'origin':None,'bindings':[]}
    if selected == standard_layout.SHARED_ID or selected in standard_layout.EXAMPLE_4_FAMILY:
        session = con.execute('SELECT body FROM sessions WHERE id=? AND consultant_id=?', (sid, owner)).fetchone()
        prefill_cover_name(project, json.loads(session['body']))
    pid, when = str(uuid4()), store.now()
    encoded = projects.validate_project(project)
    con.execute('INSERT INTO visual_projects VALUES (?,?,?,?,?,?,?)',(pid,sid,owner,1,project['source'],when,when))
    if working:
        con.execute('INSERT INTO visual_working_drafts VALUES (?,?,?,?,?)',
                    (pid, projects.WORKING_VERSION_START, encoded, '{}', when))
    else:
        con.execute('INSERT INTO visual_project_revisions VALUES (?,?,?,?)',(pid,1,encoded,when))
    for name,(data,mime) in media.items():
        resources.put(con,pid,name,data,mime)
    return projects.response(con,projects.current(con,sid,owner))


@router.post('/sessions/{sid}/visual-project/from-model', status_code=201)
def from_model(sid: str, model_id: str | None = None):
    with projects.connect() as con:
        schema(con)
        resources.schema(con)
        con.execute('BEGIN IMMEDIATE')
        return create_from_model(con, sid, model_id)

