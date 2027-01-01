import { randomUUID } from 'node:crypto';
import { type INestApplication, type Type } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../../src/app.module.js';
import { hashPassword } from '../../src/auth/password.js';
import { configureApp } from '../../src/app.setup.js';
import { PrismaService } from '../../src/prisma/prisma.service.js';
import { sensorInput, deploymentInput, detectionInput } from './fixtures.js';
import type { CreateDetectionDto } from '../../src/detections/dto/create-detection.dto.js';
import { RabbitmqService } from '../../src/rabbitmq/rabbitmq.service.js';
import { StorageService } from '../../src/storage/storage.service.js';

export const PROVISIONING_TOKEN = 'e2e-provisioning-token';
export const INGESTION_TOKEN = 'e2e-ingestion-token';

export const bearer = (token: string) => `Bearer ${token}`;

export const TEST_PASSWORD = 'correct horse battery';

export function useTestApp() {
  let app: INestApplication;
  let prisma: PrismaService;
  const deviceIds: string[] = [];
  const userIds: string[] = [];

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
      .useValue({
        publishCapture: vi.fn(),
        consume: vi.fn(),
        isConnected: vi.fn(() => true),
      })
      .overrideProvider(StorageService)
      .useValue({
        uploadImage: vi.fn(),
        checkAccess: vi.fn(async () => {}),
        getTotalBytes: vi.fn(async () => 2048),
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
      // Sessions go with their users (onDelete: Cascade)
      if (prisma && userIds.length) {
        await prisma.user.deleteMany({ where: { id: { in: userIds } } });
      }
      if (prisma && deviceIds.length) {
        await prisma.$transaction([
          prisma.heartbeat.deleteMany({
            where: { sensor: { deviceId: { in: deviceIds } } },
          }),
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
      userIds.length = 0;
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

  async function createDetection(overrides: Partial<CreateDetectionDto> = {}) {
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

  /** A staff user, returned as the API shows it */
  async function createUser() {
    const user = await prisma.user.create({
      data: {
        name: 'Ada',
        surname: 'Nowak',
        email: `e2e-${randomUUID()}@example.com`,
        emailVerified: true,
        role: 'DEVELOPER',
        passwordHash: await hashPassword(TEST_PASSWORD),
      },
    });
    userIds.push(user.id);
    const {
      passwordHash: _hash,
      emailVerified: _verified,
      ...publicUser
    } = user;
    return publicUser;
  }

  const login = (email: string, password = TEST_PASSWORD) =>
    request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password });

  /** Signs in a new user. Login allows 5 calls per test */
  async function createSession() {
    const user = await createUser();
    const response = await login(user.email).expect(200);
    const setCookie = response.headers['set-cookie']![0]!;
    return { user, response, setCookie, cookie: setCookie.split(';')[0]! };
  }

  /** Starts a real server, for responses that never end */
  async function listen() {
    await app.listen(0, '127.0.0.1');
    return app.getUrl();
  }

  return {
    listen,
    createUser,
    login,
    createSession,
    get: <T>(provider: Type<T>): T => app.get(provider),
    http: () => request(app.getHttpServer()),
    newSensorInput,
    createSensor,
    createDeployment,
    createDetection,
  };
}
