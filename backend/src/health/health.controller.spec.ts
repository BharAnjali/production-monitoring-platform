import { ServiceUnavailableException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { HealthController } from './health.controller.js';
import { HealthService } from './health.service.js';

describe('HealthController', () => {
  let controller: HealthController;
  const health = { checkDatabase: vi.fn() };

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [HealthController],
      providers: [{ provide: HealthService, useValue: health }],
    }).compile();
    controller = moduleRef.get(HealthController);
  });

  it('liveness always answers ok without touching the database', () => {
    expect(controller.live().status).toBe('ok');
    expect(health.checkDatabase).not.toHaveBeenCalled();
  });

  it('readiness answers ok when the database is up', async () => {
    health.checkDatabase.mockResolvedValue({ up: true, latencyMs: 2 });
    await expect(controller.ready()).resolves.toEqual({
      status: 'ok',
      database: { up: true, latencyMs: 2 },
    });
  });

  it('readiness answers 503 when the database is down', async () => {
    health.checkDatabase.mockResolvedValue({ up: false, latencyMs: 5 });
    await expect(controller.ready()).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });
});
