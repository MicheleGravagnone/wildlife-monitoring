import { applyDecorators, UseGuards } from '@nestjs/common';
import { ApiCookieAuth } from '@nestjs/swagger';
import { SessionGuard } from './session.guard.js';

/** Requires a signed-in user, read from the wm_session cookie. */
export const RequireSession = () =>
  applyDecorators(
    UseGuards(SessionGuard),
    // Names the Swagger security scheme that main.ts registers.
    ApiCookieAuth('sessionCookie'),
  );
