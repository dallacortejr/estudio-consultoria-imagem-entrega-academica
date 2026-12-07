"""Mídias/PDF/backup com duas contas, SQLite vazio e recursos sintéticos."""
import hashlib
import io
import json
import os
from pathlib import Path
import subprocess
import zipfile

from fastapi.testclient import TestClient
from PIL import Image
from pypdf import PdfReader
import pytest

from backend.app import app
from backend import store, visual_projects, visual_resources, visual_render


def sample_project():
    return {'format':'dossie-text-editor','version':3,'source':visual_projects.MODEL_REFERENCE,'dimensions':[508,285.75],
            'pages':[{'number':n,'title':'Página sintética','chapter':'Teste','locked':n==1,'fields':[], 'images':[], 'graphics':[], 'layers':[]} for n in range(1,66)]}


def png():
    stream=io.BytesIO();Image.new('RGBA',(16,9),(90,140,120,90)).save(stream,format='PNG');return stream.getvalue()


@pytest.fixture(scope='module')
def system(tmp_path_factory):
    temporary=tmp_path_factory.mktemp('visual-delivery')
    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(store,'DB',temporary/'app.sqlite3')
        patch.setenv('SAAS_ENFORCE_SUBSCRIPTION','false')
        clients=[]
        for n in range(2):
            c=TestClient(app);r=c.post('/auth/register',json={'name':'Teste entrega','email':f'delivery{n}@example.invalid','password':'Senha-sintetica-entrega-2026'})
            assert r.status_code==201;c.headers['X-CSRF-Token']=r.json()['csrf'];clients.append(c)
        # Known reference contract consists solely of generated blank scenes.
        files={'layer-manifest.json':json.dumps({'source':visual_projects.MODEL_REFERENCE,'pages':[{'images':[],'graphics':[]} for _ in range(65)]}).encode()}
        for n in range(2,66):files[f'layer-pages/{n:02d}.json']=json.dumps({'defs':'','sequence':[{'type':'static','markup':'<rect width="1440" height="810" fill="#e7e8eb"/>'}]}).encode()
        contract={'source':visual_projects.MODEL_REFERENCE,'files':{name:{'sha256':hashlib.sha256(body).hexdigest(),'mime':'application/json'} for name,body in files.items()}}
        path=temporary/'contract.json';path.write_text(json.dumps(contract));patch.setattr(visual_resources,'CONTRACT',path)
        yield clients,temporary,files


def prepared(system):
    (a,b),temporary,files=system
    created=a.post('/sessions',json={'identificador':'Cliente ENTREGA'});assert created.status_code==201,created.text
    sid=created.json()['id'];url=f'/sessions/{sid}/visual-project'
    project=sample_project();assert a.post(url,json={'project':project}).status_code==201
    uploaded=a.post(url+'/assets',content=png()).json();project['resources']={'cover':uploaded['filename'],'logo':uploaded['filename'],'reference_authorized':True}
    archive=io.BytesIO()
    with zipfile.ZipFile(archive,'w') as z:
        for name,body in files.items():z.writestr(name,body)
    assert a.post(url+'/resources/reference',content=archive.getvalue()).status_code==422
    result=a.post(url+'/resources/reference?authorized=true',content=archive.getvalue());assert result.status_code==201,result.text
    assert a.put(url,json={'expected_revision':1,'project':project}).status_code==200
    return a,b,sid,url,project


