import http from 'k6/http';
import { check, sleep } from 'k6';

// Uso:
//   k6 run -e BASE_URL=http://localhost:8080 tests/load/k6_load_test.js
// Ou via Docker:
//   docker run --rm -i --network host grafana/k6 run - < tests/load/k6_load_test.js

const BASE_URL = __ENV.BASE_URL || 'http://localhost:8080';

export const options = {
  stages: [
    { duration: '15s', target: 25 },   // Aquecimento
    { duration: '30s', target: 50 },   // Carga moderada
    { duration: '30s', target: 100 },  // Carga alta
    { duration: '30s', target: 150 },  // Pico
    { duration: '15s', target: 0 },    // Ramp-down
  ],
  thresholds: {
    http_req_failed: ['rate<0.01'],     // Menos de 1% de falhas
    http_req_duration: ['p(95)<1000'],  // 95% das requisições abaixo de 1s
  },
};

export default function () {
  const resQuadras = http.get(`${BASE_URL}/api/quadras`);
  check(resQuadras, { 'GET /api/quadras 200': (r) => r.status === 200 });

  const resPartidas = http.get(`${BASE_URL}/api/partidas`);
  check(resPartidas, { 'GET /api/partidas 200': (r) => r.status === 200 });

  sleep(0.2);
}
