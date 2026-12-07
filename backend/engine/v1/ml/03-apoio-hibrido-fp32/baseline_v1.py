"""Experimento independente de apoio textual. Não importa backend nem lê bancos do app."""
from __future__ import annotations

import argparse
from collections import Counter
import csv
import hashlib
import json
import os
from pathlib import Path
import platform
import re
import sys
import time
import unicodedata
import urllib.request

# Limita paralelismo antes de carregar BLAS; não modifica ambiente do aplicativo.
os.environ.setdefault("OMP_NUM_THREADS", "1")
os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")
os.environ.setdefault("MKL_NUM_THREADS", "1")
import joblib
import numpy as np
import scipy
from scipy.sparse import csr_matrix, hstack
import sklearn
from sklearn.dummy import DummyClassifier
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, brier_score_loss, classification_report, confusion_matrix, f1_score
from sklearn.preprocessing import StandardScaler

ROOT = Path(__file__).resolve().parent
LABELS = ["apoio_nao_demonstrado", "apoio_estimado"]


def read_json(path):
    return json.loads(Path(path).read_text(encoding="utf-8"))


def write_json(path, value):
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    Path(path).write_text(json.dumps(value, ensure_ascii=False, indent=2, allow_nan=False), encoding="utf-8")


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def normalize(text):
    return re.sub(r"[^\w]+", " ", unicodedata.normalize("NFKC", text).casefold()).strip()


def verify_raw(download=False):
    manifest = read_json(ROOT / "data/manifest.json")
    for name, item in manifest["files"].items():
        dest = ROOT / "data/raw" / name
        if not dest.exists() and download:
            payload = urllib.request.urlopen(item["url"], timeout=45).read()
            if hashlib.sha256(payload).hexdigest() != item["sha256"]:
                raise ValueError(f"Hash inesperado: {name}")
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(payload)
        if not dest.exists() or sha(dest) != item["sha256"]:
            raise ValueError(f"Base ausente ou alterada: {name}. Execute download.")
    return manifest


def sentence_set(rows):
    return {normalize(r[k]) for r in rows for k in ("premise", "hypothesis")}


def clean(rows):
    """Qualidade documentada pelos autores; descarta duplicatas e rótulos conflitantes."""
    good = [r for r in rows if r["low_quality"] == "N" and r["premise"].strip() and r["hypothesis"].strip()]
    grouped = {}
    for r in good:
        key = (normalize(r["premise"]), normalize(r["hypothesis"]))
        grouped.setdefault(key, []).append(r)
    out = []
    for group in grouped.values():
        if len({r["label"] for r in group}) != 1:
            continue
        r = group[0]
        out.append({"id": r[""], "premise": r["premise"], "hypothesis": r["hypothesis"],
                    "original_label": int(r["label"]), "expected": int(r["label"] == "1")})
    return out, {"raw": len(rows), "quality_N": len(good), "clean": len(out)}


def prepare():
    verify_raw()
    splits, audit = {}, {}
    for name in ("train", "val", "test"):
        with (ROOT / f"data/raw/{name}.csv").open(encoding="utf-8-sig", newline="") as f:
            splits[name], audit[name] = clean(list(csv.DictReader(f)))
    before_sets = {k: sentence_set(v) for k, v in splits.items()}
    audit["sentence_overlap_before"] = {f"{a}/{b}": len(before_sets[a] & before_sets[b])
                                        for a, b in (("train", "val"), ("train", "test"), ("val", "test"))}
    # Teste tem prioridade; treino exclui também frases da validação filtrada original.
    splits["val"] = [r for r in splits["val"] if not sentence_set([r]) & before_sets["test"]]
    forbidden = before_sets["test"] | before_sets["val"]
    splits["train"] = [r for r in splits["train"] if not sentence_set([r]) & forbidden]
    after_sets = {k: sentence_set(v) for k, v in splits.items()}
    audit["sentence_overlap_after"] = {f"{a}/{b}": len(after_sets[a] & after_sets[b])
                                       for a, b in (("train", "val"), ("train", "test"), ("val", "test"))}
    assert not any(audit["sentence_overlap_after"].values())
    for name, rows in splits.items():
        audit[name]["final"] = len(rows)
        audit[name]["labels_binary"] = dict(Counter(r["expected"] for r in rows))
        audit[name]["labels_original"] = dict(Counter(r["original_label"] for r in rows))
        write_json(ROOT / f"data/prepared/{name}.json", rows)
    audit["limitation"] = "Ausência de frases normalizadas idênticas não elimina paráfrases próximas ou vieses da geração. Partições purgadas diferem do benchmark oficial."
    write_json(ROOT / "results/data-audit.json", audit)
    return splits, audit


