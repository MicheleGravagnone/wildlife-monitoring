import { randomUUID } from 'node:crypto';
import { useTestApp, bearer, INGESTION_TOKEN } from '../support/test-app.js';

const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00]);

describe('Capture HTTP API', () => {
  const api = useTestApp();

  async function upload(
    fields: Record<string, string> = {},
    image: Buffer | null = jpeg,
  ) {
    const deployment = await api.createDeployment();
    const metadata = {
      eventId: randomUUID(),
      deploymentId: deployment.id,
      capturedAt: '2026-11-02T08:00:00.000Z',
      ...fields,
    };
    const send = () => {
      const request = api
        .http()
        .post('/api/v1/captures')
        .set('Authorization', bearer(INGESTION_TOKEN))
        .field(metadata);
      return image ? request.attach('image', image, 'capture.jpg') : request;
    };
    return { metadata, send };
  }

  it('accepts a capture and its retry', async () => {
    const { metadata, send } = await upload();
    const body = { eventId: metadata.eventId, status: 'QUEUED' };

    await send().expect(202, body);
    await send().expect(202, body);
  });

  it('links a later detection to its capture', async () => {
    const { metadata, send } = await upload();
    await send().expect(202);

    const { body } = await api
      .http()
      .post('/api/v1/detections')
      .set('Authorization', bearer(INGESTION_TOKEN))
      .send({
        ...metadata,
        classificationStatus: 'NO_ANIMAL',
        speciesLabel: null,
        confidence: null,
        modelVersion: 'test-v1',
        classifiedAt: metadata.capturedAt,
      })
      .expect(201);

    expect(body.captureId).toEqual(expect.any(String));
  });

  it.each([
    ['a missing image', {}, null, 400],
    ['a file that is not a JPEG', {}, Buffer.from('plain text'), 400],
    ['an unknown field', { extra: 'x' }, jpeg, 400],
    ['an oversized image', {}, Buffer.alloc(5 * 1024 * 1024 + 1, 0xff), 413],
    [
      'a time before installation',
      { capturedAt: '2000-01-01T00:00:00Z' },
      jpeg,
      422,
    ],
  ])('rejects %s', async (_name, fields, image, status) => {
    const { send } = await upload(fields, image);
    await send().expect(status);
  });

  it('rejects a second file', async () => {
    const { send } = await upload();
    const response = await send()
      .attach('image', jpeg, 'second.jpg')
      .expect(400);
    expect(response.body.message).toContain('Too many files');
  });
});
