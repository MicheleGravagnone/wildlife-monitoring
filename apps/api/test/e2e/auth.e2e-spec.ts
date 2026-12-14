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
