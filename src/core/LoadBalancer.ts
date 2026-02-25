import http from 'http';
import { Backend, LoadBalancerConfig } from './types';

export class LoadBalancer {
  private _backends: Backend[];
  private _currentBackendIndex: number;
  private _requestTimeout: number;

  constructor(_config: LoadBalancerConfig) {
    this._backends = _config.backends;
    this._requestTimeout = _config.requestTimeout || 2000;
    this._currentBackendIndex = 0;

    http
      .createServer((req, res) => {
        const idx = this._currentBackendIndex;
        const backendsToTry = [...this._backends.slice(idx), ...this._backends.slice(0, idx)];
        this._currentBackendIndex = (this._currentBackendIndex + 1) % this._backends.length;

        this._tryNextBackend(backendsToTry, req, res);
      })
      .listen(_config.port, () => {
        console.log(`Load Balancer is running on port ${_config.port}`);
      });
  }

  private _tryNextBackend(
    backendsToTry: Backend[],
    req: http.IncomingMessage,
    res: http.ServerResponse
  ): void {
    const backend = backendsToTry.shift();

    if (!backend) {
      res.writeHead(502, { 'Content-Type': 'text/plain' });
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
      console.error('Error proxying request to backend:', err);
      clearTimeout(timeout);
      this._tryNextBackend(backendsToTry, req, res);
    });

    req.pipe(proxyReq);

    return;
  }
}
