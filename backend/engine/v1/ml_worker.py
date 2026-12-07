"""Inferência somente: reutiliza os artefatos verificados da rodada 3."""
import sys,json
from pathlib import Path
sys.stdout.reconfigure(encoding='utf-8')
project=Path(sys.argv[1]);sys.path.insert(0,str(project/'backend/engine/v1/ml/03-apoio-hibrido-fp32'))
from experiment import predict
try:
    v=json.load(sys.stdin);result=predict(v['reference'],v['draft'])
    result['integrated_in_academic_chat']=True
    print(json.dumps({'ok':True,'result':result},ensure_ascii=False))
except Exception as exc:
    print(json.dumps({'ok':False,'error':type(exc).__name__+': '+str(exc)},ensure_ascii=False));sys.exit(1)
