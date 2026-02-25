import { describe, it, after, before } from 'node:test';
import assert from 'node:assert';
import http from 'http';
import { LoadBalancer } from '../src/core/LoadBalancer';
import { Backend, LoadBalancerConfig } from '../src/core/types';

// --- Helpers ---

function createTestBackend(port: number): http.Server {
  const server = http.createServer((req, res) => {
    if (req.url === '/health') {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end('OK');
      return;
    }

    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ backend: `Backend ${port}`, path: req.url }));
  });

  return server;
}

function listenBackend(server: http.Server, port: number): Promise<void> {
  return new Promise((resolve) => {
    server.listen(port, () => resolve());
  });
}

function closeServer(server: http.Server): Promise<void> {
  return new Promise((resolve) => {
    server.close(() => resolve());
  });
}

function makeRequest(port: number, path: string = '/'): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    http
      .get(`http://localhost:${port}${path}`, (res) => {
        let data = '';
        res.on('data', (chunk) => (data += chunk));
        res.on('end', () => resolve({ status: res.statusCode!, body: data }));
      })
      .on('error', (err) => reject(err));
  });
}

function createLB(port: number, backends: Backend[], healthCheckInterval: number = 5000): LoadBalancer {
  const config: LoadBalancerConfig = {
    port,
    backends,
    healthCheckInterval,
    requestTimeout: 2000,
  };
  return new LoadBalancer(config);
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// --- Tests ---

describe('Round-robin distribution', () => {
  const backendServers: http.Server[] = [];
  let lb: LoadBalancer;

  before(async () => {
    for (const port of [9101, 9102, 9103]) {
      const server = createTestBackend(port);
      await listenBackend(server, port);
      backendServers.push(server);
    }

    lb = createLB(9100, [
      { host: 'localhost', port: 9101, healthy: true },
      { host: 'localhost', port: 9102, healthy: true },
      { host: 'localhost', port: 9103, healthy: true },
    ]);
    await lb.start();
  });

  after(async () => {
    await lb.stop();
    for (const s of backendServers) await closeServer(s);
  });

  it('should distribute requests across all backends', async () => {
    const results: string[] = [];

    for (let i = 0; i < 6; i++) {
      const { body } = await makeRequest(9100, '/test');
      const parsed = JSON.parse(body);
      results.push(parsed.backend);
    }

    const counts: Record<string, number> = {};
    for (const r of results) {
      counts[r] = (counts[r] || 0) + 1;
    }

    assert.strictEqual(counts['Backend 9101'], 2, 'Backend 9101 should get 2 requests');
    assert.strictEqual(counts['Backend 9102'], 2, 'Backend 9102 should get 2 requests');
    assert.strictEqual(counts['Backend 9103'], 2, 'Backend 9103 should get 2 requests');
  });
});

describe('Failover', () => {
  const backendServers: http.Server[] = [];
  let lb: LoadBalancer;

  before(async () => {
    for (const port of [9201, 9202, 9203]) {
      const server = createTestBackend(port);
      await listenBackend(server, port);
      backendServers.push(server);
    }

    lb = createLB(9200, [
      { host: 'localhost', port: 9201, healthy: true },
      { host: 'localhost', port: 9202, healthy: true },
      { host: 'localhost', port: 9203, healthy: true },
    ]);
    await lb.start();
  });

  after(async () => {
    await lb.stop();
    for (const s of backendServers) await closeServer(s);
  });

  it('should redirect traffic when a backend goes down', async () => {
    // Kill the first backend
    await closeServer(backendServers[0]);

    const results: string[] = [];
    for (let i = 0; i < 6; i++) {
      const { status, body } = await makeRequest(9200, '/test');
      assert.strictEqual(status, 200);
      const parsed = JSON.parse(body);
      results.push(parsed.backend);
    }

    // Backend 9201 is down, so no requests should go there
    const has9201 = results.some((r) => r === 'Backend 9201');
    assert.strictEqual(has9201, false, 'Dead backend should not receive requests');
  });
});

describe('Health recovery', () => {
  let backend1: http.Server;
  let backend2: http.Server;
  let lb: LoadBalancer;

  before(async () => {
    backend1 = createTestBackend(9301);
    backend2 = createTestBackend(9302);
    await listenBackend(backend1, 9301);
    await listenBackend(backend2, 9302);

    lb = createLB(
      9300,
      [
        { host: 'localhost', port: 9301, healthy: true },
        { host: 'localhost', port: 9302, healthy: true },
      ],
      200 // fast health check interval for testing
    );
    await lb.start();
  });

  after(async () => {
    await lb.stop();
    await closeServer(backend1);
    await closeServer(backend2);
  });

  it('should recover a backend after it comes back up', async () => {
    // Kill backend 1
    await closeServer(backend1);

    // Send a request to trigger passive health check (marks 9301 as unhealthy)
    await makeRequest(9300, '/test');

    // Wait for health check cycle
    await wait(500);

    // Restart backend 1
    backend1 = createTestBackend(9301);
    await listenBackend(backend1, 9301);

    // Wait for health check to detect recovery
    await wait(500);

    // Now send requests - backend 9301 should be back in rotation
    const results: string[] = [];
    for (let i = 0; i < 6; i++) {
      const { body } = await makeRequest(9300, '/test');
      const parsed = JSON.parse(body);
      results.push(parsed.backend);
    }

    const has9301 = results.some((r) => r === 'Backend 9301');
    assert.strictEqual(has9301, true, 'Recovered backend should receive requests again');
  });
});

describe('All backends down - 503', () => {
  let lb: LoadBalancer;

  before(async () => {
    // No backends are started - ports 9401/9402 have nothing listening
    lb = createLB(9400, [
      { host: 'localhost', port: 9401, healthy: true },
      { host: 'localhost', port: 9402, healthy: true },
    ]);
    await lb.start();
  });

  after(async () => {
    await lb.stop();
  });

  it('should return 503 when no backends are available', async () => {
    const { status, body } = await makeRequest(9400, '/test');
    assert.strictEqual(status, 503);
    assert.strictEqual(body, 'No backends available');
  });
});

describe('Graceful shutdown', () => {
  let backend: http.Server;
  let lb: LoadBalancer;

  before(async () => {
    backend = createTestBackend(9501);
    await listenBackend(backend, 9501);

    lb = createLB(9500, [{ host: 'localhost', port: 9501, healthy: true }]);
    await lb.start();
  });

  after(async () => {
    await closeServer(backend);
  });

  it('should refuse connections after stop()', async () => {
    // Verify it works before stopping
    const { status } = await makeRequest(9500, '/test');
    assert.strictEqual(status, 200);

    // Stop the load balancer
    await lb.stop();

    // Now it should refuse connections (ECONNREFUSED) or reset them (ECONNRESET)
    await assert.rejects(() => makeRequest(9500, '/test'), (err: NodeJS.ErrnoException) => {
      assert.ok(
        err.code === 'ECONNREFUSED' || err.code === 'ECONNRESET',
        `Expected ECONNREFUSED or ECONNRESET, got ${err.code}`
      );
      return true;
    });
  });
});
