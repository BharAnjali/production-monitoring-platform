import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { EnvironmentVariables } from '../config/env.validation.js';

/** Which accounts are public, read-only demo accounts (DEMO_READONLY_EMAILS). */
@Injectable()
export class DemoPolicy {
  private readonly emails: Set<string>;

  constructor(config: ConfigService<EnvironmentVariables, true>) {
    this.emails = new Set(
      (config.get('DEMO_READONLY_EMAILS', { infer: true }) ?? '')
        .split(',')
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean),
    );
  }

  isReadOnly(email: string): boolean {
    return this.emails.has(email.toLowerCase());
  }
}