NEG = {"não", "nunca", "jamais", "nenhum", "nenhuma", "sem"}
MODAL = {"pode", "podem", "poderia", "poderiam", "talvez", "possível", "possibilidade", "sugeriu"}
ABSOLUTE = {"sempre", "todos", "todas", "qualquer", "obrigatório", "obrigatória", "deve", "devem"}


def lexical(rows):
    out = []
    for r in rows:
        p, h = normalize(r["premise"]).split(), normalize(r["hypothesis"]).split()
        a, b = set(p), set(h)
        np_, nh = set(re.findall(r"\d+", r["premise"])), set(re.findall(r"\d+", r["hypothesis"]))
        out.append([
            len(a & b) / max(len(b), 1), len(a & b) / max(len(a), 1),
            len(a & b) / max(len(a | b), 1), len(b-a) / max(len(b), 1),
            len(a-b) / max(len(a), 1), len(h) / max(len(p), 1),
            int(bool(a & NEG)), int(bool(b & NEG)), int(bool(a & NEG) != bool(b & NEG)),
            int(bool(a & MODAL)), int(bool(b & MODAL)),
            int(bool(a & ABSOLUTE)), int(bool(b & ABSOLUTE)),
            int(bool(nh-np_)), int(bool(np_-nh)), int(a == b),
        ])
    return np.asarray(out, dtype=np.float64)


def make_vectorizer():
    return TfidfVectorizer(ngram_range=(1, 2), min_df=2, max_features=24000,
                           sublinear_tf=True, strip_accents="unicode", dtype=np.float64)


def pair_matrix(rows, vectorizer, scaler, fit=False):
    if fit:
        vectorizer.fit([r[k] for r in rows for k in ("premise", "hypothesis")])
    a = vectorizer.transform([r["premise"] for r in rows])
    b = vectorizer.transform([r["hypothesis"] for r in rows])
    dense = scaler.fit_transform(lexical(rows)) if fit else scaler.transform(lexical(rows))
    return hstack([a, b, abs(a-b), a.multiply(b), csr_matrix(dense)], format="csr")


def metrics(rows, pred, prob):
    y = [r["expected"] for r in rows]
    return {"n": len(rows), "accuracy": accuracy_score(y, pred),
            "macro_f1": f1_score(y, pred, average="macro", zero_division=0),
            "classification": classification_report(y, pred, labels=[0,1], target_names=LABELS,
                                                      output_dict=True, zero_division=0),
            "confusion_matrix": confusion_matrix(y, pred, labels=[0,1]).tolist(),
            "false_support_count": sum(int(a == 0 and b == 1) for a,b in zip(y,pred)),
            "brier_score": brier_score_loss(y, prob)}


def prediction_records(rows, pred, prob):
    return [{**r, "predicted": int(p), "score_support": float(s), "correct": bool(r["expected"] == p)}
            for r, p, s in zip(rows, pred, prob)]


