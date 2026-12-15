import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCookieAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Request } from 'express';
import type { AuthUser } from '../auth/auth.types.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { AlertsService } from './alerts.service.js';
import { ListAlertsQueryDto } from './dto/alert.dto.js';

@ApiTags('Alerts')
@ApiCookieAuth('access_token')
@ApiBearerAuth()
@Controller('alerts')
export class AlertsController {
  constructor(private readonly alerts: AlertsService) {}

  @Get()
  @ApiOperation({
    summary:
      'Alerts, newest first. Filter by status (ACTIVE, ACKNOWLEDGED, RESOLVED)',
  })
  list(@Query() q: ListAlertsQueryDto) {
    return this.alerts.list(q);
  }

  @Get('stats')
  @ApiOperation({
    summary: 'Alert counts by status (for the navigation badge)',
  })
  stats() {
    return this.alerts.stats();
  }

  @Post(':id/acknowledge')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Acknowledge an active alert; its OPEN incident moves to INVESTIGATING',
  })
  @ApiResponse({
    status: 409,
    description: 'Already acknowledged (names who) or resolved',
  })
  acknowledge(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() me: AuthUser,
    @Req() req: Request,
  ) {
    return this.alerts.acknowledge(id, { id: me.id, ip: req.ip });
  }
}
