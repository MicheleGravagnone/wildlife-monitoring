import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { AuthService } from './auth.service.js';
import { readSessionToken } from './authenticated-request.js';
import { CurrentUser } from './current-user.decorator.js';
import { loginSchema, type LoginDto } from './dto/login.dto.js';
import { PerUserResponseInterceptor } from './per-user-response.interceptor.js';
import type { PublicUser } from './public-user.js';
import { RequireSession } from './require-session.decorator.js';
import {
  SESSION_COOKIE,
  SESSION_TTL_MS,
  sessionCookieOptions,
} from './session.js';

export const LOGIN_LIMIT = 5;
export const LOGIN_WINDOW_MS = 60_000;

@Controller('auth')
export class AuthController {
  // Read once, so an invalid COOKIE_SECURE fails at startup.
  private readonly cookieOptions = sessionCookieOptions();

  constructor(private readonly authService: AuthService) {}

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: LOGIN_LIMIT, ttl: LOGIN_WINDOW_MS } })
  async login(
    @Body({ schema: loginSchema }) dto: LoginDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<PublicUser> {
    const { token, user } = await this.authService.login(dto);
    response.cookie(SESSION_COOKIE, token, {
      ...this.cookieOptions,
      maxAge: SESSION_TTL_MS,
    });
    return user;
  }

  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    const token = readSessionToken(request);
    if (token) await this.authService.logout(token);
    response.clearCookie(SESSION_COOKIE, this.cookieOptions);
  }

  @Get('me')
  @RequireSession()
  @UseInterceptors(PerUserResponseInterceptor)
  me(@CurrentUser() user: PublicUser): PublicUser {
    return user;
  }
}
