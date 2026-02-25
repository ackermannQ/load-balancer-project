import http from 'http';
import autocannon from 'autocannon';
import { LoadBalancer } from '../src/core/LoadBalancer';

// --- Helpers ---

function createTestBackend(port: number, delay: number = 0): http.Server {
  return http.createServer((req, res) => {
    if (req.url === '/health') {
      res.writeHead(200);
      res.end('OK');
      return;
    }

    const respond = () => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ backend: port }));
    };

    if (delay > 0) {
      setTimeout(respond, delay);
    } else {
      respond();
    }
  });
}

function listen(server: http.Server, port: number): Promise<void> {
  return new Promise((resolve) => server.listen(port, () => resolve()));
}

function close(server: http.Server): Promise<void> {
  return new Promise((resolve) => server.close(() => resolve()));
}

function runAutocannon(opts: autocannon.Options): Promise<autocannon.Result> {
  return new Promise((resolve, reject) => {
    autocannon(opts, (err: Error | null, result: autocannon.Result) => {
      if (err) reject(err);
      else resolve(result);
    });
  });
}

function printResult(label: string, result: autocannon.Result) {
  console.log(`\n${'='.repeat(60)}`);
  console.log(`  ${label}`);
  console.log(`${'='.repeat(60)}`);
  console.log(`  Requests/sec:  avg ${result.requests.average}  total ${result.requests.total}`);
  console.log(`  Latency (ms):  p50 ${result.latency.p50}  p99 ${result.latency.p99}  avg ${result.latency.average}`);
  console.log(`  Throughput:    avg ${(result.throughput.average / 1024).toFixed(1)} KB/s`);
  console.log(`  Errors:        ${result.errors}`);
  console.log(`  Timeouts:      ${result.timeouts}`);
  console.log(`  Non-2xx:       ${result.non2xx}`);
}

// --- Tests ---

const BACKEND_PORTS = [7801, 7802, 7803];
const LB_PORT = 7800;
const DURATION = 10; // seconds
const CONNECTIONS = 10;

async function main() {
  const backends: http.Server[] = [];

  // Start backends
  for (const port of BACKEND_PORTS) {
    const server = createTestBackend(port);
    await listen(server, port);
    backends.push(server);
  }

  // --- Test 1: Direct backend (baseline) ---
  const directResult = await runAutocannon({
    url: `http://localhost:${BACKEND_PORTS[0]}`,
    connections: CONNECTIONS,
    duration: DURATION,
  });
  printResult('Direct backend (baseline)', directResult);

  // --- Test 2: Through load balancer (3 healthy backends) ---
  const lb = new LoadBalancer({
    port: LB_PORT,
    backends: BACKEND_PORTS.map((p) => ({ host: 'localhost', port: p, healthy: true })),
    healthCheckInterval: 2000,
    requestTimeout: 2000,
  });
  await lb.start();

  const lbResult = await runAutocannon({
    url: `http://localhost:${LB_PORT}`,
    connections: CONNECTIONS,
    duration: DURATION,
  });
  printResult('Through LB (3 healthy backends)', lbResult);

  // --- Test 3: Kill one backend during load ---
  // Restart the killed backend first from test awareness
  await close(backends[0]);
  backends[0] = createTestBackend(BACKEND_PORTS[0]);
  await listen(backends[0], BACKEND_PORTS[0]);

  // Schedule kill mid-test
  const killTimer = setTimeout(async () => {
    console.log('\n  [!] Killing backend 7801 mid-test...');
    await close(backends[0]);
  }, (DURATION / 2) * 1000);

  const failoverResult = await runAutocannon({
    url: `http://localhost:${LB_PORT}`,
    connections: CONNECTIONS,
    duration: DURATION,
  });
  clearTimeout(killTimer);
  printResult('Through LB (1 backend killed mid-test)', failoverResult);

  // --- Test 4: Slow backend (500ms delay) ---
  // Restart all backends, one slow
  for (const s of backends) {
    try { await close(s); } catch { /* already closed */ }
  }
  backends.length = 0;

  backends.push(createTestBackend(BACKEND_PORTS[0], 500)); // slow
  backends.push(createTestBackend(BACKEND_PORTS[1]));
  backends.push(createTestBackend(BACKEND_PORTS[2]));
  for (let i = 0; i < backends.length; i++) {
    await listen(backends[i], BACKEND_PORTS[i]);
  }

  // Reset backend health
  await lb.stop();
  const lb2 = new LoadBalancer({
    port: LB_PORT,
    backends: BACKEND_PORTS.map((p) => ({ host: 'localhost', port: p, healthy: true })),
    healthCheckInterval: 2000,
    requestTimeout: 2000,
  });
  await lb2.start();

  const slowResult = await runAutocannon({
    url: `http://localhost:${LB_PORT}`,
    connections: CONNECTIONS,
    duration: DURATION,
  });
  printResult('Through LB (1 slow backend, 500ms delay)', slowResult);

  // --- Test 5: High concurrency (100 connections) ---
  const highConcResult = await runAutocannon({
    url: `http://localhost:${LB_PORT}`,
    connections: 100,
    duration: DURATION,
  });
  printResult('Through LB (100 concurrent connections)', highConcResult);

  // --- Cleanup ---
  await lb2.stop();
  for (const s of backends) {
    try { await close(s); } catch { /* ignore */ }
  }

  // --- Summary ---
  console.log(`\n${'='.repeat(60)}`);
  console.log('  SUMMARY');
  console.log(`${'='.repeat(60)}`);
  const overhead = ((directResult.requests.average - lbResult.requests.average) / directResult.requests.average * 100).toFixed(1);
  console.log(`  LB overhead: ${overhead}% fewer req/s vs direct`);
  console.log(`  Latency increase: +${(lbResult.latency.p50 - directResult.latency.p50)}ms p50, +${(lbResult.latency.p99 - directResult.latency.p99)}ms p99`);
  console.log(`  Failover errors: ${failoverResult.errors} errors, ${failoverResult.non2xx} non-2xx`);
  console.log(`  Slow backend timeouts: ${slowResult.timeouts}`);
  console.log(`  High concurrency (100 conn): ${highConcResult.requests.average} req/s, p99 ${highConcResult.latency.p99}ms`);
  console.log('');
}

main().catch(console.error);
