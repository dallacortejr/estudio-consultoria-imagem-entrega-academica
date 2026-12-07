"""Inicializa a instância descartável com o caso fictício da revisão 106."""
import gzip
import os
import sqlite3
import subprocess
import sys
from contextlib import closing
from hashlib import file_digest, sha256
from pathlib import Path
from urllib.parse import urlsplit

import httpx

from backend.auth import password_hash
from backend.example_dossier import SHA256 as PDF_SHA256

MAX_ARCHIVE_BYTES = 700_000_000
MAX_DB_BYTES = 850_000_000


def copy_limited(source, target, limit):
    written = 0
    for chunk in iter(lambda: source.read(1024 * 1024), b""):
        written += len(chunk)
        if written > limit:
            raise ValueError("Arquivo da demonstração excede o limite esperado.")
        target.write(chunk)


def cache_seed(destination):
    url = os.environ["DEMO_SEED_URL"]
    address = urlsplit(url)
    if address.scheme != "https" or not address.hostname or address.username or address.password:
        raise ValueError("A origem da cópia precisa ser uma URL HTTPS.")
    received = 0
    digest = sha256()
    with httpx.stream("GET", url, follow_redirects=False, timeout=90) as response:
        if response.status_code != 200:
            raise RuntimeError(f"A origem da cópia retornou HTTP {response.status_code}.")
        with destination.open("wb") as out:
            for chunk in response.iter_bytes(1024 * 1024):
                received += len(chunk)
                if received > MAX_ARCHIVE_BYTES:
                    raise ValueError("Pacote privado excede o limite esperado.")
                digest.update(chunk)
                out.write(chunk)
    if digest.hexdigest() != os.environ["DEMO_SEED_SHA256"].lower():
        raise ValueError("A soma de verificação da demonstração diverge.")
    print(f"Cópia da demonstração incorporada ({received} bytes).")

def provision(runtime, archive, password):
    with archive.open("rb") as file:
        if file_digest(file, "sha256").hexdigest() != os.environ["DEMO_SEED_SHA256"].lower():
            raise ValueError("A soma de verificação da demonstração diverge.")
    database = runtime / "demonstracao.sqlite3"
    pdf = runtime / "exemplo-r106.pdf"
    with gzip.open(archive, "rb") as source, database.open("wb") as out:
        copy_limited(source, out, MAX_DB_BYTES)
    with closing(sqlite3.connect(database)) as con, con:
        cases = con.execute(
            """SELECT c.id, a.rowid FROM visual_artifacts a
            JOIN visual_projects p ON p.id=a.project_id
            JOIN sessions s ON s.id=p.sid AND s.consultant_id=p.owner
            JOIN consultants c ON c.id=p.owner
            WHERE c.name LIKE 'Ayana %' AND json_extract(s.body,'$.cliente.nome')='Maria Eduarda'
              AND p.revision=106 AND a.kind='pdf' AND a.revision=106 AND a.sha256=?""",
            (PDF_SHA256,),
        ).fetchall()
        counts = [con.execute(f"SELECT count(*) FROM {table}").fetchone()[0]
                  for table in ("sessions", "consultants", "intake_documents")]
        if len(cases) != 1 or counts != [1, 1, 0]:
            raise ValueError("O pacote deve conter somente Ayana e o atendimento fictício aprovado.")
        consultant, artifact = cases[0]
        if password:
            con.execute("UPDATE consultants SET password=? WHERE id=?", (password_hash(password), consultant))
        else:
            stored = con.execute("SELECT password FROM consultants WHERE id=?", (consultant,)).fetchone()[0]
            if not stored.startswith("scrypt$"):
                raise ValueError("A cópia não contém a credencial de demonstração.")
        con.execute("DELETE FROM auth_sessions")
        con.execute("DELETE FROM auth_attempts")
        with con.blobopen("visual_artifacts", "body", artifact, readonly=True) as blob, pdf.open("wb") as out:
            copy_limited(blob, out, MAX_DB_BYTES)
    with pdf.open("rb") as file:
        if file_digest(file, "sha256").hexdigest() != PDF_SHA256:
            raise ValueError("O PDF da revisão 106 diverge.")
    return database, pdf


def main():
    root = Path(__file__).resolve().parents[1]
    runtime = Path(os.environ.get("DEMO_RUNTIME", "/tmp/estudio-demo"))
    runtime.mkdir(mode=0o700, parents=True, exist_ok=True)
    password = os.environ.pop("DEMO_AYANA_PASSWORD", "")
    if password and len(password) < 16:
        raise ValueError("Use pelo menos 16 caracteres na senha da demonstração.")
    os.environ.pop("DEMO_SEED_URL", None)
    seed = Path(os.environ.get("DEMO_SEED_FILE", "/opt/estudio/seed.sqlite3.gz"))
    database, pdf = provision(runtime, seed, password)
    port = os.environ.get("PORT", "10000")
    os.environ.update(
        APP_DB=str(database),
        APP_TRACE_DIR=str(runtime / "traces"),
        DOSSIE_EDITOR_ROOT=str(root / "editor"),
        DOSSIE_EXAMPLE_PDF=str(pdf),
        DOSSIE_SHARED_LAYOUT="true",
        ALLOWED_ORIGINS=os.environ["RENDER_EXTERNAL_URL"],
        COOKIE_SECURE="true",
        SAAS_ENFORCE_SUBSCRIPTION="false",
        LLM_PROVIDER="ollama",
        OLLAMA_URL="http://127.0.0.1:9",
    )
    with subprocess.Popen(
        ["node", ".output/server/index.mjs"], cwd=root,
        env={**os.environ, "NITRO_HOST": "127.0.0.1", "NITRO_PORT": "43191"},
    ) as frontend:
        try:
            return subprocess.call(
                [sys.executable, "-m", "uvicorn", "deployment.gateway:app",
                 "--host", "0.0.0.0", "--port", port, "--no-access-log"], cwd=root,
            )
        finally:
            frontend.terminate()


if __name__ == "__main__":
    if sys.argv[1:] == ["--cache-seed"]:
        destination = Path("/opt/estudio/seed.sqlite3.gz")
        destination.parent.mkdir(parents=True, exist_ok=True)
        cache_seed(destination)
    else:
        raise SystemExit(main())
