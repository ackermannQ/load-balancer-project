/**
 * Core types for the load balancer
 */

export interface Backend {
  host: string;
  port: number;
  healthy: boolean;
}

export interface LoadBalancerConfig {
  backends: Backend[];
  port: number;
  healthCheckInterval?: number; // ms
  requestTimeout?: number; // ms
}
