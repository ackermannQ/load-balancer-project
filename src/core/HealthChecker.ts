import { Backend } from './types';

export class HealthChecker {
  constructor(_backends: Backend[], _interval: number = 5000) {}
}