def train():
    started = time.perf_counter()
    protocol = read_json(ROOT / "protocolo.json")
    splits, audit = prepare()
    domain = read_json(ROOT / "data/casos-ficticios.json")
    assert len(domain) == 40 and Counter(r["expected"] for r in domain) == {0:20,1:20}
    assert not sentence_set(domain) & set.union(*(sentence_set(v) for v in splits.values()))
    vectorizer, scaler = make_vectorizer(), StandardScaler()
    xtrain = pair_matrix(splits["train"], vectorizer, scaler, fit=True)
    xval = pair_matrix(splits["val"], vectorizer, scaler)
    ytrain = [r["expected"] for r in splits["train"]]
    yval = [r["expected"] for r in splits["val"]]
    candidates, selected = [], None
    for c in protocol["candidate_C"]:
        model = LogisticRegression(C=c, class_weight="balanced", solver="liblinear", max_iter=2000,
                                   random_state=protocol["seed"], tol=1e-5)
        model.fit(xtrain, ytrain)
        score = f1_score(yval, model.predict(xval), average="macro")
        candidates.append({"C":c,"validation_macro_f1":score,"iterations":model.n_iter_.tolist()})
        if selected is None or score > selected[0]:
            selected = (score, c, model)
    _, best_c, model = selected
    # Somente após seleção congelada: teste público e desafio fictício.
    results = {"protocol_sha256":sha(ROOT/"protocolo.json"), "domain_sha256":sha(ROOT/"data/casos-ficticios.json"),
               "dataset_revision":protocol["revision"], "seed":protocol["seed"], "selected_C":best_c,
               "validation_candidates":candidates, "data":audit, "evaluations":{}}
    hypo_vec = make_vectorizer()
    hxtrain = hypo_vec.fit_transform([r["hypothesis"] for r in splits["train"]])
    hypo_model = LogisticRegression(C=1, class_weight="balanced", solver="liblinear", max_iter=2000,
                                    random_state=protocol["seed"], tol=1e-5).fit(hxtrain,ytrain)
    dummy = DummyClassifier(strategy="most_frequent").fit(np.zeros((len(ytrain),1)), ytrain)
    for name, rows in (("validation", splits["val"]), ("public_test", splits["test"]), ("synthetic_domain",domain)):
        matrix = pair_matrix(rows, vectorizer, scaler)
        pred, prob = model.predict(matrix), model.predict_proba(matrix)[:,1]
        dummy_x = np.zeros((len(rows),1))
        hp = hypo_vec.transform([r["hypothesis"] for r in rows])
        results["evaluations"][name] = {
            "pair_model":metrics(rows,pred,prob),
            "majority_baseline":metrics(rows,dummy.predict(dummy_x),dummy.predict_proba(dummy_x)[:,1]),
            "hypothesis_only_control":metrics(rows,hypo_model.predict(hp),hypo_model.predict_proba(hp)[:,1])}
        records = prediction_records(rows,pred,prob)
        write_json(ROOT/f"results/predictions-{name}.json", records)
        if name == "synthetic_domain":
            results["domain_groups"] = {g:metrics([r for r in rows if r["grupo"]==g],
                                                  np.asarray([r["predicted"] for r in records if r["grupo"]==g]),
                                                  np.asarray([r["score_support"] for r in records if r["grupo"]==g]))
                                        for g in sorted({r["grupo"] for r in rows})}
    artifact = ROOT/"artifacts/model.joblib"
    artifact.parent.mkdir(exist_ok=True)
    joblib.dump({"vectorizer":vectorizer,"scaler":scaler,"classifier":model,
                 "labels":LABELS,"protocol_sha256":results["protocol_sha256"]}, artifact)
    results["model_sha256"] = sha(artifact)
    results["elapsed_seconds"] = time.perf_counter()-started
    results["environment"] = {"python":platform.python_version(),"scikit_learn":sklearn.__version__,
                               "numpy":np.__version__,"scipy":scipy.__version__,"joblib":joblib.__version__,
                               "platform":platform.platform()}
    results["status"] = "experimental_requires_human_review_not_integrated"
    write_json(ROOT/"results/metrics.json", results)
    print(json.dumps({"selected_C":best_c,"seconds":results["elapsed_seconds"],
                      "public_test":results["evaluations"]["public_test"]["pair_model"],
                      "synthetic_domain":results["evaluations"]["synthetic_domain"]["pair_model"]},ensure_ascii=True,indent=2))
    return results


def predict(reference, draft):
    if not reference.strip() or not draft.strip():
        raise ValueError("Informe referência e rascunho não vazios.")
    artifact = ROOT/"artifacts/model.joblib"
    results = read_json(ROOT/"results/metrics.json")
    if sha(artifact) != results["model_sha256"]:
        raise ValueError("Artefato alterado; treine novamente antes de carregar.")
    # Carrega somente o artefato local criado por este script, nunca arquivo do usuário.
    saved = joblib.load(artifact)
    matrix = pair_matrix([{"premise":reference,"hypothesis":draft}],saved["vectorizer"],saved["scaler"])
    score = float(saved["classifier"].predict_proba(matrix)[0,1])
    return {"label":LABELS[int(score>=0.5)],"score_support":score,
            "meaning":"Estimativa experimental, sem calibração para consultoria; não atesta verdade nem aprova texto.",
            "action":"revisao_da_consultora_obrigatoria","integrated_in_app":False}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command",required=True)
    sub.add_parser("download",help="Baixar somente arquivos ausentes, com revisão e hashes fixos.")
    sub.add_parser("train")
    p = sub.add_parser("predict")
    p.add_argument("--reference",required=True)
    p.add_argument("--draft",required=True)
    args = parser.parse_args()
    if args.command == "download":
        verify_raw(download=True)
        print("Base verificada.")
    elif args.command == "train":
        train()
    else:
        print(json.dumps(predict(args.reference,args.draft),ensure_ascii=True,indent=2))


if __name__ == "__main__":
    main()
