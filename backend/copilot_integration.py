"""Ponte local para os experimentos preservados; sem acesso direto aos bancos pelo agente."""
import json
import os
import re
import subprocess
import time
from pathlib import Path
from uuid import uuid4
from . import store
from .guards import check_input, check_output, plain

ROOT = Path(__file__).resolve().parents[1]
DELIVERY = ROOT / 'backend/engine/v1'
EVIDENCE = DELIVERY / 'evidence'
AGENT_PYTHON = ROOT / '.venv-agents/Scripts/python.exe'
ML_PYTHON = ROOT / '.venv/Scripts/python.exe'
REVIEW = 'Resultado experimental. A revisão e a decisão final pertencem ao consultor.'


def route(question):
    if os.getenv('COPILOT_EXPERIMENTS_ENABLED', 'true').lower() != 'true':
        return None
    q = plain(question)
    if re.search(r'referencia\s*:', q) and re.search(r'rascunho\s*:', q):
        return 'ml'
    if re.search(r'\b(avaliacao academica|resultados academicos|metricas da etapa 2)\b', q):
        return 'evaluation'
    # Preserva consultas SQL e outros pedidos do copiloto consolidado.
    if re.search(r'\b(quant[oa]s?|media|liste|listar|historico|biblioteca)\b|padroes editoria', q):
        return None
    if re.search(r'contraste|coloracao|cartela|temperatura|profundidade|intensidade|visagismo|rosto|biotipo|tipologia|silhueta|proporc|temperamento|estampa|harmonia|metodologia|referencias|objetiv|styling', q):
        return 'agents'
    return None


def select_scope(question):
    q = plain(question)
    personalized = re.search(r'dest[ae] (cliente|atendimento)|minha cliente|na ficha|registrad|resuma.{0,30}objetiv', q)
    if not personalized:
        return 'fontes'
    if re.search(r'coloracao|cartela', q):
        return 'coloracao'
    if re.search(r'rosto|visagismo', q):
        return 'visagismo'
    if re.search(r'styling|referencias personalizadas', q):
        return 'styling'
    return 'atendimento'


def snapshot(session, scope):
    """Lista explícita: não enviar nomes, fotos, dossiê original, chat ou outras sessões."""
    def safe(value):
        return check_input(str(value or ''))[:2000]
    record = {'atendimento_id': 'ATUAL', 'consultor_id': 'AUTORIZADO',
              'objetivo_imagem': '', 'avaliacoes': {'coloracao': {}, 'visagismo': {}},
              'referencias_personalizadas': []}
    if scope != 'fontes':
        record['objetivo_imagem'] = safe(session.get('questionario', {}).get('objetivo'))
    evaluation = session.get('avaliacao', {})
    if scope == 'coloracao':
        for field in ('cartela', 'confirmada_pelo_consultor'):
            record['avaliacoes']['coloracao'][field] = safe(evaluation.get('coloracao', {}).get(field))
        record['avaliacoes']['visagismo']['contraste_faixa'] = safe(evaluation.get('visagismo', {}).get('contraste_faixa'))
    if scope == 'visagismo':
        record['avaliacoes']['visagismo']['formato_rosto'] = safe(evaluation.get('visagismo', {}).get('formato_rosto'))
    if scope == 'styling':
        record['referencias_personalizadas'] = [
            {field: safe(ref.get(field)) for field in ('titulo', 'tipo', 'orientacao', 'ocasiao', 'cor_modelagem')}
            for ref in session.get('referencias', [])[:10]]
    return record


def run_process(python, script, payload, timeout, args=()):
    if not python.is_file():
        raise ValueError('Ambiente local deste recurso indisponível. O atendimento e a edição manual continuam disponíveis.')
    # Não repassar chaves de provedores ou configuração de banco ao subprocesso.
    allowed = {'SYSTEMROOT', 'WINDIR', 'PATH', 'TEMP', 'TMP', 'USERPROFILE', 'APPDATA',
               'LOCALAPPDATA', 'PROGRAMDATA', 'COMSPEC', 'PATHEXT', 'NUMBER_OF_PROCESSORS',
               'PROCESSOR_ARCHITECTURE', 'SYSTEMDRIVE'}
    env = {k: v for k, v in os.environ.items() if k.upper() in allowed}
    temporary = Path(os.getenv('APP_WORK_DIR',str(ROOT / 'runtime/copilot-process-temp')))
    temporary.mkdir(parents=True, exist_ok=True)
    env.update(TEMP=str(temporary), TMP=str(temporary))
    env.update(PYTHONIOENCODING='utf-8', PYTHONUTF8='1', PYTHON_DOTENV_DISABLED='true',
               CREWAI_DISABLE_TELEMETRY='true', OTEL_SDK_DISABLED='true', DO_NOT_TRACK='1')
    try:
        process = subprocess.run([str(python), str(script), *map(str, args)],
            input=json.dumps(payload, ensure_ascii=False), encoding='utf-8',
            capture_output=True, timeout=timeout, cwd=ROOT, env=env)
    except subprocess.TimeoutExpired:
        raise ValueError('O recurso local excedeu o tempo disponível. Tente novamente; nenhum texto foi aprovado.') from None
    lines = [line for line in process.stdout.splitlines() if line.startswith('COPILOT_JSON:')]
    if lines:
        body = json.loads(lines[-1].split(':', 1)[1])
    else:
        try:
            body = json.loads(process.stdout)
        except ValueError:
            raise ValueError('O recurso local não concluiu a execução. Verifique Ollama e os ambientes locais.') from None
    if process.returncode or not body.get('ok'):
        raise ValueError(body.get('error', 'O recurso local não concluiu a execução.'))
    return body['result']


