import http from 'http';
import { Backend, LoadBalancerConfig } from './types';
import { HealthChecker } from './HealthChecker';
import { log } from './logger';

export class LoadBalancer {
  private _backends: Backend[];
  private _currentBackendIndex: number;
  private _requestTimeout: number;
  private _port: number;

  private _healthChecker: HealthChecker;
  private _server: http.Server;
  private _activeConnections: number = 0;

  constructor(_config: LoadBalancerConfig) {
    this._backends = _config.backends;
    this._requestTimeout = _config.requestTimeout || 2000;
    this._currentBackendIndex = 0;
    this._port = _config.port;

    this._healthChecker = new HealthChecker(_config.backends, _config.healthCheckInterval || 5000);

    this._server = http.createServer((req, res) => {
      this._activeConnections++;
      const startTime = Date.now();
      const idx = this._currentBackendIndex;
      const backendsToTry = [...this._backends.slice(idx), ...this._backends.slice(0, idx)].filter(
        (b) => b.healthy
      );
      this._currentBackendIndex = (this._currentBackendIndex + 1) % this._backends.length;

      this._tryNextBackend(backendsToTry, req, res, startTime);

      res.on('finish', () => {
        this._activeConnections--;
      });
    });
  }

  public start(): Promise<void> {
    return new Promise((resolve) => {
      this._server.listen(this._port, () => {
        log('INFO', `Load Balancer is running on port ${this._port}`);
        this._healthChecker.start();
        resolve();
      });
    });
  }

  public stop(): Promise<void> {
    return new Promise((resolve) => {
      this._healthChecker.stop();
      this._server.close(() => {
        log('INFO', 'Load Balancer is shutting down');
        resolve();
      });
    });
  }

  public get address() {
    return this._server.address();
  }

  private _tryNextBackend(
    backendsToTry: Backend[],
    req: http.IncomingMessage,
    res: http.ServerResponse,
    startTime: number
  ): void {
    const backend = backendsToTry.shift();

    if (!backend) {
      log('WARN', `${req.method} ${req.url} → 503 (no backends) ${Date.now() - startTime}ms`);
      res.writeHead(503, { 'Content-Type': 'text/plain' });
      res.end('No backends available');
      return;
    }

    let timeout: NodeJS.Timeout;
    const proxyReq = http.request(
      {
        host: backend.host,
        port: backend.port,
        path: req.url,
        method: req.method,
        headers: req.headers,
      },
      (backendRes) => {
        log(
          'INFO',
          `${req.method} ${req.url} → ${backend.host}:${backend.port} ${backendRes.statusCode} ${Date.now() - startTime}ms`
        );
        res.writeHead(backendRes.statusCode!, backendRes.headers);
        backendRes.pipe(res);
        clearTimeout(timeout);
      }
    );

    timeout = setTimeout(() => {
      proxyReq.destroy();
    }, this._requestTimeout);

    proxyReq.on('error', (err) => {
      log('ERROR', `Proxy error to ${backend.host}:${backend.port}: ${err.message}`);
      backend.healthy = false;
      clearTimeout(timeout);
      this._tryNextBackend(backendsToTry, req, res, startTime);
    });

    req.pipe(proxyReq);
  }
}
