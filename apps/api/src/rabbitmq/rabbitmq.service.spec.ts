import { Test, TestingModule } from '@nestjs/testing';
import { RabbitmqService } from './rabbitmq.service.js';

describe('RabbitmqService', () => {
  let service: RabbitmqService;

  beforeEach(async () => {
    vi.stubEnv('RABBITMQ_URL', 'amqp://localhost:5672');
    const module: TestingModule = await Test.createTestingModule({
      providers: [RabbitmqService],
    }).compile();

    service = module.get<RabbitmqService>(RabbitmqService);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
