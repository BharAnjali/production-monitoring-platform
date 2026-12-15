import { Global, Module } from '@nestjs/common';
import {
  DNS_LOOKUP,
  defaultDnsLookup,
  UrlSafetyService,
} from './url-safety.service.js';

@Global()
@Module({
  providers: [
    UrlSafetyService,
    { provide: DNS_LOOKUP, useValue: defaultDnsLookup },
  ],
  exports: [UrlSafetyService],
})
export class UrlSafetyModule {}
