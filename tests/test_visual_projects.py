"""Fronteira HTTP real; somente projetos sintéticos e SQLite temporário."""
from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
import hashlib
import json
import sqlite3

from fastapi.testclient import TestClient
import pytest

from backend.app import app
from backend import intelligence, standard_layout, store, visual_models, visual_projects as visual


@pytest.fixture(scope="module")
def accounts(tmp_path_factory):
    temporary = tmp_path_factory.mktemp("visual-projects")
    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(store, "DB", temporary / "test.sqlite3")
        patch.setattr(intelligence, "ROOT", temporary)
        patch.setenv("SAAS_ENFORCE_SUBSCRIPTION", "false")
        clients = []
        for n in range(2):
            client = TestClient(app)
            result = client.post("/auth/register", json={
                "name": f"Consultor fictício {n}", "email": f"visual{n}@example.invalid",
                "password": "Senha-ficticia-projeto-visual-2026"})
            assert result.status_code == 201
            client.headers["X-CSRF-Token"] = result.json()["csrf"]
            clients.append(client)
        yield clients


@pytest.fixture
def attendance(accounts):
    a, b = accounts
    result = a.post("/sessions", json={"identificador": "Cliente A"})
    assert result.status_code == 201
    sid = result.json()["id"]
    return a, b, sid, f"/sessions/{sid}/visual-project"


def project():
    pages = [{"number": n, "title": "Página sintética", "chapter": "Teste",
              "locked": n == 1, "fields": [], "images": [], "graphics": [], "layers": []}
             for n in range(1, 66)]
    pages[1]["fields"] = [{
        "id": "guia-p02-t001", "x": 55, "y": 3, "width": 180, "height": 22,
        "fontSize": 36, "lineHeight": 1.2, "fontFamily": "Arial", "color": "#303030",
        "align": "left", "bold": True, "italic": False,
        "content": {"type": "doc", "content": [{"type": "paragraph", "content": [
            {"type": "text", "text": "Texto fictício — análise & estilo.", "marks": [{"type": "italic"}]}]}]},
        "role": "titulo", "category": "personalizado_atendimento", "originalFont": "Arial", "warnings": []}]
    image = {"id": "guia-p02-i001", "sourceId": "guia-p02-i001", "asset": "original",
             "name": "Foto sintética", "visible": True, "locked": False, "rotation": 0,
             "opacity": 1, "x": 200, "y": 30, "width": 100, "height": 150,
             "fit": "contain", "zoom": 1, "panX": 0, "panY": 0, "keepRatio": True, "order": 0}
    graphic = {**image, "id": "guia-p02-vuforma", "sourceId": None, "asset": "shape",
               "kind": "line", "name": "Marcação sintética", "stroke": "#ad9551",
               "fill": "none", "strokeWidth": .7, "dash": "solid", "line": [0, .5, 1, .5]}
    del graphic["order"]
    pages[1].update(images=[image], graphics=[graphic], layers=[image["id"], graphic["id"]])
    return {"format": "dossie-text-editor", "version": 3, "source": visual.MODEL_REFERENCE,
            "dimensions": [508, 285.75], "pages": pages}


def create(a, url):
    value = project()
    result = a.post(url, json={"project": value})
    assert result.status_code == 201, result.text
    assert result.json()["project"] == value
    return result.json()


def test_create_read_and_duplicate_without_changing_attendance(attendance):
    a, _, sid, url = attendance
    before = a.get(f"/sessions/{sid}").json()
    first = create(a, url)
    assert first["sid"] == sid and first["revision"] == 1
    assert first["model_reference"] == visual.MODEL_REFERENCE
    assert first["owner"] == a.get("/auth/me").json()["consultant"]["id"]
    assert first["created_at"] == first["updated_at"]
    assert a.get(url).json() == first
    assert a.post(url, json={"project": project()}).status_code == 409
    assert a.get(url).json() == first
    assert a.get(f"/sessions/{sid}").json() == before
    assert len(a.get(url + "/revisions").json()["revisions"]) == 1


def test_revision_conflict_preserves_history_and_exact_data(attendance):
    a, _, _, url = attendance
    first = create(a, url)
    edited = deepcopy(first["project"])
    edited["pages"][1]["fields"][0]["x"] = 61.25
    result = a.put(url, json={"expected_revision": 1, "project": edited})
    assert result.status_code == 200
    second = result.json()
    assert second["revision"] == 2 and second["id"] == first["id"]
    assert second["project"] == edited and second["created_at"] == first["created_at"]
    assert a.put(url, json={"expected_revision": 1, "project": project()}).status_code == 409
    assert a.get(url).json() == second
    assert [r["revision"] for r in a.get(url + "/revisions").json()["revisions"]] == [1, 2]
    with sqlite3.connect(store.DB) as con:
        old = con.execute("SELECT body FROM visual_project_revisions WHERE project_id=? AND revision=1", (first["id"],)).fetchone()[0]
    assert json.loads(old) == first["project"]