def test_explicit_delivery_archives_and_reopens_preserving_pdf(system, monkeypatch):
    a, b, sid, url, project = prepared(system)
    attendance = '/sessions/' + sid
    render_calls = []

    def render(payload, media, mode):
        render_calls.append(mode)
        return {'issues': [], 'pages': 65, 'renderer': 'test-double'}, {'dossie.pdf': b'%PDF-test'}

    monkeypatch.setattr(visual_render, 'run_renderer', render)
    assert a.post(url + '/revisions/2/pdf').status_code == 201
    assert 'entrega' not in a.get(attendance).json()
    delivery = url + '/revisions/2/delivery'
    assert b.post(delivery).status_code == 404
    assert a.post(url + '/revisions/1/delivery').status_code == 409
    result = a.post(delivery)
    assert result.status_code == 201, result.text
    data = result.json()
    closed = a.get(attendance).json()
    assert closed == data['session']
    assert closed['entrega']['revision'] == 2 and closed['entrega']['quando']
    assert closed['entrega']['artifact_id'] == data['id']
    assert a.post(delivery).json()['id'] == data['id']
    assert render_calls == ['pdf', 'pdf']
    artifact = url + '/artifacts/' + data['id']
    assert a.get(artifact).content == b'%PDF-test'
    assert b.get(artifact).status_code == 404
    assert b.post(attendance + '/reopen', json={'revision': closed['revision']}).status_code == 404
    reopened = a.post(attendance + '/reopen', json={'revision': closed['revision']})
    assert reopened.status_code == 200, reopened.text
    assert 'entrega' not in reopened.json()
    assert a.get(url).json()['project'] == project
    assert a.get(artifact).content == b'%PDF-test'


def test_delivery_failure_or_new_visual_revision_keeps_attendance_open(system, monkeypatch):
    a, _, sid, url, project = prepared(system)
    delivery = url + '/revisions/2/delivery'

    def failed(*_):
        raise ValueError('Falha sintética de renderização')

    monkeypatch.setattr(visual_render, 'run_renderer', failed)
    assert a.post(delivery).status_code == 422
    assert 'entrega' not in a.get('/sessions/' + sid).json()

    def changed(*_):
        assert a.put(url, json={'expected_revision': 2, 'project': project}).status_code == 200
        return {'issues': [], 'pages': 65, 'renderer': 'test-double'}, {'dossie.pdf': b'%PDF-test'}

    monkeypatch.setattr(visual_render, 'run_renderer', changed)
    assert a.post(delivery).status_code == 409
    assert 'entrega' not in a.get('/sessions/' + sid).json()


def test_authenticated_media_isolation_and_immutable_upload(system):
    a,b,sid,url,project=prepared(system);name=project['resources']['cover']
    assert a.get(url+'/resources/'+name).content==png()
    assert b.get(url+'/resources/'+name).status_code==404
    assert b.post(url+'/assets',content=png()).status_code==404
    assert a.post(url+'/assets',content=b'not an image').status_code==422
    a.headers.pop('X-CSRF-Token');assert a.post(url+'/assets',content=png()).status_code==403
    a.headers['X-CSRF-Token']=a.get('/auth/me').json()['csrf']
    assert a.post(url+'/assets',content=png()).json()['filename']==name
    assert a.get(url+'/resources').json()['resources']


def test_full_package_roundtrip_into_empty_database(system):
    a,b,sid,url,project=prepared(system)
    archive=a.get(f'/sessions/{sid}/complete-package');assert archive.status_code==200
    original_db=store.DB
    try:
        store.DB=system[1]/'empty-destination.sqlite3'
        target=TestClient(app);registration=target.post('/auth/register',json={'name':'Destino sintético','email':'destination@example.invalid','password':'Senha-sintetica-destino-2026'});target.headers['X-CSRF-Token']=registration.json()['csrf']
        result=target.post('/complete-packages/import',content=archive.content);assert result.status_code==201,result.text
        data=result.json();destination=f'/sessions/{data["sid"]}/visual-project'
        assert target.get(destination).json()['project']==project
        assert target.get(destination+'/revisions').json()['revision']==2
        with zipfile.ZipFile(io.BytesIO(archive.content)) as z:
            manifest=json.loads(z.read('manifest.json'))
            with visual_projects.connect() as con:
                for r in con.execute('SELECT body,revision FROM visual_project_revisions WHERE project_id=?',(data['project_id'],)):
                    assert hashlib.sha256(r['body'].encode()).hexdigest()==manifest['files'][f'visual/revision-{r["revision"]:06d}.json']['sha256']
                for r in con.execute('SELECT body,name FROM visual_resources WHERE project_id=?',(data['project_id'],)):
                    assert hashlib.sha256(r['body']).hexdigest()==manifest['files']['resources/'+r['name']]['sha256']
        bad_stream=io.BytesIO()
        with zipfile.ZipFile(io.BytesIO(archive.content)) as source, zipfile.ZipFile(bad_stream,'w') as damaged:
            for item in source.infolist():damaged.writestr(item.filename,source.read(item)+(b' ' if item.filename=='attendance.json' else b''))
        bad=bad_stream.getvalue()
        before=len(target.get('/sessions').json());assert target.post('/complete-packages/import',content=bytes(bad)).status_code==422;assert len(target.get('/sessions').json())==before
        assert b.get(destination).status_code in (401,404)
    finally:store.DB=original_db


