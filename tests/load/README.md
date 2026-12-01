# Testes Automáticos de Carga, Concorrência e Estabilidade - QuadraAberta

Esta suíte garante que o servidor suporte múltiplos usuários simultâneos sem degradação de latência, erros `5xx`, vazamento de conexões ou falhas de concorrência (*double booking*).

## 1. Testes Automáticos de Concorrência e Estabilidade (JUnit / CI)

Localização: `src/test/java/com/quadraaberta/api/ConcurrencyStabilityIntegrationTest.java`

Valida automaticamente:
- **Lock Pessimista (`POST /api/reservas`)**: 12 usuários tentando reservar exatamente a mesma quadra e horário ao mesmo tempo (apenas 1 retorna `201`, 11 retornam `409`, zero `5xx`).
- **Rajada de Leituras (`GET /api/quadras`, `GET /api/partidas`)**: 30 threads simultâneas sem erros.
- **Autenticação Concorrente (`POST /api/auth/login` + `GET /api/reservas/minhas`)**: 10 logins simultâneos com BCrypt e validação de JWT.

Como rodar:
```powershell
.\mvnw.cmd test
```

## 2. Teste de Carga Progressiva — Descobrir Quantos Usuários o Servidor Aguenta

Localização: `tests/load/load_test.py`

Sobe a carga em estágios (ex.: `10 -> 25 -> 50 -> 100 -> 150` usuários simultâneos), mede **RPS**, **P50/P95/P99** e **taxa de erro**, e aponta exatamente em quantos VUs o servidor começa a degradar.

### Pré-requisito
Suba o servidor (local via `.\mvnw.cmd spring-boot:run` na porta `8080`, ou via Docker `docker compose -f docker-compose.homeserver.yml up -d` na porta `8088`).

### Comandos
```powershell
# Cenário realista misto (leitura pública + leitura autenticada + login + reservas)
python tests/load/load_test.py --url http://localhost:8080 --stages 10,25,50,100,150 --duration 15

# Testando no ambiente Docker/Homeserver (porta 8088) e salvando relatório JSON
python tests/load/load_test.py --url http://localhost:8088 --stages 10,25,50,100,150,200 --duration 20 --report load-report.json

# Estressar apenas Login (CPU / BCrypt)
python tests/load/load_test.py --url http://localhost:8080 --scenario auth --stages 10,25,50

# Estressar apenas Leitura Pública
python tests/load/load_test.py --url http://localhost:8080 --scenario read --stages 50,100,200,300
```

### Alternativa com k6
Se você tiver o `k6` instalado (ou via Docker):
```powershell
k6 run -e BASE_URL=http://localhost:8080 tests/load/k6_load_test.js
```
