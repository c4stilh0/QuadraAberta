# QuadraAberta

Plataforma comunitária distribuída para democratização do acesso, agendamento sem conflitos, matchmaking esportivo georreferenciado, divulgação de turmas sociais gratuitas e zeladoria participativa de quadras públicas em **Sete Lagoas – MG** e região.

Projeto desenvolvido para a **Atividade A3** do Centro Universitário UNA nas Unidades Curriculares:
- **Sistemas Distribuídos e Mobile**
- **Usabilidade, Desenvolvimento Web, Mobile e Jogos**

---

## Ambiente em Produção (Nuvem) e Links Rápidos

| Recurso / Artefato | Acesso / Localização |
|---|---|
| **Aplicação Web (Vercel)** | [https://quadra-aberta-ashen.vercel.app](https://quadra-aberta-ashen.vercel.app) |
| **API RESTful (Render)** | [https://quadraaberta.onrender.com](https://quadraaberta.onrender.com) |
| **Swagger UI / OpenAPI** | [https://quadraaberta.onrender.com/swagger-ui.html](https://quadraaberta.onrender.com/swagger-ui.html) (`/v3/api-docs`) |
| **Relatório Técnico (Sistemas Distribuídos)** | [docs/Relatorio_Tecnico_Sistemas_Distribuidos_QuadraAberta.docx](docs/Relatorio_Tecnico_Sistemas_Distribuidos_QuadraAberta.docx) |
| **Documentação de Produto e Usabilidade** | [docs/Documentacao_Projeto_QuadraAberta.docx](docs/Documentacao_Projeto_QuadraAberta.docx) |
| **Protótipo Interativo (Figma)** | [Abrir protótipo no Figma](https://www.figma.com/design/bcKV1pdAfx9vE6cjfu8Fr7/Agendamento-de-quadra--Community-?node-id=2-2&p=f) |
| **Banco em Arquivo (SQLite / Dump SQL)** | [database/quadra_aberta.sqlite](database/quadra_aberta.sqlite) · [database/quadra_aberta_dump.sql](database/quadra_aberta_dump.sql) |
| **Migrations Versionadas (Flyway)** | [src/main/resources/db/migration](src/main/resources/db/migration) (`V1` a `V7`) |
| **Testes de Concorrência e Carga** | `ConcurrencyStabilityIntegrationTest` · [tests/load/README.md](tests/load/README.md) |

> **Nota sobre Free Tier (Render):** o back-end entra em suspensão após ~15 minutos de inatividade; a primeira requisição após pausa leva cerca de 30–40 segundos para despertar o container.

---

## Impacto Social e ODS Relacionadas

- **ODS 3 – Saúde e Bem-Estar:** incentivar a prática regular de atividades físicas e esportivas na comunidade.
- **ODS 10 – Redução das Desigualdades:** ampliar o acesso gratuito ao esporte e ao lazer em bairros periféricos, conectando moradores e projetos sociais voluntários.
- **ODS 11 – Cidades e Comunidades Sustentáveis:** estimular a ocupação, a conservação e a manutenção colaborativa de espaços públicos esportivos.

---

## Arquitetura Distribuída e Stack Tecnológica

O sistema adota arquitetura **cliente-servidor desacoplada** com API RESTful **stateless** autenticada via **JWT**:

```text
[ Cliente Web SPA (Vercel) ]
  React 19 + Vite 8 + Tailwind CSS + Leaflet
                    │
         HTTPS / JSON + Bearer JWT
                    ▼
[ API RESTful Dockerizada (Render) ]
  Java 17 + Spring Boot 4.1.1 + Spring Security
   ├── Controller  (9 controllers REST / @Valid)
   ├── Service     (regras de negócio, lock pessimista, Haversine)
   ├── Repository  (9 interfaces Spring Data JPA)
   ├── Entity/DTO  (9 entidades relacionais + Jakarta Validation)
   └── Exception   (@RestControllerAdvice -> RFC ProblemDetail)
                    │
         JDBC + SSL (?sslmode=require)
                    ▼
[ Banco Relacional Serverless (Neon) ]
  PostgreSQL 16 + btree_gist + Flyway (V1–V7)
```

### Destaques Técnicos (Sistemas Distribuídos e Mobile)
- **Separação estrita de camadas:** controllers atuam apenas na camada HTTP, sem acesso direto a repositórios ou regras de negócio.
- **Modelagem relacional:** 9 entidades JPA (`Usuario`, `Quadra`, `TurmaSocial`, `Reserva`, `ChamadoZeladoria`, `PartidaMatch`, `ParticipantePartida`, `AvaliacaoUsuario`, `MensagemPartida`) com relacionamentos `@ManyToOne` e `@OneToMany`.
- **Validação e tratamento global de erros:** Jakarta Validation nos DTOs + [GlobalExceptionHandler.java](src/main/java/com/quadraaberta/api/exception/GlobalExceptionHandler.java) (`@RestControllerAdvice`) retornando `ProblemDetail` (`application/problem+json`).
- **Controle de concorrência (*Anti-Double Booking*):** combinação de **Lock Pessimista** (`findByIdWithLock`) no `ReservaService` com constraint temporal no PostgreSQL (`EXCLUDE USING gist` em `uk_reserva_sem_sobreposicao`).
- **Consumo assíncrono no cliente:** [frontend/src/api/client.js](frontend/src/api/client.js) gerencia requisições `fetch`, expiração JWT e parse de erros `ProblemDetail`, com estados visíveis de `loading`, sucesso e erro na UI.
- **Documentação ativa:** Springdoc OpenAPI / Swagger UI com esquema `bearerAuth`.

### Funcionalidades Implementadas
- **Mapa Interativo e Catálogo de Quadras:** visualização via **Leaflet** com ingestão automática de espaços esportivos de Sete Lagoas.
- **Matchmaking Esportivo Inteligente:** criação de partidas abertas, confirmação (*"Tô Dentro"*), cálculo em tempo real do **centróide geográfico** do grupo (preservando privacidade residencial) e sugestão das **3 melhores quadras públicas** pela **Fórmula de Haversine**.
- **Agendamento com Prevenção de Conflitos:** teto de 2h para partidas avulsas e limite antimonopólio de 2 reservas futuras ativas por morador.
- **Turmas Sociais e Voluntariado:** cadastro e consulta de atividades esportivas gratuitas vinculadas às quadras.
- **Zeladoria Participativa:** abertura de chamados de manutenção com upload de imagens e gestão de status por gestores.
- **Bate-papo da Partida, Perfil e Reputação:** chat interno na sala da partida, edição de perfil e avaliação pós-jogo entre participantes.

---

## Como Executar Localmente e Rodar Testes

### 1. Banco PostgreSQL + Back-end + Front-end
```bash
# Subir PostgreSQL local
docker compose up -d

# Rodar API Spring Boot (http://localhost:8080)
.\mvnw.cmd spring-boot:run

# Rodar Front-end React/Vite (http://localhost:5173)
cd frontend
npm install
npm run dev
```

### 2. Testes Automatizados e Carga
```bash
# Suíte JUnit/Spring Boot (19 testes incluindo concorrência com H2 em perfil test)
.\mvnw.cmd test

# Lint e build de produção do Front-end
cd frontend
npm run lint
npm run build

# Teste de carga progressiva contra a API (ex.: local ou produção)
python tests/load/load_test.py --url http://localhost:8080 --stages 10,25,50 --duration 15
```

*(Guias de deploy adicionais: [DEPLOY.md](DEPLOY.md) e [HOMESERVER_DEPLOY.md](HOMESERVER_DEPLOY.md).)*

---

## Equipe

| Integrante | RA |
|---|---|
| Alvaro Araújo Pereira Silva | `92311446` |
| Anna Beatriz Macedo da Costa | `92311072` |
| Bruno Canabrava Lima | `92311031` |
| Pedro Henrique Santos Lima | `92520438` |
| Vinícius Castilho de Souza e Silva | `92310728` |
| Wdson Gonçalves de Sousa | `92311017` |
