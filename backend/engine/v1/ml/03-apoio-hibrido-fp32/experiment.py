"""Rodada 3: sinais lexicais completos + NLI FP32, independente do aplicativo."""
from __future__ import annotations
import argparse
from collections import Counter
import hashlib
import importlib.metadata
import json
import os
from pathlib import Path
import platform
import time
import urllib.request

os.environ.setdefault('OMP_NUM_THREADS','2')
os.environ.setdefault('OPENBLAS_NUM_THREADS','2')
os.environ.setdefault('MKL_NUM_THREADS','2')
import joblib
import numpy as np
import onnxruntime as ort
from scipy.sparse import csr_matrix,hstack
from scipy.special import softmax
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import f1_score
from sklearn.preprocessing import StandardScaler
from tokenizers import Tokenizer
import baseline_v1 as v1

ROOT=Path(__file__).resolve().parent
LABELS=['apoio_nao_demonstrado','apoio_estimado']


def load(path):return json.loads(Path(path).read_text(encoding='utf-8'))


def save(path,value):
    path=Path(path)
    path.parent.mkdir(parents=True,exist_ok=True)
    path.write_text(json.dumps(value,ensure_ascii=False,indent=2,allow_nan=False),encoding='utf-8')


def sha(path):
    h=hashlib.sha256()
    with Path(path).open('rb') as f:
        for block in iter(lambda:f.read(2**20),b''):h.update(block)
    return h.hexdigest()


def canonical(value):return hashlib.sha256(json.dumps(value,sort_keys=True,ensure_ascii=False,separators=(',',':')).encode()).hexdigest()


def verify_inputs():
    frozen=load(ROOT/'data/frozen-inputs.json')
    for section in ('files','external_files'):
        for name,expected in frozen[section].items():
            if sha(ROOT/name)!=expected:raise ValueError(f'Entrada congelada alterada: {name}')
    for name,entry in load(ROOT/'models/manifest.json')['files'].items():
        if sha(ROOT/'models/fp32'/name)!=entry['sha256']:raise ValueError(f'Modelo alterado: {name}')


def download():
    for name,entry in load(ROOT/'models/manifest.json')['files'].items():
        dest=ROOT/'models/fp32'/name
        if not dest.exists():
            dest.parent.mkdir(parents=True,exist_ok=True)
            urllib.request.urlretrieve(entry['url'],dest)
        if sha(dest)!=entry['sha256']:raise ValueError(f'Hash inválido: {name}')
    print('Modelo verificado.')


class Encoder:
    def __init__(self,variant='fp32'):
        self.variant=variant
        self.config=load(ROOT/'models/fp32/config.json')
        self.tokenizer=Tokenizer.from_file(str(ROOT/'models/fp32/tokenizer.json'))
        self.tokenizer.no_padding()
        self.tokenizer.no_truncation()
        options=ort.SessionOptions()
        options.intra_op_num_threads=2
        options.inter_op_num_threads=1
        ort.disable_telemetry_events()
        model=(ROOT/'models/fp32/model.onnx' if variant=='fp32'
               else ROOT.parent/'02-apoio-semantico/models/semantic/model_quantized.onnx')
        self.session=ort.InferenceSession(str(model),sess_options=options,providers=['CPUExecutionProvider'])

    def encode(self,rows,batch_size=16,progress=False):
        result=[]
        lengths=[]
        for start in range(0,len(rows),batch_size):
            batch=rows[start:start+batch_size]
            encoded=self.tokenizer.encode_batch([(r['premise'],r['hypothesis']) for r in batch])
            lengths.extend(len(e.ids) for e in encoded)
            limit=128 if self.variant=='fp32' else 256
            if any(len(e.ids)>limit for e in encoded):raise ValueError(f'Entrada excede {limit} tokens; dividir sem omitir conteúdo.')
            width=128 if self.variant=='fp32' else max(len(e.ids) for e in encoded)
            ids=np.full((len(encoded),width),self.config['pad_token_id'],dtype=np.int64)
            mask=np.zeros_like(ids)
            for i,e in enumerate(encoded):
                ids[i,:len(e.ids)]=e.ids
                mask[i,:len(e.ids)]=e.attention_mask
            logits=self.session.run(['logits'],{'input_ids':ids,'attention_mask':mask})[0]
            result.append(softmax(logits,axis=1).astype(np.float64))
            if progress and (start%512==0 or start+batch_size>=len(rows)):
                print(f'{self.variant}: {min(start+batch_size,len(rows))}/{len(rows)} pares',flush=True)
        return np.vstack(result),{'max_tokens':max(lengths),'padding':128 if self.variant=='fp32' else 'dynamic',
                                  'batch_size':batch_size,'truncated_pairs':0}


