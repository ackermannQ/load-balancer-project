import { LoadBalancer } from './core/LoadBalancer';
import { LoadBalancerConfig } from './core/types';

const config: LoadBalancerConfig = {
  port: 8080,
  backends: [
    { host: 'localhost', port: 3001, healthy: true },
    { host: 'localhost', port: 3002, healthy: true },
    { host: 'localhost', port: 3003, healthy: true },
  ],
  healthCheckInterval: 5000,
  requestTimeout: 2000,
  maxRetries: 3,
};

new LoadBalancer(config);
