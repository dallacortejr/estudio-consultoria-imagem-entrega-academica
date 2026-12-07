"""Integração HTTP/NDJSON e isolamento; simulações explícitas, sem métricas de qualidade."""
import json
import subprocess
import pytest
from fastapi.testclient import TestClient
from backend.app import app
from backend import store, intelligence
from backend import copilot_integration as bridge

pytestmark = pytest.mark.mock_models


@pytest.fixture
def clients(tmp_path, monkeypatch):
    monkeypatch.setattr(store, 'DB', tmp_path / 'integration.sqlite3')
    monkeypatch.setattr(intelligence, 'ROOT', tmp_path)
    monkeypatch.setenv('COPILOT_EXPERIMENTS_ENABLED', 'true')
    monkeypatch.setenv('SAAS_ENFORCE_SUBSCRIPTION', 'false')
    result = []
    for i in range(2):
        c = TestClient(app)
        r = c.post('/auth/register', json={'name': f'Integração {i}', 'email': f'integration{i}@example.invalid',
                                          'password': 'Senha-ficticia-integracao-2026'})
        assert r.status_code == 201
        c.headers['X-CSRF-Token'] = r.json()['csrf']
        c.post('/demo/seeds')
        result.append(c)
    return result


def events(response):
    assert response.status_code == 200
    return [json.loads(line) for line in response.text.splitlines() if line]


def test_routing_preserves_consolidated_paths(monkeypatch):
    monkeypatch.setenv('COPILOT_EXPERIMENTS_ENABLED', 'true')
    assert bridge.route('O que é contraste pessoal?') == 'agents'
    assert bridge.route('Explique a cartela registrada desta cliente na ficha.') == 'agents'
    assert bridge.route('Referência: abc. Rascunho: def.') == 'ml'
    assert bridge.route('Avaliação acadêmica') == 'evaluation'
    assert bridge.route('Quantas clientes há por modalidade?') is None
    assert bridge.route('Busque padrões editoriais sobre visagismo na biblioteca') is None
    monkeypatch.setenv('COPILOT_EXPERIMENTS_ENABLED', 'false')
    assert bridge.route('O que é contraste pessoal?') is None


def test_scoped_snapshot_has_no_identity_or_dossier():
    s = {'identificador': 'NOME_PRIVADO', 'questionario': {'objetivo': 'OBJETIVO'},
         'avaliacao': {'coloracao': {'cartela': 'inverno_frio', 'confirmada_pelo_consultor': 'sim'}},
         'fotos': {'x': 'FOTO_PRIVADA'}, 'dossie_origem': {'texto': 'ORIGINAL_PRIVADO'},
         'chat': ['CHAT_PRIVADO'], 'referencias': [{'titulo': 'REF_ATUAL'}]}
    general = bridge.snapshot(s, 'fontes')
    assert general['objetivo_imagem'] == ''
    value = bridge.snapshot(s, 'coloracao')
    assert value['avaliacoes']['coloracao']['cartela'] == 'inverno_frio'
    assert value['objetivo_imagem'] == 'OBJETIVO'
    for marker in ('NOME_PRIVADO', 'FOTO_PRIVADA', 'ORIGINAL_PRIVADO', 'CHAT_PRIVADO', 'REF_ATUAL'):
        assert marker not in json.dumps(value)
    assert bridge.select_scope('Qual a cartela registrada desta cliente?') == 'coloracao'
    assert bridge.select_scope('O que é contraste pessoal?') == 'fontes'


def test_other_tenant_rejected_before_worker(clients, monkeypatch):
    a, b = clients
    sid = a.get('/sessions').json()[0]['id']
    def forbidden(*args, **kwargs):
        pytest.fail('Worker must never run for unauthorized session')
    monkeypatch.setattr(bridge, 'run_process', forbidden)
    assert b.post('/chat', json={'sessao_id': sid, 'pergunta': 'O que é contraste pessoal?'}).status_code == 404


def test_agent_contract_and_metadata_only_traces(clients, monkeypatch):
    a, _ = clients
    session = a.get('/sessions').json()[0]
    captured = []
    def worker(python, script, payload, timeout, args=()):
        captured.append(payload)
        return {'texto': 'Rascunho de ensaio. Revisão humana obrigatória.',
                'fontes': [{'fonte': '01_coloracao_pessoal.md', 'secao': 'Ensaio'}],
                'agentes': ['Pesquisador · CrewAI', 'Compilador · CrewAI'],
                'tokens': {'input': 10, 'output': 5}, 'spans': [{'nome': 'buscar_referencias', 'ms': 3}]}
    monkeypatch.setattr(bridge, 'run_process', worker)
    output = events(a.post('/chat', json={'sessao_id': session['id'], 'pergunta': 'O que é contraste pessoal?'}))
    final = output[-1]
    assert final['tipo'] == 'final'
    saved = final['session']
    assert saved['paginas'] == session['paginas']
    assert saved['avaliacao'] == session['avaliacao']
    assert len(saved['chat']) == 2
    assert len(saved['chat'][-1]['agentes']) == 2
    assert captured[0]['record']['atendimento_id'] == 'ATUAL'
    traces = a.get('/traces').json()
    assert traces[0]['tokens']['input'] == 10
    assert traces[0]['spans'][0]['nome'] == 'buscar_referencias'
    assert not any(k in traces[0] for k in ('question', 'answer', 'record', 'context'))
    assert clients[1].get('/traces').json() == []