def encode_cached(encoder,rows,name):
    path=ROOT/f'cache/{name}-{encoder.variant}.npy'
    meta=path.with_suffix('.json')
    key=canonical({'pairs':[(r['premise'],r['hypothesis']) for r in rows],
                   'protocol':sha(ROOT/'protocolo.json'),'manifest':sha(ROOT/'models/manifest.json'),
                   'variant':encoder.variant})
    if path.exists() and meta.exists():
        m=load(meta)
        if m['key']==key and sha(path)==m['sha256']:return np.load(path,allow_pickle=False),m['tokenization']
    values,tokens=encoder.encode(rows,progress=True)
    path.parent.mkdir(exist_ok=True)
    np.save(path,values,allow_pickle=False)
    save(meta,{'key':key,'sha256':sha(path),'tokenization':tokens})
    return values,tokens


def lexical(rows,baseline):return v1.pair_matrix(rows,baseline['vectorizer'],baseline['scaler'])


def combine(lexical_matrix,probabilities,scaler,weight):
    return hstack([lexical_matrix,csr_matrix(scaler.transform(probabilities)*weight)],format='csr')


def measure(rows,scores):
    scores=np.asarray(scores)
    r=v1.metrics(rows,(scores>=.5).astype(int),scores)
    r.update({'support_predictions':int((scores>=.5).sum()),'no_support_cases':sum(x['expected']==0 for x in rows),
              'support_cases':sum(x['expected']==1 for x in rows),'threshold':.5})
    return r


def assess_gates(metrics,stability,integrity_ok):
    protocol=load(ROOT/'protocolo.json')
    gates=protocol['decision_gates_experimental']
    e=metrics['evaluations']['new_synthetic']['v3']
    support=e['classification']['apoio_estimado']
    public=metrics['evaluations']['public_retrospective']
    critical=sum(x['v3']['false_support_count'] for g,x in metrics['groups'].items() if g in gates['critical_groups'])
    drop=public['v1']['macro_f1']-public['v3']['macro_f1']
    checks={
      'precision':{'value':support['precision'],'required':'>=0.90','passed':support['precision']>=gates['new_test_support_precision_at_least']},
      'recall':{'value':support['recall'],'required':'>=0.70','passed':support['recall']>=gates['new_test_support_recall_at_least']},
      'macro_f1':{'value':e['macro_f1'],'required':'>=0.80','passed':e['macro_f1']>=gates['new_test_macro_f1_at_least']},
      'public_regression':{'value':drop,'required':'queda <=0.02','passed':drop<=gates['public_macro_f1_drop_from_v1_at_most']},
      'batch_labels':{'value':stability['label_disagreements'],'required':'0','passed':stability['label_disagreements']==0},
      'batch_scores':{'value':stability['max_score_difference'],'required':'<=0.0001','passed':stability['max_score_difference']<=gates['batch_max_absolute_score_difference_at_most']},
      'critical_false_supports':{'value':critical,'required':'0 em autoridade/consentimento','passed':critical==0},
      'integrity':{'value':integrity_ok,'required':'todas as verificações passam','passed':integrity_ok},
    }
    all_passed=all(x['passed'] for x in checks.values())
    return {'checks':checks,'technical_gates_passed':all_passed,'professional_review_received':False,'operational_approval':False,
            'recommendation':('propor_validacao_profissional_em_observacao' if all_passed else 'encerrar_ciclo_ml_academico_e_propor_demais_requisitos_etapa2'),
            'note':'Critérios de engenharia pré-definidos, sem validação da consultora; não são prova de qualidade operacional. Não iniciar outra rodada ou integrar sem aprovação.'}


