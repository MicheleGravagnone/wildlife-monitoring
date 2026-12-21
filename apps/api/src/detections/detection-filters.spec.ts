import { listDetectionQuerySchema } from './dto/list-detections-query.dto.js';
import {
  buildDetectionOrderBy,
  buildDetectionWhere,
} from './detection-filters.js';

const parse = (query: Record<string, unknown>) =>
  listDetectionQuerySchema.parse(query);

describe('buildDetectionWhere', () => {
  it('restricts visitors to identified detections', () => {
    expect(buildDetectionWhere(parse({}), false)).toStrictEqual({
      AND: [{ classificationStatus: 'IDENTIFIED' }],
    });
  });

  it('adds no condition for staff without filters', () => {
    expect(buildDetectionWhere(parse({}), true)).toStrictEqual({ AND: [] });
  });

  it('ignores staff-only parameters for visitors', () => {
    const dto = parse({
      classificationStatus: 'UNKNOWN',
      minConfidence: '0.5',
      deploymentId: '3f2b8c1e-5d4a-4e6f-9a1b-2c3d4e5f6a7b',
      sensorId: '3f2b8c1e-5d4a-4e6f-9a1b-2c3d4e5f6a7b',
    });
    expect(buildDetectionWhere(dto, false)).toStrictEqual({
      AND: [{ classificationStatus: 'IDENTIFIED' }],
    });
  });

  it('applies staff-only parameters for staff', () => {
    const dto = parse({
      classificationStatus: ['UNKNOWN', 'NO_ANIMAL'],
      minConfidence: '0.5',
    });
    expect(buildDetectionWhere(dto, true).AND).toStrictEqual([
      { classificationStatus: { in: ['UNKNOWN', 'NO_ANIMAL'] } },
      { confidence: { gte: 0.5 } },
    ]);
  });

  it('treats from as inclusive and to as exclusive', () => {
    const dto = parse({
      from: '2026-11-02T00:00:00.000Z',
      to: '2026-11-03T00:00:00.000Z',
    });
    expect(buildDetectionWhere(dto, true).AND).toContainEqual({
      capturedAt: {
        gte: new Date('2026-11-02T00:00:00.000Z'),
        lt: new Date('2026-11-03T00:00:00.000Z'),
      },
    });
  });

  it('filters species and park', () => {
    const dto = parse({ species: ['Red fox', 'Roe deer'], parkName: 'Test' });
    expect(buildDetectionWhere(dto, false).AND).toStrictEqual([
      { classificationStatus: 'IDENTIFIED' },
      { speciesLabel: { in: ['Red fox', 'Roe deer'] } },
      { deployment: { parkName: 'Test' } },
    ]);
  });

  it('searches only species labels for visitors', () => {
    const where = buildDetectionWhere(parse({ q: 'fox' }), false);
    expect(where.AND).toContainEqual({
      OR: [{ speciesLabel: { contains: 'fox', mode: 'insensitive' } }],
    });
  });

  it('also searches device ids for staff, and uuids only when whole', () => {
    const id = '3f2b8c1e-5d4a-4e6f-9a1b-2c3d4e5f6a7b';
    const text = buildDetectionWhere(parse({ q: 'esp' }), true).AND;
    expect(text).toContainEqual({
      OR: [
        { speciesLabel: { contains: 'esp', mode: 'insensitive' } },
        {
          deployment: {
            sensor: { deviceId: { contains: 'esp', mode: 'insensitive' } },
          },
        },
      ],
    });
    const uuid = buildDetectionWhere(parse({ q: id }), true).AND as {
      OR: unknown[];
    }[];
    expect(uuid[0].OR).toContainEqual({ id });
    expect(uuid[0].OR).toContainEqual({ eventId: id });
  });
});

describe('listDetectionQuerySchema', () => {
  it('accepts one value or many for repeatable parameters', () => {
    expect(parse({ species: 'fox' }).species).toStrictEqual(['fox']);
    expect(parse({ species: ['fox', 'deer'] }).species).toStrictEqual([
      'fox',
      'deer',
    ]);
  });

  it('rejects unknown parameters, bad enums and an inverted range', () => {
    expect(() => parse({ specis: 'fox' })).toThrow();
    expect(() => parse({ timeOfDay: 'noon' })).toThrow();
    expect(() => parse({ sort: 'random' })).toThrow();
    expect(() =>
      parse({ from: '2026-11-03T00:00:00Z', to: '2026-11-02T00:00:00Z' }),
    ).toThrow();
  });
});

describe('buildDetectionWhere with timeOfDay', () => {
  const span = {
    from: new Date('2026-06-21T00:00:00.000Z'),
    to: new Date('2026-06-22T00:00:00.000Z'),
  };

  it('turns the selection into capturedAt ranges', () => {
    const where = buildDetectionWhere(
      parse({ timeOfDay: 'dawn' }),
      false,
      span,
    );
    const or = (where.AND as { OR?: { capturedAt: object }[] }[]).find(
      (c) => c.OR,
    )!.OR!;
    expect(or).toHaveLength(1);
    expect(or[0].capturedAt).toStrictEqual({
      gte: expect.any(Date),
      lt: expect.any(Date),
    });
  });

  it('refuses to guess a span', () => {
    expect(() =>
      buildDetectionWhere(parse({ timeOfDay: 'day' }), false),
    ).toThrow();
  });
});

describe('buildDetectionOrderBy', () => {
  const newest = [{ capturedAt: 'desc' }, { id: 'desc' }];

  it('sorts newest first by default', () => {
    expect(buildDetectionOrderBy('newest', false)).toStrictEqual(newest);
  });

  it('sorts oldest first with a matching tie-break', () => {
    expect(buildDetectionOrderBy('oldest', true)).toStrictEqual([
      { capturedAt: 'asc' },
      { id: 'asc' },
    ]);
  });

  it('sorts species A to Z, then newest', () => {
    expect(buildDetectionOrderBy('species', false)).toStrictEqual([
      { speciesLabel: { sort: 'asc', nulls: 'last' } },
      ...newest,
    ]);
  });

  it('sorts confidence highest first with nulls last, for staff', () => {
    expect(buildDetectionOrderBy('confidence', true)).toStrictEqual([
      { confidence: { sort: 'desc', nulls: 'last' } },
      ...newest,
    ]);
  });

  it('falls back to newest when a visitor sorts by confidence', () => {
    expect(buildDetectionOrderBy('confidence', false)).toStrictEqual(newest);
  });
});
