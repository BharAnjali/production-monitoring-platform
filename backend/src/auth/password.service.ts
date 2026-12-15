import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import bcrypt from 'bcrypt';
import type { EnvironmentVariables } from '../config/env.validation.js';

@Injectable()
export class PasswordService {
  private readonly rounds: number;
  /** Compared against when the email is unknown, so both failures take equal time. */
  private readonly dummyHash: string;

  constructor(config: ConfigService<EnvironmentVariables, true>) {
    this.rounds = config.get('BCRYPT_ROUNDS', { infer: true });
    this.dummyHash = bcrypt.hashSync(
      'timing-equalizer-not-a-password',
      this.rounds,
    );
  }

  hash(plain: string): Promise<string> {
    return bcrypt.hash(plain, this.rounds); // async: runs on the libuv threadpool
  }

  /** Always performs one bcrypt comparison, whether or not a hash exists. */
  async verify(
    plain: string,
    hash: string | null | undefined,
  ): Promise<boolean> {
    const ok = await bcrypt.compare(plain, hash ?? this.dummyHash);
    return ok && !!hash;
  }
}
