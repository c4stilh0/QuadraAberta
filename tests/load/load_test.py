#!/usr/bin/env python3
"""
Teste de Carga e Estabilidade Automatizado - QuadraAberta API
Mede quantos usuários simultâneos (VUs) o servidor suporta dentro dos SLOs definidos.

Uso:
  python tests/load/load_test.py --url http://localhost:8080
  python tests/load/load_test.py --url http://localhost:8088 --stages 10,25,50,100,150 --duration 15
"""

import argparse
import concurrent.futures
import json
import random
import statistics
import sys
import threading
import time
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Dict, List, Optional, Tuple

import requests
from requests.adapters import HTTPAdapter


@dataclass
class RequestMetric:
    endpoint: str
    status_code: int
    latency_ms: float
    is_server_error: bool
    error_detail: Optional[str] = None


@dataclass
class StageResult:
    vus: int
    duration_s: float
    total_requests: int
    rps: float
    server_errors: int
    client_4xx: int
    error_rate_pct: float
    p50_ms: float
    p95_ms: float
    p99_ms: float
    avg_ms: float
    max_ms: float
    passed_slo: bool
    slo_reasons: List[str] = field(default_factory=list)


def percentile(sorted_data: List[float], p: float) -> float:
    if not sorted_data:
        return 0.0
    k = (len(sorted_data) - 1) * (p / 100.0)
    f = int(k)
    c = min(f + 1, len(sorted_data) - 1)
    if f == c:
        return sorted_data[f]
    return sorted_data[f] + (sorted_data[c] - sorted_data[f]) * (k - f)


def build_session(pool_size: int) -> requests.Session:
    session = requests.Session()
    adapter = HTTPAdapter(pool_connections=pool_size, pool_maxsize=pool_size)
    session.mount("http://", adapter)
    session.mount("https://", adapter)
    return session


def check_server_health(session: requests.Session, base_url: str, timeout: float) -> List[int]:
    try:
        resp = session.get(f"{base_url}/api/quadras", timeout=timeout)
        if resp.status_code != 200:
            raise RuntimeError(f"GET /api/quadras retornou {resp.status_code}: {resp.text[:200]}")
        quadras = resp.json()
        ids = [q["id"] for q in quadras if q.get("status") == "DISPONIVEL"]
        if not ids and quadras:
            ids = [q["id"] for q in quadras]
        return ids
    except Exception as exc:
        raise RuntimeError(f"Servidor inacessível em {base_url}: {exc}") from exc


def provision_test_users(
    session: requests.Session,
    base_url: str,
    count: int,
    timeout: float,
) -> List[Tuple[str, str, str]]:
    """Cria usuários de teste e retorna lista de (email, senha, jwt_token)."""
    users: List[Tuple[str, str, str]] = []
    seed = int(time.time()) % 10_000_000
    senha = "CargaTeste@123"

    def create_one(idx: int) -> Optional[Tuple[str, str, str]]:
        email = f"loadtest.{seed}.{idx}@quadraaberta.local"
        cpf = f"{(seed * 1000 + idx) % 100_000_000_000:011d}"
        reg_payload = {
            "nome": f"Load User {idx}",
            "email": email,
            "telefone": "31999990000",
            "cpf": cpf,
            "senha": senha,
            "role": "ROLE_COMUNIDADE",
        }
        try:
            r_reg = session.post(f"{base_url}/api/auth/cadastrar", json=reg_payload, timeout=timeout)
            if r_reg.status_code not in (201, 400):
                return None
            r_login = session.post(
                f"{base_url}/api/auth/login",
                json={"email": email, "senha": senha},
                timeout=timeout,
            )
            if r_login.status_code == 200:
                token = r_login.json().get("token")
                if token:
                    return (email, senha, token)
        except Exception:
            return None
        return None

    with concurrent.futures.ThreadPoolExecutor(max_workers=min(10, count)) as pool:
        for res in pool.map(create_one, range(count)):
            if res:
                users.append(res)
    return users