def test_latest_package_keeps_revision_number_and_can_resume(system):
    a, b, sid, url, project = prepared(system)
    unused_png = io.BytesIO()
    Image.new("RGB", (16, 9), "red").save(unused_png, format="PNG")
    unused_name = a.post(url + "/assets", content=unused_png.getvalue()).json()["filename"]
    path = f"/sessions/{sid}/complete-package?latest_only=true"
    assert b.get(path).status_code == 404
    archive = a.get(path)
    assert archive.status_code == 200
    with zipfile.ZipFile(io.BytesIO(archive.content)) as backup:
        index = json.loads(backup.read("visual/index.json"))
        assert index["first_revision"] == index["revision"] == 2
        assert [item["revision"] for item in index["revisions"]] == [2]
        assert "visual/revision-000001.json" not in backup.namelist()
        assert "resources/" + unused_name not in backup.namelist()
        assert "resources/" + project["resources"]["logo"] in backup.namelist()
    restored = b.post("/complete-packages/import", content=archive.content)
    assert restored.status_code == 201, restored.text
    copy = f'/sessions/{restored.json()["sid"]}/visual-project'
    assert b.get(copy).json()["project"] == project
    assert a.get(url + "/revisions").json()["revision"] == 2
    assert b.put(copy, json={"expected_revision": 2, "project": project}).json()["revision"] == 3
    exported_again = b.get(copy.removesuffix("/visual-project") + "/complete-package")
    with zipfile.ZipFile(io.BytesIO(exported_again.content)) as backup:
        index = json.loads(backup.read("visual/index.json"))
        assert index["first_revision"] == 2
        assert [item["revision"] for item in index["revisions"]] == [2, 3]
    assert b.post("/complete-packages/import", content=exported_again.content).status_code == 201


def test_pdf_and_acceptance_saved_revision_and_owner(system,monkeypatch):
    a,b,sid,url,project=prepared(system)
    def fake_renderer(payload,media,mode):
        assert payload['project']==project
        return {'issues':[],'pages':65,'renderer':'test-double'}, {'dossie.pdf':b'%PDF-test', **{f'pagina-{n:02d}.png':png() for n in range(1,66)}}
    monkeypatch.setattr(visual_render,'run_renderer',fake_renderer)
    result=a.post(url+'/revisions/2/pdf');assert result.status_code==201,result.text
    assert result.json()['revision']==2
    artifact=url+'/artifacts/'+result.json()['id']
    assert a.get(artifact).content==b'%PDF-test';assert b.get(artifact).status_code==404
    checklist=a.post(url+'/revisions/2/acceptance');assert checklist.status_code==201
    with zipfile.ZipFile(io.BytesIO(a.get(url+'/artifacts/'+checklist.json()['id']).content)) as z:
        assert z.read('relatorio.md').decode().count('## Página ')==65
    assert a.post(url+'/revisions/999/pdf').status_code==404