def test_ml_uses_trained_worker_and_preserves_manual_control(clients, monkeypatch):
    a, _ = clients
    sid = a.get('/sessions').json()[0]['id']
    def worker(python, script, payload, timeout, args=()):
        assert script.name == 'ml_worker.py'
        assert payload == {'reference': 'Uma possibilidade.', 'draft': 'Uma regra.'}
        return {'label': 'apoio_nao_demonstrado', 'score_support': 0.1}
    monkeypatch.setattr(bridge, 'run_process', worker)
    out = events(a.post('/chat', json={'sessao_id': sid, 'pergunta': 'Referência: Uma possibilidade. Rascunho: Uma regra.'}))
    text = out[-1]['session']['chat'][-1]['content']
    assert '0.100' in text and 'não aprova' in text


def test_failures_do_not_save_chat_or_approve(clients, monkeypatch):
    a, _ = clients
    before = a.get('/sessions').json()[0]
    def fail(*args, **kwargs):
        raise ValueError('Falha local controlada.')
    monkeypatch.setattr(bridge, 'run_process', fail)
    out = events(a.post('/chat', json={'sessao_id': before['id'], 'pergunta': 'O que é contraste pessoal?'}))
    assert out[-1]['tipo'] == 'erro'
    assert a.get(f"/sessions/{before['id']}").json() == before
    assert a.get('/traces').json()[0]['erro'] == 'ValueError'


def test_revision_change_rejects_stale_response(clients, monkeypatch):
    a, _ = clients
    session = a.get('/sessions').json()[0]
    def worker(*args, **kwargs):
        # Mesmo tenant e thread: muda a ficha durante a inferência.
        current = store.get(session['id'])
        store.save_ficha(session['id'], current['revision'], {'objetivo': 'OBJETIVO ALTERADO'}, current['avaliacao'])
        return {'texto': 'Resposta antiga.', 'fontes': [], 'agentes': [], 'tokens': None, 'spans': []}
    monkeypatch.setattr(bridge, 'run_process', worker)
    out = events(a.post('/chat', json={'sessao_id': session['id'], 'pergunta': 'O que é contraste pessoal?'}))
    assert out[-1]['tipo'] == 'erro'
    assert 'mudou' in out[-1]['mensagem']
    assert a.get(f"/sessions/{session['id']}").json()['chat'] == []


def test_evaluation_is_authenticated_and_historical(clients):
    assert TestClient(app).get('/academic/evaluation').status_code == 401
    a, _ = clients
    r = a.get('/academic/evaluation')
    assert r.status_code == 200
    assert r.json()['new_integrated_full_suite'] is False
    assert r.json()['professional_validation'] is False
    sid = a.get('/sessions').json()[0]['id']
    out = events(a.post('/chat', json={'sessao_id': sid, 'pergunta': 'Avaliação acadêmica'}))
    text = out[-1]['session']['chat'][-1]['content']
    assert '19/20' in text and '3/3' in text and 'não representam' in text


def test_csrf_still_required(clients):
    a, _ = clients
    sid = a.get('/sessions').json()[0]['id']
    del a.headers['X-CSRF-Token']
    assert a.post('/chat', json={'sessao_id': sid, 'pergunta': 'Avaliação acadêmica'}).status_code == 403


def test_worker_environment_does_not_receive_secrets(monkeypatch):
    from sys import executable

    monkeypatch.setenv('GEMINI_API_KEY', 'PRIVATE_CANARY')
    monkeypatch.setenv('APP_DB', 'PRIVATE_DB_CANARY')
    def run(command, **kwargs):
        assert 'GEMINI_API_KEY' not in kwargs['env'] and 'APP_DB' not in kwargs['env']
        assert kwargs['capture_output'] is True
        return subprocess.CompletedProcess(command, 0, 'COPILOT_JSON:{"ok":true,"result":{"x":1}}', '')
    monkeypatch.setattr(subprocess, 'run', run)
    assert bridge.run_process(type(bridge.ML_PYTHON)(executable), bridge.DELIVERY/'ml_worker.py', {}, 1) == {'x': 1}
