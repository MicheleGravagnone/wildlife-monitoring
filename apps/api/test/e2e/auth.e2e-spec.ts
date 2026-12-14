import { PrismaService } from '../../src/prisma/prisma.service.js';
import { recordId } from '../support/fixtures.js';
import {
  useTestApp,
  bearer,
  INGESTION_TOKEN,
  PROVISIONING_TOKEN,
} from '../support/test-app.js';

describe('Service token authorization', () => {
  const api = useTestApp();

  const routes = [
    ['/api/v1/sensors', INGESTION_TOKEN],
    ['/api/v1/deployments', INGESTION_TOKEN],
    ['/api/v1/captures', PROVISIONING_TOKEN],
    ['/api/v1/detections', PROVISIONING_TOKEN],
  ] as const;

  const unauthorized = { statusCode: 401, message: 'Unauthorized' };

  it.each(routes)(
    'rejects POST %s without its token',
    async (path, otherScope) => {
      await api.http().post(path).send({}).expect(401, unauthorized);
      for (const header of [bearer('wrong'), bearer(otherScope)]) {
        await api
          .http()
          .post(path)
          .set('Authorization', header)
          .send({})
          .expect(401, unauthorized);
      }
    },
  );

  it('rejects a capture before reading the upload', async () => {
    const image = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00]);
    await api
      .http()
      .post('/api/v1/captures')
      .attach('image', image, 'first.jpg')
      .attach('image', image, 'second.jpg')
      .expect(401, unauthorized);
  });
});

const invalidCookie = 'wm_session=unknown';
const rejected = { statusCode: 401, message: 'Unauthorized' };

describe('Session authorization', () => {
  const api = useTestApp();

  async function expiredCookie() {
    const { user, cookie } = await api.createSession();
    await api.get(PrismaService).session.updateMany({
      where: { userId: user.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    return cookie;
  }

  it.each([
    '/api/v1/sensors',
    `/api/v1/sensors/${recordId}`,
    '/api/v1/deployments',
    `/api/v1/deployments/${recordId}`,
    `/api/v1/detections/${recordId}/image`,
  ])('rejects GET %s without a session', async (path) => {
    await api.http().get(path).expect(401, rejected);
    await api.http().get(path).set('Cookie', invalidCookie).expect(401);
    for (const token of [PROVISIONING_TOKEN, INGESTION_TOKEN]) {
      await api
        .http()
        .get(path)
        .set('Authorization', bearer(token))
        .expect(401, rejected);
    }
  });

  it.each([
    '/api/v1/sensors',
    '/api/v1/deployments',
    '/api/v1/captures',
    '/api/v1/detections',
  ])('rejects POST %s with only a staff session', async (path) => {
    const { cookie } = await api.createSession();

    await api
      .http()
      .post(path)
      .set('Cookie', cookie)
      .send({})
      .expect(401, rejected);
  });

  it('keeps detections readable without a valid session', async () => {
    const detection = await api.createDetection();
    const expired = await expiredCookie();

    for (const path of [
      '/api/v1/detections',
      `/api/v1/detections/${detection.id}`,
    ]) {
      await api.http().get(path).expect(200);
      for (const cookie of [invalidCookie, expired, 'wm_session=j:{}']) {
        await api.http().get(path).set('Cookie', cookie).expect(200);
      }
    }
  });
});
