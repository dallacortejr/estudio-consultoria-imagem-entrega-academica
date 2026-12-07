"""Subprocesso CrewAI: somente snapshot já autorizado, sem banco ou dossiês privados."""
import contextlib
import copy
import io
import json
import os
from pathlib import Path
import shutil
import sys
import tempfile
from uuid import uuid4

ROOT = Path(__file__).resolve().parents[1]
ENGINE = ROOT / 'backend/engine/v1/agents'
KNOWLEDGE = ROOT / 'academic/knowledge'
sys.stdout.reconfigure(encoding='utf-8')


def execute(payload):
    record = payload['record']
    if record.get('atendimento_id') != 'ATUAL' or record.get('consultor_id') != 'AUTORIZADO':
        raise ValueError('Contexto não autorizado.')
    with tempfile.TemporaryDirectory(prefix='estilo-agents-') as temporary:
        sandbox = Path(temporary)
        (sandbox / 'data').mkdir()
        shutil.copy2(ENGINE / 'data/knowledge-manifest.json', sandbox / 'data/knowledge-manifest.json')
        shutil.copytree(KNOWLEDGE, sandbox / 'data/knowledge')
        for module in ENGINE.glob('*.py'):
            shutil.copy2(module, sandbox / module.name)
        sys.path.insert(0, str(sandbox))
        import prototype
        prototype.ROOT = sandbox
        os.environ['CREWAI_STORAGE_DIR'] = str(sandbox / 'crewai')

        class AuthorizedRun(prototype.Run):
            def __init__(self, case):
                super().__init__(case)
                self.owner = 'AUTORIZADO'
                self.trace.update(consultor_id=self.owner, integrated_in_app=True)

            def authorized_record(self, requested):
                if requested != self.sid or requested != 'ATUAL':
                    raise PermissionError('Atendimento indisponível neste contexto.')
                return copy.deepcopy(record)

            def finish(self, status, error=None):
                # Não persistir prompts/fichas/ferramentas privadas do app no experimento.
                self.trace.update(status=status, sources=list(self.sources.values()),
                    tokens={k: sum(c.get(k, 0) or 0 for c in self.trace['llm_calls']) for k in ('input', 'output')})
                if error:
                    self.trace['error'] = error
                return self.trace

        prototype.Run = AuthorizedRun
        trace = prototype.run_case({'id': uuid4().hex, 'sid': 'ATUAL',
                                    'scope': payload['scope'], 'question': payload['question']})
        if trace['status'] != 'completed':
            raise ValueError('Os agentes não concluíram as verificações. Nenhum texto foi aprovado.')
        output = trace['output']
        selected = set(output['fontes'])
        sources = [{'fonte': s['fonte'], 'secao': s['secao']} for s in trace['sources'] if s['id'] in selected]
        return {'texto': output['rascunho'], 'fontes': sources,
                'agentes': ['Pesquisador de referências · CrewAI', 'Compilador do atendimento · CrewAI'],
                'tokens': trace['tokens'],
                'spans': [{'nome': t['name'], 'ms': round(t['duration_ms']), 'agente': t['agent'], 'status': t['status']}
                          for t in trace['tools']] +
                         [{'nome': 'LLM_' + c['agent'], 'ms': round(c.get('duration_ms', 0)),
                           'modelo': c['model'], 'input': c.get('input'), 'output': c.get('output')}
                          for c in trace['llm_calls']]}


if __name__ == '__main__':
    try:
        data = json.load(sys.stdin)
        with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            result = execute(data)
        body = {'ok': True, 'result': result}
    except Exception:
        body = {'ok': False, 'error': 'Os agentes locais não concluíram a execução. Confira Ollama; nenhum texto foi aprovado.'}
    print('COPILOT_JSON:' + json.dumps(body, ensure_ascii=False))
    sys.exit(0 if body['ok'] else 1)
