import { LoadBalancer } from './core/LoadBalancer';
import { LoadBalancerConfig } from './core/types';
import { log } from './core/logger';

const config: LoadBalancerConfig = {
  port: 8080,
  backends: [
    { host: 'localhost', port: 3001, healthy: true },
    { host: 'localhost', port: 3002, healthy: true },
    { host: 'localhost', port: 3003, healthy: true },
  ],
  healthCheckInterval: 5000,
  requestTimeout: 2000,
};

const lb = new LoadBalancer(config);
lb.start();

async function shutdown() {
  log('INFO', 'Shutdown signal received, draining connections...');

  const forceExit = setTimeout(() => {
    log('WARN', 'Shutdown timed out after 10s, forcing exit');
    process.exit(1);
  }, 10_000);

  await lb.stop();
  clearTimeout(forceExit);
  process.exit(0);
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
