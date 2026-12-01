package com.quadraaberta.api;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.quadraaberta.api.dto.CadastroUsuarioRequestDTO;
import com.quadraaberta.api.dto.LoginRequestDTO;
import com.quadraaberta.api.dto.ReservaRequestDTO;
import com.quadraaberta.api.entity.Quadra;
import com.quadraaberta.api.entity.enums.Role;
import com.quadraaberta.api.entity.enums.StatusQuadra;
import com.quadraaberta.api.entity.enums.TipoPiso;
import com.quadraaberta.api.entity.enums.TipoReserva;
import com.quadraaberta.api.repository.QuadraRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.ActiveProfiles;

import java.math.BigDecimal;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
class ConcurrencyStabilityIntegrationTest {

    @LocalServerPort
    private int port;

    @Autowired
    private QuadraRepository quadraRepository;

    private final ObjectMapper objectMapper = new ObjectMapper().findAndRegisterModules();
    private HttpClient httpClient;
    private Long quadraIdDisponivel;

    @BeforeEach
    void setUp() {
        httpClient = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(10))
                .build();

        quadraIdDisponivel = quadraRepository.findAll().stream()
                .filter(q -> q.getStatus() == StatusQuadra.DISPONIVEL)
                .map(Quadra::getId)
                .findFirst()
                .orElseGet(() -> {
                    Quadra nova = Quadra.builder()
                            .nome("Quadra Teste Carga")
                            .bairro("Centro")
                            .logradouro("Rua Principal, 100")
                            .tipoPiso(TipoPiso.CIMENTO)
                            .possuiIluminacao(true)
                            .latitude(new BigDecimal("-19.4658000"))
                            .longitude(new BigDecimal("-44.2467000"))
                            .modalidades("FUTSAL,BASQUETE")
                            .status(StatusQuadra.DISPONIVEL)
                            .build();
                    return quadraRepository.save(nova).getId();
                });
    }

    private String baseUrl(String path) {
        return "http://localhost:" + port + path;
    }

    private String cadastrarELogar(String sufixo) throws Exception {
        String email = "carga." + sufixo + "@quadraaberta.test";
        String cpf = String.format("%011d", Math.abs(sufixo.hashCode()) % 100_000_000_000L);
        // Garante CPF único mesmo em execuções paralelas
        if (sufixo.matches("\\d+")) {
            cpf = String.format("%011d", Long.parseLong(sufixo));
        }

        CadastroUsuarioRequestDTO cadastro = new CadastroUsuarioRequestDTO(
                "Usuario Carga " + sufixo,
                email,
                "31999990000",
                cpf,
                "senhaForte123",
                Role.ROLE_COMUNIDADE
        );

        HttpRequest regReq = HttpRequest.newBuilder()
                .uri(URI.create(baseUrl("/api/auth/cadastrar")))
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(objectMapper.writeValueAsString(cadastro)))
                .build();
        HttpResponse<String> regResp = httpClient.send(regReq, HttpResponse.BodyHandlers.ofString());
        assertTrue(regResp.statusCode() == 201 || regResp.statusCode() == 400,
                "Cadastro inesperado: " + regResp.statusCode() + " - " + regResp.body());

        LoginRequestDTO login = new LoginRequestDTO(email, "senhaForte123");
        HttpRequest loginReq = HttpRequest.newBuilder()
                .uri(URI.create(baseUrl("/api/auth/login")))
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(objectMapper.writeValueAsString(login)))
                .build();
        HttpResponse<String> loginResp = httpClient.send(loginReq, HttpResponse.BodyHandlers.ofString());
        assertEquals(200, loginResp.statusCode(), "Falha no login: " + loginResp.body());

        JsonNode json = objectMapper.readTree(loginResp.body());
        return json.get("token").asText();
    }

    @Test
    @DisplayName("Estabilidade: Lock pessimista deve impedir double-booking em 12 reservas simultâneas no mesmo horário")
    void deveGarantirConsistenciaEmReservasSimultaneasNoMesmoHorario() throws Exception {
        int threads = 12;
        long seed = System.currentTimeMillis() % 1_000_000L;
        List<String> tokens = new ArrayList<>();
        for (int i = 0; i < threads; i++) {
            tokens.add(cadastrarELogar(String.valueOf(seed * 100 + i)));
        }

        LocalDateTime inicio = LocalDateTime.now().plusDays(15).withMinute(0).withSecond(0).withNano(0);
        LocalDateTime fim = inicio.plusHours(1);
        ReservaRequestDTO reservaDTO = new ReservaRequestDTO(quadraIdDisponivel, inicio, fim, TipoReserva.PARTIDA_AVULSA);
        String payload = objectMapper.writeValueAsString(reservaDTO);

        ExecutorService pool = Executors.newFixedThreadPool(threads);
        CountDownLatch ready = new CountDownLatch(threads);
        CountDownLatch start = new CountDownLatch(1);

        AtomicInteger criados = new AtomicInteger(0);
        AtomicInteger conflitos = new AtomicInteger(0);
        AtomicInteger outros = new AtomicInteger(0);

        List<Future<?>> futures = new ArrayList<>();
        for (String token : tokens) {
            futures.add(pool.submit(() -> {
                ready.countDown();
                start.await();
                HttpRequest req = HttpRequest.newBuilder()
                        .uri(URI.create(baseUrl("/api/reservas")))
                        .header("Content-Type", "application/json")
                        .header("Authorization", "Bearer " + token)
                        .POST(HttpRequest.BodyPublishers.ofString(payload))
                        .build();
                HttpResponse<String> resp = httpClient.send(req, HttpResponse.BodyHandlers.ofString());
                if (resp.statusCode() == 201) {
                    criados.incrementAndGet();
                } else if (resp.statusCode() == 409) {
                    conflitos.incrementAndGet();
                } else {
                    outros.incrementAndGet();
                }
                return null;
            }));
        }

        assertTrue(ready.await(15, TimeUnit.SECONDS));
        start.countDown();

        for (Future<?> f : futures) {
            f.get(30, TimeUnit.SECONDS);
        }
        pool.shutdown();

        assertEquals(1, criados.get(), "Apenas 1 reserva deveria ser criada para o mesmo horário");
        assertEquals(threads - 1, conflitos.get(), "Todas as demais tentativas deveriam retornar 409 Conflict");
        assertEquals(0, outros.get(), "Não deve haver erros 5xx ou status inesperados");
    }

    @Test
    @DisplayName("Estabilidade: Rajada de 60 leituras públicas simultâneas sem erros 5xx")
    void deveSuportarRajadaDeLeiturasSimultaneasSemErros() throws Exception {
        int threads = 30;
        int requestsPerThread = 2;
        ExecutorService pool = Executors.newFixedThreadPool(threads);
        CountDownLatch start = new CountDownLatch(1);
        AtomicInteger falhas = new AtomicInteger(0);

        List<Future<?>> futures = new ArrayList<>();
        for (int i = 0; i < threads; i++) {
            final int idx = i;
            futures.add(pool.submit(() -> {
                start.await();
                for (int j = 0; j < requestsPerThread; j++) {
                    String path = (idx + j) % 2 == 0 ? "/api/quadras" : "/api/partidas";
                    HttpRequest req = HttpRequest.newBuilder()
                            .uri(URI.create(baseUrl(path)))
                            .GET()
                            .build();
                    HttpResponse<String> resp = httpClient.send(req, HttpResponse.BodyHandlers.ofString());
                    if (resp.statusCode() != 200) {
                        falhas.incrementAndGet();
                    }
                }
                return null;
            }));
        }

        start.countDown();
        for (Future<?> f : futures) {
            f.get(30, TimeUnit.SECONDS);
        }
        pool.shutdown();

        assertEquals(0, falhas.get(), "Nenhuma leitura simultânea deveria falhar");
    }

    @Test
    @DisplayName("Estabilidade: 10 logins simultâneos e consultas autenticadas com JWT")
    void deveSuportarLoginsSimultaneosComJwtValido() throws Exception {
        int threads = 10;
        long seed = (System.currentTimeMillis() % 1_000_000L) + 500_000L;
        List<String> emails = new ArrayList<>();
        for (int i = 0; i < threads; i++) {
            String sufixo = String.valueOf(seed * 100 + i);
            cadastrarELogar(sufixo);
            emails.add("carga." + sufixo + "@quadraaberta.test");
        }

        ExecutorService pool = Executors.newFixedThreadPool(threads);
        CountDownLatch start = new CountDownLatch(1);
        AtomicInteger falhas = new AtomicInteger(0);

        List<Future<?>> futures = new ArrayList<>();
        for (String email : emails) {
            futures.add(pool.submit(() -> {
                start.await();
                LoginRequestDTO login = new LoginRequestDTO(email, "senhaForte123");
                HttpRequest loginReq = HttpRequest.newBuilder()
                        .uri(URI.create(baseUrl("/api/auth/login")))
                        .header("Content-Type", "application/json")
                        .POST(HttpRequest.BodyPublishers.ofString(objectMapper.writeValueAsString(login)))
                        .build();
                HttpResponse<String> loginResp = httpClient.send(loginReq, HttpResponse.BodyHandlers.ofString());
                if (loginResp.statusCode() != 200) {
                    falhas.incrementAndGet();
                    return null;
                }
                String token = objectMapper.readTree(loginResp.body()).get("token").asText();

                HttpRequest meReq = HttpRequest.newBuilder()
                        .uri(URI.create(baseUrl("/api/reservas/minhas")))
                        .header("Authorization", "Bearer " + token)
                        .GET()
                        .build();
                HttpResponse<String> meResp = httpClient.send(meReq, HttpResponse.BodyHandlers.ofString());
                if (meResp.statusCode() != 200) {
                    falhas.incrementAndGet();
                }
                return null;
            }));
        }

        start.countDown();
        for (Future<?> f : futures) {
            f.get(30, TimeUnit.SECONDS);
        }
        pool.shutdown();

        assertEquals(0, falhas.get(), "Todos os logins e chamadas autenticadas simultâneas devem retornar 200");
    }
}
