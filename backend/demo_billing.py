"""Cobranças de demonstração, isoladas das assinaturas e de provedores reais."""
import os
import sqlite3
from uuid import uuid4

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict, Field
from typing import Literal

from . import store

router = APIRouter(prefix="/billing/demo")
MONTHLY_CENTS = 9900
COMMISSION_BPS = 1000


def enabled():
    return os.getenv("APP_DEMO_BILLING", "false").lower() == "true"


def gate():
    if not enabled():
        raise HTTPException(404, "Simulação de cobrança indisponível.")


def setup(con):
    con.executescript("""
        CREATE TABLE IF NOT EXISTS demo_services (
          owner TEXT, id TEXT, name TEXT, price INTEGER, method TEXT, PRIMARY KEY(owner,id)
        );
        CREATE TABLE IF NOT EXISTS demo_charges (
          owner TEXT, id TEXT, kind TEXT, sid TEXT, label TEXT, method TEXT,
          amount INTEGER, commission INTEGER, status TEXT, created_at TEXT,
          PRIMARY KEY(owner,id)
        );
    """)


class Service(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=1, max_length=80)
    price: int = Field(ge=100, le=100000000)
    method: Literal["pix", "cartao"]


class Charge(BaseModel):
    model_config = ConfigDict(extra="forbid")
    kind: Literal["mensalidade", "atendimento"]
    sid: str | None = Field(default=None, max_length=100)
    service: str | None = Field(default=None, max_length=36)


class Decision(BaseModel):
    status: Literal["aprovada", "recusada", "estornada"]


def list_charges(con):
    rows = con.execute(
        "SELECT id, kind, sid, label, method, amount, commission, status, created_at "
        "FROM demo_charges WHERE owner=? ORDER BY created_at DESC LIMIT 100", (store.owner(),)
    )
    data = []
    for row in rows:
        item = dict(row)
        settled = item["status"] == "aprovada"
        item["commission"] = item["commission"] if settled else 0
        item["payout"] = (item["amount"] - item["commission"]
                          if settled and item["kind"] == "atendimento" else 0)
        data.append(item)
    return data


@router.get("")
def overview():
    gate()
    with store.connect() as con:
        con.row_factory = sqlite3.Row
        setup(con)
        return {
            "monthly": MONTHLY_CENTS, "commission_bps": COMMISSION_BPS,
            "services": [dict(row) for row in con.execute(
                "SELECT id, name, price, method FROM demo_services WHERE owner=? ORDER BY name",
                (store.owner(),))],
            "charges": list_charges(con),
        }


@router.post("/services", status_code=201)
def add_service(service: Service):
    gate()
    name = service.name.strip()
    if not name:
        raise ValueError("Informe o nome do serviço.")
    with store.connect() as con:
        setup(con)
        con.execute("INSERT INTO demo_services VALUES (?,?,?,?,?)",
                    (store.owner(), uuid4().hex, name, service.price, service.method))
    return overview()


@router.put("/services/{service_id}")
def replace_service(service_id: str, service: Service):
    gate()
    name = service.name.strip()
    if not name:
        raise ValueError("Informe o nome do serviço.")
    with store.connect() as con:
        setup(con)
        updated = con.execute(
            "UPDATE demo_services SET name=?, price=?, method=? WHERE owner=? AND id=?",
            (name, service.price, service.method, store.owner(), service_id),
        )
        if updated.rowcount != 1:
            raise HTTPException(404, "Serviço indisponível.")
    return overview()


@router.post("/charges", status_code=201)
def create_charge(charge: Charge):
    gate()
    owner = store.owner()
    with store.connect() as con:
        setup(con)
        if charge.kind == "atendimento":
            if not charge.sid or not charge.service:
                raise ValueError("Selecione o atendimento e o serviço.")
            store.get(charge.sid)
            service = con.execute("SELECT name, price, method FROM demo_services WHERE owner=? AND id=?",
                                  (owner, charge.service)).fetchone()
            if service is None:
                raise HTTPException(404, "Serviço indisponível.")
            label, amount, method = service
            commission = (amount * COMMISSION_BPS + 5000) // 10000
        else:
            if charge.sid is not None or charge.service is not None:
                raise ValueError("A mensalidade pertence à conta da consultora.")
            label, amount, method, commission = "Mensalidade", MONTHLY_CENTS, "cartao", 0
        con.execute("INSERT INTO demo_charges VALUES (?,?,?,?,?,?,?,?,?,?)",
                    (owner, uuid4().hex, charge.kind, charge.sid, label, method, amount,
                     commission, "pendente", store.now()))
    return overview()


@router.put("/charges/{charge_id}")
def decide(charge_id: str, decision: Decision):
    gate()
    owner = store.owner()
    predecessor = "aprovada" if decision.status == "estornada" else "pendente"
    with store.connect() as con:
        setup(con)
        con.execute("BEGIN IMMEDIATE")
        row = con.execute("SELECT status FROM demo_charges WHERE owner=? AND id=?",
                          (owner, charge_id)).fetchone()
        if row is None:
            raise HTTPException(404, "Cobrança indisponível.")
        if row[0] != decision.status:
            if row[0] != predecessor:
                raise HTTPException(409, "Esta cobrança já foi resolvida.")
            con.execute("UPDATE demo_charges SET status=? WHERE owner=? AND id=?",
                        (decision.status, owner, charge_id))
    return overview()
