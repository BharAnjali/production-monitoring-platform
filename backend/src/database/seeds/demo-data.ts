import {
  Service,
  ServiceEnvironment as Env,
} from '../../services/service.entity.js';

/**
 * Real, public endpoints made for testing, so the monitor has live targets
 * with predictable behaviour: OK, slow, failing, paused. Shared by the local
 * dev seed and the hosted demo seed. Health stays UNKNOWN until real checks run.
 */
export const SEED_SERVICES: Array<
  Pick<
    Service,
    'name' | 'description' | 'environment' | 'url' | 'monitoringEnabled'
  >
> = [
  {
    name: 'public-website',
    description: 'Marketing site front page',
    environment: Env.Production,
    url: 'https://example.com/',
    monitoringEnabled: true,
  },
  {
    name: 'connectivity-probe',
    description: 'Returns 204 when outbound internet works',
    environment: Env.Production,
    url: 'https://www.google.com/generate_204',
    monitoringEnabled: true,
  },
  {
    name: 'echo-ok',
    description: 'Always answers 200',
    environment: Env.Staging,
    url: 'https://httpbin.org/status/200',
    monitoringEnabled: true,
  },
  {
    name: 'echo-slow',
    description: 'Answers after 3 seconds: expect DEGRADED',
    environment: Env.Staging,
    url: 'https://httpbin.org/delay/3',
    monitoringEnabled: true,
  },
  {
    name: 'echo-failing',
    description: 'Always answers 503: expect an incident',
    environment: Env.Development,
    url: 'https://httpbin.org/status/503',
    monitoringEnabled: true,
  },
  {
    name: 'edge-trace',
    description: 'Paused example',
    environment: Env.Development,
    url: 'https://www.cloudflare.com/cdn-cgi/trace',
    monitoringEnabled: false,
  },
];