@pytest.mark.parametrize("existing", [False, True])
def test_every_endpoint_denies_other_account_without_revealing_project(attendance, existing):
    a, b, _, url = attendance
    if existing:
        create(a, url)
    for method, path, body in (("GET", url, None), ("POST", url, {"project": project()}),
                               ("PUT", url, {"expected_revision": 1, "project": project()}),
                               ("GET", url + "/revisions", None)):
        response = b.request(method, path, **({"json": body} if body else {}))
        absent = b.request(method, path.replace("/sessions/", "/sessions/missing-"), **({"json": body} if body else {}))
        assert response.status_code == absent.status_code == 404
        assert response.json() == absent.json() == {"detail": "Atendimento não encontrado."}
    if existing:
        assert a.get(url).json()["revision"] == 1


def test_authentication_csrf_and_missing_projects(attendance):
    a, _, _, url = attendance
    assert a.get(url).status_code == a.get(url + "/revisions").status_code == 404
    assert a.put(url, json={"expected_revision": 1, "project": project()}).status_code == 404
    anonymous = TestClient(app)
    for method, path, body in (("GET", url, None), ("GET", url + "/revisions", None),
                               ("POST", url, {"project": project()}),
                               ("PUT", url, {"expected_revision": 1, "project": project()})):
        assert anonymous.request(method, path, **({"json": body} if body else {})).status_code == 401
    token = a.headers.pop("X-CSRF-Token")
    try:
        assert a.post(url, json={"project": project()}).status_code == 403
        assert a.put(url, json={"expected_revision": 1, "project": project()}).status_code == 403
    finally:
        a.headers["X-CSRF-Token"] = token
    assert a.get(url).status_code == 404
    create(a, url)


@pytest.mark.parametrize("case", ["version", "format", "source", "dimensions", "pages", "sequence", "cover",
                                    "cover_content", "duplicate_field", "geometry", "font", "active_node",
                                    "node_type", "mark_type", "layer_order", "asset", "opacity", "reference"])
def test_invalid_projects_are_rejected_without_creating_or_saving(attendance, case):
    a, _, _, url = attendance
    bad = project()
    pg = bad["pages"][1]
    if case == "version": bad["version"] = 2
    elif case == "format": bad["format"] = "other"
    elif case == "source": bad["source"] = "a" * 64
    elif case == "dimensions": bad["dimensions"] = [297, 210]
    elif case == "pages": bad["pages"].pop()
    elif case == "sequence": pg["number"] = 1
    elif case == "cover": bad["pages"][0]["locked"] = "false"
    elif case == "cover_content": bad["pages"][0]["fields"] = deepcopy(pg["fields"])
    elif case == "duplicate_field": pg["fields"].append(deepcopy(pg["fields"][0]))
    elif case == "geometry": pg["fields"][0]["width"] = -1
    elif case == "font": pg["fields"][0]["fontFamily"] = "Unavailable"
    elif case == "active_node": pg["fields"][0]["content"] = {"type": "script"}
    elif case == "node_type": pg["fields"][0]["content"]["content"][0]["type"] = []
    elif case == "mark_type": pg["fields"][0]["content"]["content"][0]["content"][0]["marks"][0]["type"] = []
    elif case == "layer_order": pg["layers"].append(pg["layers"][0])
    elif case == "asset": pg["images"][0]["asset"] = "../../private.png"
    elif case == "opacity": pg["images"][0]["opacity"] = 2
    elif case == "reference": pg["images"][0]["sourceId"] = None
    assert a.post(url, json={"project": bad}).status_code == 422
    assert a.get(url).status_code == 404
    first = create(a, url)
    assert a.put(url, json={"expected_revision": 1, "project": bad}).status_code == 422
    assert a.get(url).json() == first
    assert len(a.get(url + "/revisions").json()["revisions"]) == 1


def test_server_does_not_accept_owner_or_revision_from_client(attendance):
    a, _, _, url = attendance
    assert a.post(url, json={"project": project(), "owner": "forged"}).status_code == 422
    create(a, url)
    for revision in (0, -1, True, "1"):
        assert a.put(url, json={"expected_revision": revision, "project": project()}).status_code == 422
    assert a.get(url).json()["revision"] == 1


def test_two_writers_only_one_can_commit_expected_revision(attendance):
    a, _, _, url = attendance
    create(a, url)
    def write(x):
        value = project()
        value["pages"][1]["fields"][0]["x"] = x
        return a.put(url, json={"expected_revision": 1, "project": value})
    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(write, [60, 70]))
    assert sorted(r.status_code for r in results) == [200, 409]
    assert a.get(url).json() == next(r.json() for r in results if r.status_code == 200)
    assert len(a.get(url + "/revisions").json()["revisions"]) == 2


