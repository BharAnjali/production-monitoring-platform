import { Controller, Get } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCookieAuth,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { MonitoringService } from './monitoring.service.js';

@ApiTags('Monitoring')
@ApiCookieAuth('access_token')
@ApiBearerAuth()
@Controller('monitoring')
export class MonitoringController {
  constructor(private readonly monitoring: MonitoringService) {}

  @Get('status')
  @ApiOperation({
    summary: 'Scheduler configuration and the last run of this instance',
  })
  status() {
    return this.monitoring.status();
  }
}
