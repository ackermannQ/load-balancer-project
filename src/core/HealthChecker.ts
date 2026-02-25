import { Backend } from './types';
import http from 'http';
import { log } from './logger';

export class HealthChecker {
  private _timeout: NodeJS.Timeout | null = null;

  constructor(_backends: Backend[], _interval: number = 5000) {
    this.start(_backends, _interval);
  }

  private start(_backends: Backend[], _interval: number) {
    this._timeout = setInterval(() => {
      _backends.forEach((backend) => {
        http
          .get(`http://${backend.host}:${backend.port}/health`, (res) => {
            if (res.statusCode === 200) {
              backend.healthy = true;
            }
          })
          .on('error', (err) => {
            backend.healthy = false;
            log('ERROR', `Health check failed for ${backend.host}:${backend.port}: ${err.message}`);
          });
      });
    }, _interval);
  }

  public stop() {
    if (!this._timeout) {
      return;
    }

    clearInterval(this._timeout);
  }
}
