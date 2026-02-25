import http from 'http';
import { Backend, LoadBalancerConfig } from './types';
import { HealthChecker } from './HealthChecker';
import { log } from './logger';

export class LoadBalancer {
  private _backends: Backend[];
  private _currentBackendIndex: number;
  private _requestTimeout: number;

  private _healthChecker: HealthChecker;
  private _server: http.Server;
  private _activeConnections: number = 0;

  constructor(_config: LoadBalancerConfig) {
    this._healthChecker = new HealthChecker(_config.backends, _config.healthCheckInterval || 5000);
    this._backends = _config.backends;
    this._requestTimeout = _config.requestTimeout || 2000;
    this._currentBackendIndex = 0;

    this._server = http
      .createServer((req, res) => {
        this._activeConnections++;
        const idx = this._currentBackendIndex;
        const backendsToTry = [
          ...this._backends.slice(idx),
          ...this._backends.slice(0, idx),
        ].filter((b) => b.healthy);
        this._currentBackendIndex = (this._currentBackendIndex + 1) % this._backends.length;

        this._tryNextBackend(backendsToTry, req, res);

        res.on('finish', () => {
          this._activeConnections--;
        });
      })
      .listen(_config.port, () => {
        log('INFO', `Load Balancer is running on port ${_config.port}`);
      });

    process.on('SIGTERM', () => {
      this._shutdown();
    });

    process.on('SIGINT', () => {
      this._shutdown();
    });
  }

  private _tryNextBackend(
    backendsToTry: Backend[],
    req: http.IncomingMessage,
    res: http.ServerResponse
  ): void {
    const backend = backendsToTry.shift();

    if (!backend) {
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
      this._tryNextBackend(backendsToTry, req, res);
    });

    req.pipe(proxyReq);

    return;
  }

  private _shutdown() {
    this._server.close(() => {
      this._healthChecker.stop();
      log('INFO', 'Load Balancer is shutting down');
      process.exit(0);
    });

    setTimeout(() => {
      process.exit(1);
    }, 10000);
  }
}