def test_dossier_preview_is_private_and_blocks_final_pdf_for_pending_revision(system, monkeypatch):
    a, b, sid, url, project = prepared(system)
    issue = {'page':65, 'field':'guia-p65-t001', 'problem':'Texto excede a caixa'}
    calls = []

    def renderer(payload, media, mode):
        calls.append(mode)
        blockers = [issue] if len(calls) == 1 else []
        if mode == 'audit':
            assert payload['review'] is True
        result = {'issues':blockers, 'pdfBlockers':blockers, 'pages':65, 'renderer':'test-double'}
        return result, {'dossie.pdf':b'%PDF-test', **{f'pagina-{n:02d}.png':png() for n in range(1,66)}}

    monkeypatch.setattr(visual_render, 'run_renderer', renderer)
    preview_url = url+'/revisions/2/preview'
    assert b.post(preview_url).status_code == 404
    pending = a.post(preview_url)
    assert pending.status_code == 201, pending.text
    preview = pending.json()
    assert preview['pages'] == 65 and preview['revision'] == 2 and not preview['pdf_ready']
    assert preview['issues'] == [{**issue, 'blocking':True}]
    pages = url+'/previews/'+preview['id']+'/pages/'
    for number in (1, 65):
        response = a.get(pages+str(number))
        assert response.content == png()
        assert response.headers['content-type'] == 'image/png'
        assert 'no-store' in response.headers['cache-control']
    assert b.get(pages+'65').status_code == 404
    assert a.get(pages+'66').status_code == 404
    assert a.get(url+'/artifacts/'+preview['id']).status_code == 404
    assert a.get(url+'/revisions').json()['revision'] == 2

    assert a.put(url, json={'expected_revision':2, 'project':project}).status_code == 200
    latest = a.post(url+'/revisions/3/preview').json()
    assert latest['pdf_ready'] and latest['revision'] == 3
    assert latest['id'] == a.post(url+'/revisions/3/preview').json()['id']
    assert a.post(url+'/revisions/2/pdf?latest_only=true').status_code == 409
    final = a.post(url+'/revisions/3/pdf?latest_only=true')
    assert final.status_code == 201, final.text
    assert a.get(url+'/artifacts/'+final.json()['id']).content == b'%PDF-test'
    assert calls == ['audit', 'audit', 'pdf']


def test_real_http_pdf_and_thumbnails_survive_clean_import(system):
    if not os.getenv('DOSSIE_EDITOR_ROOT'):
        pytest.skip('DOSSIE_EDITOR_ROOT necessário para o renderizador real.')
    a,b,sid,url,project=prepared(system)
    generated=a.post(url+'/revisions/2/pdf');assert generated.status_code==201,generated.text
    pdf=a.get(url+'/artifacts/'+generated.json()['id']).content
    assert len(PdfReader(io.BytesIO(pdf)).pages)==65
    checklist=a.post(url+'/revisions/2/acceptance');assert checklist.status_code==201,checklist.text
    before=a.get(url+'/artifacts/'+checklist.json()['id']).content
    package=a.get(f'/sessions/{sid}/complete-package').content
    original=store.DB
    try:
        store.DB=system[1]/'visual-reopened-empty.sqlite3'
        target=TestClient(app);registration=target.post('/auth/register',json={'name':'Destino visual','email':'visual-dest@example.invalid','password':'Senha-destino-visual-2026'})
        target.headers['X-CSRF-Token']=registration.json()['csrf']
        imported=target.post('/complete-packages/import',content=package);assert imported.status_code==201,imported.text
        destination=f'/sessions/{imported.json()["sid"]}/visual-project'
        reopened=target.post(destination+'/revisions/2/acceptance');assert reopened.status_code==201,reopened.text
        after=target.get(destination+'/artifacts/'+reopened.json()['id']).content
        with zipfile.ZipFile(io.BytesIO(before)) as previous,zipfile.ZipFile(io.BytesIO(after)) as current:
            for n in range(1,66):
                name=f'pagina-{n:02d}.png'
                assert hashlib.sha256(previous.read(name)).digest()==hashlib.sha256(current.read(name)).digest()
    finally:store.DB=original