def execute_action(
    session: requests.Session,
    base_url: str,
    scenario: str,
    user: Optional[Tuple[str, str, str]],
    quadra_ids: List[int],
    timeout: float,
    booking_counter: List[int],
    booking_lock: threading.Lock,
) -> RequestMetric:
    roll = random.random()

    # Escolhe operação conforme cenário
    if scenario == "read":
        op = random.choice(["quadras", "partidas", "turmas", "chamados"])
    elif scenario == "auth":
        op = "login"
    elif scenario == "booking":
        op = "booking" if quadra_ids and user else "quadras"
    else:  # mixed
        if roll < 0.55:
            op = random.choice(["quadras", "partidas", "turmas", "chamados"])
        elif roll < 0.80:
            op = "auth_read" if user else "quadras"
        elif roll < 0.90:
            op = "login" if user else "quadras"
        else:
            op = "booking" if (user and quadra_ids) else "quadras"

    start = time.perf_counter()
    endpoint = ""
    try:
        if op in ("quadras", "partidas", "turmas", "chamados"):
            endpoint = f"GET /api/{op}"
            resp = session.get(f"{base_url}/api/{op}", timeout=timeout)
            status = resp.status_code
            is_err = status >= 500
        elif op == "auth_read":
            path = random.choice(["/api/reservas/minhas", "/api/partidas/minhas"])
            endpoint = f"GET {path}"
            resp = session.get(
                f"{base_url}{path}",
                headers={"Authorization": f"Bearer {user[2]}"},
                timeout=timeout,
            )
            status = resp.status_code
            is_err = status >= 500 or status == 401
        elif op == "login":
            endpoint = "POST /api/auth/login"
            resp = session.post(
                f"{base_url}/api/auth/login",
                json={"email": user[0], "senha": user[1]},
                timeout=timeout,
            )
            status = resp.status_code
            is_err = status >= 500 or status == 401
        else:  # booking + cleanup
            endpoint = "POST /api/reservas"
            with booking_lock:
                slot_idx = booking_counter[0]
                booking_counter[0] += 1
            quadra_id = quadra_ids[slot_idx % len(quadra_ids)]
            inicio = (datetime.now() + timedelta(days=30 + (slot_idx // 20), hours=(slot_idx % 12) + 8)).replace(
                minute=0, second=0, microsecond=0
            )
            fim = inicio + timedelta(hours=1)
            resp = session.post(
                f"{base_url}/api/reservas",
                headers={"Authorization": f"Bearer {user[2]}"},
                json={
                    "quadraId": quadra_id,
                    "dataInicio": inicio.isoformat(),
                    "dataFim": fim.isoformat(),
                    "tipoReserva": "PARTIDA_AVULSA",
                },
                timeout=timeout,
            )
            status = resp.status_code
            # 201 criado, 409 conflito/antimonopólio são respostas válidas de regra de negócio
            is_err = status >= 500
            if status == 201:
                reserva_id = resp.json().get("id")
                if reserva_id:
                    session.delete(
                        f"{base_url}/api/reservas/{reserva_id}",
                        headers={"Authorization": f"Bearer {user[2]}"},
                        timeout=timeout,
                    )

        elapsed_ms = (time.perf_counter() - start) * 1000.0
        return RequestMetric(endpoint=endpoint, status_code=status, latency_ms=elapsed_ms, is_server_error=is_err)
    except Exception as exc:
        elapsed_ms = (time.perf_counter() - start) * 1000.0
        return RequestMetric(
            endpoint=endpoint or op,
            status_code=0,
            latency_ms=elapsed_ms,
            is_server_error=True,
            error_detail=str(exc),
        )


def run_stage(
    base_url: str,
    vus: int,
    duration_s: int,
    scenario: str,
    users: List[Tuple[str, str, str]],
    quadra_ids: List[int],
    timeout: float,
    max_error_rate_pct: float,
    max_p95_ms: float,
) -> StageResult:
    session = build_session(max(vus + 10, 32))
    metrics: List[RequestMetric] = []
    metrics_lock = threading.Lock()
    booking_counter = [0]
    booking_lock = threading.Lock()
    stop_event = threading.Event()

    def worker(worker_id: int) -> None:
        user = users[worker_id % len(users)] if users else None
        local_metrics: List[RequestMetric] = []
        while not stop_event.is_set():
            m = execute_action(
                session=session,
                base_url=base_url,
                scenario=scenario,
                user=user,
                quadra_ids=quadra_ids,
                timeout=timeout,
                booking_counter=booking_counter,
                booking_lock=booking_lock,
            )
            local_metrics.append(m)
            # Pequeno think-time realista (50-150ms) para simular usuário real
            time.sleep(random.uniform(0.05, 0.15))
        with metrics_lock:
            metrics.extend(local_metrics)

    t0 = time.perf_counter()
    with concurrent.futures.ThreadPoolExecutor(max_workers=vus) as pool:
        futures = [pool.submit(worker, i) for i in range(vus)]
        time.sleep(duration_s)
        stop_event.set()
        for f in futures:
            f.result()
    actual_duration = time.perf_counter() - t0
    session.close()

    total = len(metrics)
    latencies = sorted(m.latency_ms for m in metrics)
    server_errors = sum(1 for m in metrics if m.is_server_error)
    client_4xx = sum(1 for m in metrics if 400 <= m.status_code < 500)
    error_rate = (server_errors / total * 100.0) if total else 100.0

    p50 = percentile(latencies, 50)
    p95 = percentile(latencies, 95)
    p99 = percentile(latencies, 99)
    avg = statistics.mean(latencies) if latencies else 0.0
    max_lat = latencies[-1] if latencies else 0.0
    rps = total / actual_duration if actual_duration > 0 else 0.0

    reasons = []
    if error_rate > max_error_rate_pct:
        reasons.append(f"Taxa de erro {error_rate:.2f}% > {max_error_rate_pct:.2f}%")
    if p95 > max_p95_ms:
        reasons.append(f"P95 {p95:.0f}ms > {max_p95_ms:.0f}ms")

    return StageResult(
        vus=vus,
        duration_s=round(actual_duration, 2),
        total_requests=total,
        rps=round(rps, 2),
        server_errors=server_errors,
        client_4xx=client_4xx,
        error_rate_pct=round(error_rate, 2),
        p50_ms=round(p50, 1),
        p95_ms=round(p95, 1),
        p99_ms=round(p99, 1),
        avg_ms=round(avg, 1),
        max_ms=round(max_lat, 1),
        passed_slo=(len(reasons) == 0),
        slo_reasons=reasons,
    )


def main() -> int:
    parser = argparse.ArgumentParser(description="Teste de Carga e Capacidade - QuadraAberta API")
    parser.add_argument("--url", default="http://localhost:8080", help="URL base da API (ex: http://localhost:8080)")
    parser.add_argument("--stages", default="10,25,50,100,150", help="Lista de VUs por estágio separados por vírgula")
    parser.add_argument("--duration", type=int, default=15, help="Duração de cada estágio em segundos (padrão: 15)")
    parser.add_argument(
        "--scenario",
        choices=["mixed", "read", "auth", "booking"],
        default="mixed",
        help="Cenário de carga: mixed (realista), read, auth (BCrypt), booking (lock)",
    )
    parser.add_argument("--max-error-rate", type=float, default=1.0, help="Erro máximo aceito em %% (padrão: 1.0)")
    parser.add_argument("--max-p95-ms", type=float, default=1000.0, help="Latência P95 máxima em ms (padrão: 1000)")
    parser.add_argument("--timeout", type=float, default=10.0, help="Timeout HTTP por requisição em s (padrão: 10)")
    parser.add_argument("--report", default="", help="Caminho opcional para salvar relatório JSON")
    args = parser.parse_args()

    base_url = args.url.rstrip("/")
    stages = [int(s.strip()) for s in args.stages.split(",") if s.strip()]
    max_vus = max(stages)

    print(f"=== QuadraAberta Load & Stability Test ===")
    print(f"Alvo: {base_url} | Cenário: {args.scenario} | Estágios (VUs): {stages} | {args.duration}s/estágio")
    print(f"SLO: Erro <= {args.max_error_rate}% | P95 <= {args.max_p95_ms}ms\n")

    setup_session = build_session(20)
    try:
        quadra_ids = check_server_health(setup_session, base_url, args.timeout)
    except RuntimeError as e:
        print(f"[ERRO] {e}")
        return 2

    print(f"[OK] Servidor online. {len(quadra_ids)} quadra(s) disponível(is) encontrada(s).")
    user_pool_size = min(max_vus, 40)
    print(f"[Setup] Provisionando {user_pool_size} usuários virtuais de teste...")
    users = provision_test_users(setup_session, base_url, user_pool_size, args.timeout)
    setup_session.close()
    print(f"[OK] {len(users)} usuário(s) autenticado(s) pronto(s).\n")

    header = f"{'VUs':>5} | {'Reqs':>7} | {'RPS':>7} | {'Err%':>6} | {'Avg(ms)':>8} | {'P50(ms)':>8} | {'P95(ms)':>8} | {'P99(ms)':>8} | {'Status'}"
    print(header)
    print("-" * len(header))

    results: List[StageResult] = []
    max_sustainable_vus = 0

    for vus in stages:
        res = run_stage(
            base_url=base_url,
            vus=vus,
            duration_s=args.duration,
            scenario=args.scenario,
            users=users,
            quadra_ids=quadra_ids,
            timeout=args.timeout,
            max_error_rate_pct=args.max_error_rate,
            max_p95_ms=args.max_p95_ms,
        )
        results.append(res)
        status_str = "OK" if res.passed_slo else f"DEGRADADO ({'; '.join(res.slo_reasons)})"
        print(
            f"{res.vus:>5} | {res.total_requests:>7} | {res.rps:>7.1f} | {res.error_rate_pct:>5.2f}% | "
            f"{res.avg_ms:>8.1f} | {res.p50_ms:>8.1f} | {res.p95_ms:>8.1f} | {res.p99_ms:>8.1f} | {status_str}"
        )
        if res.passed_slo and max_sustainable_vus == (results[-2].vus if len(results) >= 2 and results[-2].passed_slo else 0):
            max_sustainable_vus = res.vus
        elif res.passed_slo and len(results) == 1:
            max_sustainable_vus = res.vus

    print("\n=== Resumo de Capacidade ===")
    print(f"Capacidade sustentável dentro do SLO: {max_sustainable_vus} usuários simultâneos (VUs)")
    all_passed = all(r.passed_slo for r in results)

    if args.report:
        report_data: Dict[str, object] = {
            "target": base_url,
            "scenario": args.scenario,
            "slo": {"max_error_rate_pct": args.max_error_rate, "max_p95_ms": args.max_p95_ms},
            "max_sustainable_vus": max_sustainable_vus,
            "stages": [r.__dict__ for r in results],
        }
        with open(args.report, "w", encoding="utf-8") as f:
            json.dump(report_data, f, indent=2, ensure_ascii=False)
        print(f"Relatório salvo em: {args.report}")

    return 0 if all_passed else 1


if __name__ == "__main__":
    sys.exit(main())
