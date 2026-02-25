import { Backend } from './types';
import http from 'http';
import { log } from './logger';

export class HealthChecker {
  private _timeout: NodeJS.Timeout | null = null;
  private _backends: Backend[];
  private _interval: number;

  constructor(_backends: Backend[], _interval: number = 5000) {
    this._backends = _backends;
    this._interval = _interval;
  }

  public start() {
    this._timeout = setInterval(() => {
      this._backends.forEach((backend) => {
        http
          .get(`http://${backend.host}:${backend.port}/health`, (res) => {
            res.resume(); // drain response to free the socket
            if (res.statusCode === 200) {
              backend.healthy = true;
            }
          })
          .on('error', (err) => {
            backend.healthy = false;
            log('ERROR', `Health check failed for ${backend.host}:${backend.port}: ${err.message}`);
          });
      });
    }, this._interval);
  }

  public stop() {
    if (!this._timeout) {
      return;
    }

    clearInterval(this._timeout);
  }
}