def train():
    start=time.perf_counter()
    verify_inputs()
    protocol=load(ROOT/'protocolo.json')
    splits={n:load(ROOT/f'data/prepared/{n}.json') for n in ('train','val','test')}
    new=load(ROOT/'data/novos-casos-congelados.json')
    old1=load(ROOT.parent/'01-apoio-textual/data/casos-ficticios.json')
    old2=load(ROOT.parent/'02-apoio-semantico/data/novos-casos-congelados.json')
    previous=set.union(*(v1.sentence_set(v) for v in splits.values()),v1.sentence_set(old1),v1.sentence_set(old2))
    assert not v1.sentence_set(new)&previous
    assert Counter(r['expected'] for r in new)=={0:60,1:60}
    assert len({r['family'] for r in new})==30
    for a,b in [('train','val'),('train','test'),('val','test')]:assert not v1.sentence_set(splits[a])&v1.sentence_set(splits[b])
    baseline=joblib.load(ROOT/'artifacts/model-v1.joblib')
    v2=joblib.load(ROOT/'artifacts/model-v2.joblib')
    encoder=Encoder()
    print('Treino FP32...',flush=True)
    ptr,ttr=encode_cached(encoder,splits['train'],'train')
    print('Validação FP32...',flush=True)
    pva,tva=encode_cached(encoder,splits['val'],'val')
    sem_scaler=StandardScaler().fit(ptr)
    xtr,xva=lexical(splits['train'],baseline),lexical(splits['val'],baseline)
    ytr=[r['expected'] for r in splits['train']]
    yva=[r['expected'] for r in splits['val']]
    selected=None
    candidates=[]
    for c in protocol['candidate_C']:
        for weight in protocol['semantic_weight']:
            model=LogisticRegression(C=c,random_state=protocol['seed'],**protocol['classifier'])
            model.fit(combine(xtr,ptr,sem_scaler,weight),ytr)
            f1=f1_score(yva,model.predict(combine(xva,pva,sem_scaler,weight)),average='macro')
            candidates.append({'C':c,'semantic_weight':weight,'validation_macro_f1':f1,'iterations':model.n_iter_.tolist()})
            if selected is None or f1>selected[0]:selected=(f1,c,weight,model)
    _,c,weight,model=selected
    selection={'selected_C':c,'semantic_weight':weight,'candidates':candidates,
               'protocol_sha256':sha(ROOT/'protocolo.json'),'frozen_inputs_sha256':sha(ROOT/'data/frozen-inputs.json')}
    save(ROOT/'results/selection-before-test.json',selection)
    bundle={'classifier':model,'semantic_scaler':sem_scaler,'semantic_weight':weight,'selected_C':c,
            'baseline_sha256':sha(ROOT/'artifacts/model-v1.joblib'),'protocol_sha256':sha(ROOT/'protocolo.json')}
    joblib.dump(bundle,ROOT/'artifacts/model-v3.joblib')
    metrics={'selection':selection,'evaluations':{},'tokenization':{'train':ttr,'validation':tva},
             'protocol_sha256':sha(ROOT/'protocolo.json'),'model_sha256':sha(ROOT/'artifacts/model-v3.joblib'),
             'status':'experimental_no_app_integration'}
    for name,rows in [('validation',splits['val']),('public_retrospective',splits['test']),('new_synthetic',new)]:
        print(f'Avaliando {name}...',flush=True)
        prob,tokens=(pva,tva) if name=='validation' else encode_cached(encoder,rows,name)
        x=lexical(rows,baseline)
        scores={'v1':baseline['classifier'].predict_proba(x)[:,1],
                'v3':model.predict_proba(combine(x,prob,sem_scaler,weight))[:,1],
                'nli_fp32':prob[:,0]}
        # Rodada 2 usa artefato congelado e seu contexto original; não se mistura FP32 no modelo antigo.
        if name=='new_synthetic':
            quant=Encoder('quantized')
            pq,_=encode_cached(quant,rows,'new_for_v2')
            scores['v2']=v2['classifier'].predict_proba(v2['scaler'].transform(np.hstack([pq,v1.lexical(rows)])))[:,1]
        else:
            previous_name='validation' if name=='validation' else 'public_retrospective'
            previous_rows=load(ROOT.parent/f'02-apoio-semantico/results/predictions-{previous_name}.json')
            assert [r['id'] for r in previous_rows]==[r['id'] for r in rows]
            scores['v2']=np.asarray([r['predictions']['semantic_v2']['score_support'] for r in previous_rows])
        metrics['evaluations'][name]={k:measure(rows,s) for k,s in scores.items()}
        metrics['tokenization'][name]=tokens
        save(ROOT/f'results/predictions-{name}.json',[
          {**r,'predictions':{k:{'score_support':float(s[i]),'predicted':int(s[i]>=.5)} for k,s in scores.items()}}
          for i,r in enumerate(rows)])
        if name=='new_synthetic':
            metrics['groups']={g:{k:measure([r for r in rows if r['group']==g],s[[r['group']==g for r in rows]]) for k,s in scores.items()}
                               for g in sorted({r['group'] for r in rows})}
    metrics['elapsed_seconds']=time.perf_counter()-start
    metrics['python']=platform.python_version()
    metrics['environment']={p:importlib.metadata.version(p) for p in ('numpy','scipy','scikit-learn','onnxruntime','tokenizers','joblib','threadpoolctl')}
    save(ROOT/'results/metrics.json',metrics)
    print(json.dumps({'C':c,'weight':weight,'seconds':metrics['elapsed_seconds'],
      'new_test':{k:{'accuracy':v['accuracy'],'macro_f1':v['macro_f1'],'false_supports':v['false_support_count']}
                  for k,v in metrics['evaluations']['new_synthetic'].items()}},indent=2),flush=True)
    return metrics