def test_editable_cover_renders_with_project_scoped_image(system):
    if not os.getenv("DOSSIE_EDITOR_ROOT"):
        pytest.skip("DOSSIE_EDITOR_ROOT necessário para o renderizador real.")
    a, b, _, url, project = prepared(system)
    asset = project["resources"].pop("cover")
    title = {
        "id": "guia-p01-t001", "x": 55, "y": 30, "width": 250, "height": 25,
        "fontFamily": "Arial", "fontSize": 32, "lineHeight": 1.2,
        "color": "#2f2f2f", "align": "left", "bold": False, "italic": False,
        "content": {"type": "doc", "content": [{"type": "paragraph", "content": [
            {"type": "text", "text": "CAPA SINTETICA EDITAVEL"}
        ]}]},
    }
    image = {
        "id": "guia-p01-iuimagem", "sourceId": None, "asset": asset,
        "name": "Imagem própria do atendimento", "visible": True, "locked": False,
        "rotation": 0, "opacity": 1, "x": 310, "y": 0, "width": 198, "height": 285.75,
        "fit": "cover", "zoom": 1, "panX": 0, "panY": 0, "keepRatio": True, "order": 0,
    }
    project["pages"][0].update(locked=False, fields=[title], images=[image], layers=[image["id"]])
    saved = a.put(url, json={"expected_revision": 2, "project": project})
    assert saved.status_code == 200, saved.text
    assert b.get(url).status_code == 404
    generated = a.post(url + "/revisions/3/pdf")
    assert generated.status_code == 201, generated.text
    pdf = a.get(url + "/artifacts/" + generated.json()["id"]).content
    pages = PdfReader(io.BytesIO(pdf)).pages
    assert len(pages) == 65
    assert "CAPA SINTETICA EDITAVEL" in pages[0].extract_text()
    assert pages[0].images


def test_real_pdf_pages_dimensions_and_embedded_glyphs(tmp_path):
    editor=os.getenv('DOSSIE_EDITOR_ROOT')
    if not editor:pytest.skip('DOSSIE_EDITOR_ROOT necessário para testar Chromium instalado.')
    output=tmp_path/'synthetic.pdf';env={**os.environ,'DOSSIE_SYNTHETIC_PDF':str(output)}
    result=subprocess.run(['node','--test','tests/render.test.mjs'],cwd=editor,env=env,capture_output=True,text=True,timeout=120)
    assert result.returncode==0,result.stdout+result.stderr
    reader=PdfReader(output);assert len(reader.pages)==65
    fonts=[]
    def visit(resource):
        resource=resource.get_object()
        for font in resource.get('/Font',{}).get_object().values() if '/Font' in resource else []:
            font=font.get_object();descendant=font.get('/DescendantFonts',[font])[0].get_object()
            if font.get('/Subtype')=='/Type3':fonts.append(bool(font.get('/CharProcs')))
            else:
                descriptor=descendant.get('/FontDescriptor');fonts.append(bool(descriptor and any(k in descriptor.get_object() for k in ('/FontFile','/FontFile2','/FontFile3'))))
        for child in resource.get('/XObject',{}).get_object().values() if '/XObject' in resource else []:
            obj=child.get_object()
            if '/Resources' in obj:visit(obj['/Resources'])
    for page in reader.pages:
        assert abs(float(page.mediabox.width)*25.4/72-508)<.02
        assert abs(float(page.mediabox.height)*25.4/72-285.75)<.02
        visit(page['/Resources'])
    assert fonts and all(fonts),'Fonte não incorporada ao PDF'
    assert 'Árvore' in reader.pages[1].extract_text()