def test_failure_after_insert_rolls_back_entire_revision(attendance, monkeypatch):
    a, _, _, url = attendance
    first = create(a, url)
    def fail(*args):
        raise RuntimeError("Falha sintética após escrita.")
    with monkeypatch.context() as patch:
        patch.setattr(visual, "response", fail)
        assert a.put(url, json={"expected_revision": 1, "project": project()}).status_code == 409
    assert a.get(url).json() == first
    assert len(a.get(url + "/revisions").json()["revisions"]) == 1


def test_product_default_starts_clean_for_each_account(accounts, monkeypatch):
    monkeypatch.setenv('DOSSIE_SHARED_LAYOUT', 'true')
    a, b = accounts
    for client, outsider in ((a,b),(b,a)):
        created = client.post('/sessions', json={'identificador': 'Cliente DEMO'})
        assert created.status_code == 201, created.text
        url = f"/sessions/{created.json()['id']}/visual-project"
        result = client.post(url+'/from-model')
        assert result.status_code == 201, result.text
        project = result.json()['project']
        assert project['visual_model']['id'] == standard_layout.PRODUCT_ID
        assert client.get('/visual-models/current').json()['model']['id'] == standard_layout.PRODUCT_ID
        assert project['dimensions'] == [508,285.75] and len(project['pages']) == 69
        assert project['hair_color']['approval'] is None and not project.get('look_series')
        baseline = client.get(url+'/resources/model-base.json').json()
        assert baseline['source'] == project['source']
        fields = [f for page in baseline['pages'] for f in page['fields']]
        assert len(fields) == 317 and all(f['fontFamily']=='Montserrat' for f in fields)
        texts = [n['text'] for f in fields for n in visual_models.walk(f['content']) if 'text' in n]
        assert all(word not in ' '.join(texts).casefold() for word in ('duda','maria eduarda','ayana','verão frio','fleumático','sanguíneo'))
        for page in project['pages']:
            for image in page['images']:
                if image['slot']['role'] == 'foto_cliente':
                    assert image['asset'] == 'original' and not image['visible']
        assert client.get(url).json() == result.json()
        assert outsider.get(url+'/resources/model-base.json').status_code == 404


def test_approved_example_is_authenticated_and_supports_range(accounts, monkeypatch, tmp_path):
    from backend import example_dossier
    client, _ = accounts
    path = tmp_path/'sample.pdf'
    monkeypatch.setenv('DOSSIE_EXAMPLE_PDF',str(path))
    route = '/visual-models/example/pdf'
    assert TestClient(app).get(route).status_code == 401
    assert client.get(route).status_code == 503
    path.write_bytes(b'%PDF-1.4\nexample')
    assert client.get(route).status_code == 503
    monkeypatch.setattr(example_dossier,'SHA256',hashlib.sha256(path.read_bytes()).hexdigest())
    example_dossier.verified.cache_clear()
    res = client.get(route,headers={'Range':'bytes=0-3'})
    assert res.status_code == 206 and res.content == b'%PDF'
    assert res.headers['content-type'] == 'application/pdf' and 'inline' in res.headers['content-disposition']


def test_installed_art_and_owner_portrait_survive_removal_of_template_volume(attendance, tmp_path, monkeypatch):
    import base64
    import io
    from PIL import Image
    from backend import standard_art

    owner, other, _, route = attendance
    stream = io.BytesIO()
    Image.new('RGB', (12, 8), 'gray').save(stream, 'PNG')
    data = stream.getvalue()
    name = hashlib.sha256(data).hexdigest() + '.png'
    monkeypatch.setenv('DOSSIE_SHARED_LAYOUT', 'true')
    monkeypatch.setenv('DOSSIE_LAYOUT_ART_DIR', str(tmp_path))
    monkeypatch.setattr(standard_art, 'ART', {(1, 'guia-p01-i001'): name})
    (tmp_path / name).write_bytes(data)
    portrait = 'data:image/png;base64,' + base64.b64encode(data).decode()
    assert owner.put('/auth/profile', json={'name':'Consultora de exemplo', 'photo':portrait}).status_code == 200
    response = owner.post(route + '/from-model')
    assert response.status_code == 201, response.text
    pages = response.json()['project']['pages']
    fan = next(i for i in pages[0]['images'] if i['id'] == 'guia-p01-i001')
    photo = next(i for i in pages[-1]['images'] if i['id'] == 'guia-p69-i001')
    assert fan['asset'] == name and fan['visible']
    assert photo['visible'] and photo['asset'] != 'original'
    (tmp_path / name).unlink()
    assert owner.get(route + '/resources/' + name).content == data
    assert other.get(route + '/resources/' + photo['asset']).status_code == 404