def predict(reference,draft):
    if not reference.strip() or not draft.strip():raise ValueError('Referência e rascunho são obrigatórios.')
    verify_inputs()
    metrics=load(ROOT/'results/metrics.json')
    if sha(ROOT/'artifacts/model-v3.joblib')!=metrics['model_sha256']:raise ValueError('Classificador alterado.')
    baseline=joblib.load(ROOT/'artifacts/model-v1.joblib')
    bundle=joblib.load(ROOT/'artifacts/model-v3.joblib')
    rows=[{'premise':reference,'hypothesis':draft}]
    probabilities,tokens=Encoder().encode(rows,batch_size=1)
    score=float(bundle['classifier'].predict_proba(combine(lexical(rows,baseline),probabilities,bundle['semantic_scaler'],bundle['semantic_weight']))[0,1])
    return {'label':LABELS[int(score>=.5)],'score_support':score,'threshold':.5,'tokens':tokens,
            'action':'revisao_da_consultora_obrigatoria','integrated_in_app':False,'execution':'fp32_fixed_padding_128',
            'note':'Estimativa experimental não calibrada; não comprova a verdade da referência nem aprova rascunho.'}


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    sub=parser.add_subparsers(dest='command',required=True)
    sub.add_parser('download');sub.add_parser('train')
    p=sub.add_parser('predict');p.add_argument('--reference',required=True);p.add_argument('--draft',required=True)
    args=parser.parse_args()
    if args.command=='download':download()
    elif args.command=='train':train()
    else:print(json.dumps(predict(args.reference,args.draft),ensure_ascii=True,indent=2))


if __name__=='__main__':main()