def evaluation():
    def load(name):
        return json.loads((EVIDENCE / name).read_text(encoding='utf-8-sig'))
    comparison = load('corrections/02-focused-routing/results/comparison.json')
    punctual = load('corrections/03-punctual-body/results/punctual.json')
    metrics = load('results/ml-metrics.json')
    return {'comparison': comparison, 'punctual': punctual, 'ml': metrics,
            'origin': 'Experimentos acadêmicos locais anteriores à integração; dados fictícios.',
            'new_integrated_full_suite': False, 'professional_validation': False}


def evaluation_text(value):
    phases = value['comparison']['phases']
    def count(phase):
        rows = phases[phase]['rows']
        return f"{sum(bool(r.get('pass')) for r in rows)}/{len(rows)}"
    rows = value['punctual']['rows']
    return ('Evidências acadêmicas preservadas\n'
            f"Lote geral da correção 02: {count('corrected')} acima dos critérios v2. "
            f"Transferência: {count('transfer')}. "
            f"Checagem pontual posterior: {sum(bool(r.get('pass')) for r in rows)}/{len(rows)}.\n"
            'A checagem pontual não substitui o lote geral. Estes resultados foram medidos no demonstrador; '
            'não representam uma nova avaliação completa da integração. Fidelidade por correspondência literal '
            'não comprova validade profissional. Relevância utiliza juiz LLM com limitações. '
            'O ML foi treinado no InferBR; a rodada de domínio foi sintética e apresentou 18 falsos apoios entre '
            '60 exemplos negativos. Não houve novo treinamento. ' + REVIEW)


def consult_stream(question, sid):
    from . import intelligence
    started = time.perf_counter()
    result = {'trace_id': uuid4().hex, 'agentes': [], 'fontes': [], 'texto': '', 'tokens': None, 'custo': 0}
    spans = []
    try:
        store.owner()
        session = store.get(sid)  # Mesmo filtro autenticado usado pela API; nunca aceitar owner do cliente.
        question = check_input(question)
        kind = route(question)
        result['_revision'] = session['revision']
        yield {'tipo': 'status', 'mensagem': 'Executando o recurso local com revisão humana…'}
        mark = time.perf_counter()
        if kind == 'ml':
            match = re.search(r'refer[eê]ncia\s*:\s*(.+?)\s+rascunho\s*:\s*(.+)', question, re.I | re.S)
            if not match:
                raise ValueError('Use: Referência: trecho de apoio. Rascunho: texto a conferir.')
            payload = {'reference': match[1].strip(), 'draft': match[2].strip()}
            value = run_process(ML_PYTHON, DELIVERY / 'ml_worker.py', payload, 110, (ROOT,))
            result['texto'] = (f"Conferência de apoio textual: {value['label']}. "
                f"Escore de apoio: {value['score_support']:.3f}; limiar: 0,5. "
                'O escore não é uma probabilidade calibrada de acerto, não comprova a verdade da referência '
                'e não aprova o texto. ' + REVIEW)
            result['agentes'] = ['Conferência ML · classificador híbrido FP32']
            spans.append({'nome': 'conferencia_ML_apoio_textual', 'ms': round((time.perf_counter()-mark)*1000),
                          'modelo': '03-apoio-hibrido-fp32', 'escore': value['score_support'], 'limiar': 0.5})
        elif kind == 'evaluation':
            result['texto'] = evaluation_text(evaluation())
            spans.append({'nome': 'consulta_evidencias_academicas_preservadas', 'ms': round((time.perf_counter()-mark)*1000)})
        elif kind == 'agents':
            scope = select_scope(question)
            value = run_process(AGENT_PYTHON, ROOT / 'backend/agents_worker.py',
                {'question': question, 'scope': scope, 'record': snapshot(session, scope)}, 270)
            result.update(texto=value['texto'], fontes=value['fontes'], agentes=value['agentes'], tokens=value['tokens'])
            spans.extend(value['spans'])
            spans.append({'nome': 'compilacao_extrativa_para_revisao', 'ms': round((time.perf_counter()-mark)*1000),
                          'versao': '03-punctual-body', 'escopo': scope})
        else:
            raise ValueError('Recurso local não selecionado.')
        result['texto'] = check_output(result['texto'])
        if store.get(sid)['revision'] != session['revision']:
            raise RuntimeError('O atendimento mudou durante a consulta. Atualize e repita o pedido.')
        intelligence.trace(result, spans, started)
        yield {'tipo': 'delta', 'texto': result['texto']}
        yield {'tipo': 'final', 'resultado': result}
    except Exception as exc:
        intelligence.trace(result, spans, started, type(exc).__name__)
        raise
