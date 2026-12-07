from copy import deepcopy
import io
import json
import zipfile

from backend import visual_render, working_dossier
from test_approved_visual_model import system


def test_single_working_dossier_palette_backup_and_final_delivery(system, monkeypatch):
    owner, other = system
    monkeypatch.setenv('DOSSIE_SHARED_LAYOUT', 'true')

    created = owner.post('/intake/attendances', json={
        'confirmed': True, 'prepare_visual': True, 'cliente': {'nome': 'Cliente Fictícia'},
    })
    assert created.status_code == 201, created.text
    appointment = created.json()
    session = appointment.get('session', appointment)
    path = '/sessions/' + session['id']
    route = path + '/visual-project'

    record = owner.get(route).json()
    assert record['working']
    assert len(record['project']['pages']) == 69
    assert record['project']['dimensions'] == [508, 285.75]
    assert owner.get(route + '/revisions').json()['revisions'] == []
    assert other.post(route + '/working').status_code == 404

    def panel(project):
        return next(x for x in project['pages'][35]['graphics'] if x['id'] == working_dossier.PANEL)

    base_panel = deepcopy(panel(record['project']))
    assert base_panel['fill'] == '#F4F4F4'
    palette = {'cartela': 'Verão Frio', 'confirmada_pelo_consultor': 'Sim'}
    updated = owner.put(path + '/ficha', json={
        'revision': session['revision'], 'avaliacao': {'coloracao': palette},
    })
    assert updated.status_code == 200, updated.text
    current = owner.get(route).json()
    assert current['revision'] > record['revision']
    assert panel(current['project']) == base_panel
    page = current['project']['pages'][35]
    assert 'VERÃO FRIO' in working_dossier.document_text(next(f['content'] for f in page['fields']
                                                              if f['id'] == working_dossier.PALETTE_CAPTION))
    assert owner.put(route, json={'expected_revision': record['revision'], 'project': record['project']}).status_code == 409

    revision = current['revision']
    panel(current['project'])['x'] += 1
    assert owner.put(route, json={'expected_revision': revision, 'project': current['project']}).status_code == 422
    panel(current['project']).update(x=base_panel['x'], fill='#EEF3F4')
    saved = owner.put(route, json={'expected_revision': revision, 'project': current['project']})
    assert saved.status_code == 200, saved.text
    current = saved.json()
    assert owner.get(route + '/revisions').json()['revisions'] == []

    switched = owner.put(path + '/ficha', json={
        'revision': updated.json()['revision'], 'avaliacao': {'coloracao': {**palette, 'cartela': 'Verão Claro'}},
    })
    assert switched.status_code == 200, switched.text
    current = owner.get(route).json()
    assert panel(current['project']) == {**base_panel, 'fill': '#EEF3F4'}
    assert 'VERÃO CLARO' in working_dossier.document_text(next(
        f['content'] for f in current['project']['pages'][35]['fields'] if f['id'] == working_dossier.PALETTE_CAPTION
    ))

    source = owner.get(path + '/complete-package?latest_only=true')
    assert source.status_code == 200, source.text if source.status_code != 200 else ''
    with zipfile.ZipFile(io.BytesIO(source.content)) as archive:
        index = json.loads(archive.read('visual/index.json'))
        assert index['working'] and len(index['revisions']) == 1
    restored = owner.post('/complete-packages/import', content=source.content,
                          headers={'Content-Type': 'application/zip'})
    assert restored.status_code == 201, restored.text
    restored_route = '/sessions/' + restored.json()['sid'] + '/visual-project'
    assert owner.get(restored_route).json()['project'] == current['project']

    delivery = route + f"/revisions/{current['revision']}/delivery"
    assert owner.post(delivery).status_code == 422
    assert 'entrega' not in owner.get(path).json()
    actual_snapshot = visual_render.snapshot

    def complete_snapshot(*args):
        project, media, _, body = actual_snapshot(*args)
        return project, media, [], body

    monkeypatch.setattr(visual_render, 'snapshot', complete_snapshot)
    monkeypatch.setattr(visual_render, 'run_renderer', lambda payload, *_: (
        {'pages': len(payload['visiblePages']), 'renderer': 'Teste', 'issues': [], 'pdfBlockers': []},
        {'dossie.pdf': b'%PDF-1.7'},
    ))
    finished = owner.post(delivery)
    assert finished.status_code == 201, finished.text
    assert finished.json()['revision'] == 1
    assert owner.post(delivery).json()['id'] == finished.json()['id']
    assert len(owner.get(route + '/revisions').json()['revisions']) == 1
    assert not owner.get(route).json()['working']


    reopen = owner.post(path + '/reopen', json={'revision': finished.json()['session']['revision']})
    assert reopen.status_code == 200, reopen.text
    reopened = owner.post(route + '/working').json()
    assert reopened['working'] and reopened['revision'] > current['revision']
    assert reopened['project'] == current['project']
    assert len(owner.get(route + '/revisions').json()['revisions']) == 1
