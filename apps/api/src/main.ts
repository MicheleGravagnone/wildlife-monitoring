import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { API_PREFIX, configureApp } from './app.setup.js';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  configureApp(app);

  app.enableShutdownHooks();
  app.getHttpAdapter().getInstance().disable('x-powered-by');

  // The route map stays private in production
  if (process.env.NODE_ENV !== 'production') setupSwagger(app);

  await app.listen(process.env.PORT ?? 3000);
}

function setupSwagger(app: INestApplication): void {
  const config = new DocumentBuilder()
    .setTitle('Torb - Wildlife monitoring')
    .setDescription('Wildlife monitoring project for the city of Łódź')
    .setVersion('1.0')
    .addTag('wildlife')
    // One scheme per scope, so Swagger UI asks for each token separately
    .addBearerAuth(
      { type: 'http', scheme: 'bearer', bearerFormat: 'opaque' },
      'provisioning',
    )
    .addBearerAuth(
      { type: 'http', scheme: 'bearer', bearerFormat: 'opaque' },
      'ingestion',
    )
    .addCookieAuth('wm_session', undefined, 'sessionCookie')
    .build();
  const documentFactory = () => SwaggerModule.createDocument(app, config);
  SwaggerModule.setup(`${API_PREFIX}/docs`, app, documentFactory);
}

await bootstrap();
