import { randomUUID } from 'node:crypto';
import { type INestApplication, type Type } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../../src/app.module.js';
import { configureApp } from '../../src/app.setup.js';
import { PrismaService } from '../../src/prisma/prisma.service.js';
import { sensorInput, deploymentInput, detectionInput } from './fixtures.js';
import { RabbitmqService } from '../../src/rabbitmq/rabbitmq.service.js';
import { StorageService } from '../../src/storage/storage.service.js';

export const PROVISIONING_TOKEN = 'e2e-provisioning-token';
export const INGESTION_TOKEN = 'e2e-ingestion-token';

export const bearer = (token: string) => `Bearer ${token}`;

export function useTestApp() {
  let app: INestApplication;
  let prisma: PrismaService;
  const deviceIds: string[] = [];

  beforeEach(async () => {
    const databaseUrl = process.env.TEST_DATABASE_URL;
    if (!databaseUrl)
      throw new Error(
        'TEST_DATABASE_URL must point to a separate, migrated test database',
      );
    vi.stubEnv('DATABASE_URL', databaseUrl);
    vi.stubEnv('PROVISIONING_TOKEN', PROVISIONING_TOKEN);
    vi.stubEnv('INGESTION_TOKEN', INGESTION_TOKEN);
    vi.stubEnv('COOKIE_SECURE', 'false');
    const module = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(RabbitmqService)
      .useValue({ publishCapture: vi.fn(), consume: vi.fn() })
      .overrideProvider(StorageService)
      .useValue({
        uploadImage: vi.fn(),
        getSignedImageUrl: vi.fn(async (imageKey: string) => ({
          url: `https://storage.test/${imageKey}`,
          expiresAt: '2026-11-02T08:15:00.000Z',
        })),
      })
      .compile();
    app = module.createNestApplication();
    prisma = module.get(PrismaService);
    configureApp(app);
    await app.init();
  });

  afterEach(async () => {
    try {
      if (prisma && deviceIds.length) {
        await prisma.$transaction([
          prisma.detection.deleteMany({
            where: { deployment: { sensor: { deviceId: { in: deviceIds } } } },
          }),
          prisma.capture.deleteMany({
            where: { deployment: { sensor: { deviceId: { in: deviceIds } } } },
          }),
          prisma.deployment.deleteMany({
            where: { sensor: { deviceId: { in: deviceIds } } },
          }),
          prisma.sensor.deleteMany({ where: { deviceId: { in: deviceIds } } }),
        ]);
      }
    } finally {
      deviceIds.length = 0;
      if (app) await app.close();
      vi.unstubAllEnvs();
    }
  });

  function newSensorInput() {
    const deviceId = `e2e-${randomUUID()}`;
    deviceIds.push(deviceId);
    return { ...sensorInput, deviceId };
  }

  async function createSensor() {
    return (
      await request(app.getHttpServer())
        .post('/api/v1/sensors')
        .set('Authorization', bearer(PROVISIONING_TOKEN))
        .send(newSensorInput())
        .expect(201)
    ).body;
  }

  async function createDeployment(sensorId?: string) {
    const id = sensorId ?? (await createSensor()).id;
    return (
      await request(app.getHttpServer())
        .post('/api/v1/deployments')
        .set('Authorization', bearer(PROVISIONING_TOKEN))
        .send({ ...deploymentInput, sensorId: id })
        .expect(201)
    ).body;
  }

  async function createDetection(overrides: { imageKey?: string } = {}) {
    const deployment = await createDeployment();
    return (
      await request(app.getHttpServer())
        .post('/api/v1/detections')
        .set('Authorization', bearer(INGESTION_TOKEN))
        .send({
          ...detectionInput,
          eventId: randomUUID(),
          deploymentId: deployment.id,
          ...overrides,
        })
        .expect(201)
    ).body;
  }

  return {
    get: <T>(provider: Type<T>): T => app.get(provider),
    http: () => request(app.getHttpServer()),
    newSensorInput,
    createSensor,
    createDeployment,
    createDetection,
  };
}
