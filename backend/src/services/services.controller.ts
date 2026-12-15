import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCookieAuth,
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Request } from 'express';
import type { AuthUser } from '../auth/auth.types.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { UserRole } from '../users/user.entity.js';
import {
  CreateServiceDto,
  ListServicesQueryDto,
  ServiceResponseDto,
  ServiceStatsDto,
  UpdateServiceDto,
} from './dto/service.dto.js';
import { ServicesService } from './services.service.js';

@ApiTags('Services')
@ApiCookieAuth('access_token')
@ApiBearerAuth()
@Controller('services')
export class ServicesController {
  constructor(private readonly services: ServicesService) {}

  @Get()
  @ApiOperation({
    summary:
      'List services (any signed-in user). Default sort: worst health first',
  })
  list(@Query() query: ListServicesQueryDto) {
    return this.services.list(query);
  }

  // Declared before ':id' so "stats" is not parsed as an id.
  @Get('stats')
  @ApiOperation({ summary: 'Service counts by environment and health' })
  @ApiOkResponse({ type: ServiceStatsDto })
  stats() {
    return this.services.stats();
  }

  @Get(':id')
  @ApiOkResponse({ type: ServiceResponseDto })
  @ApiResponse({ status: 404 })
  get(@Param('id', ParseIntPipe) id: number) {
    return this.services.get(id);
  }

  @Post()
  @Roles(UserRole.Admin)
  @ApiOperation({
    summary:
      'Register a service (admin). The URL must resolve to a public address',
  })
  @ApiResponse({ status: 201, type: ServiceResponseDto })
  @ApiResponse({
    status: 400,
    description: 'Invalid or unsafe URL (SSRF protection)',
  })
  @ApiResponse({
    status: 409,
    description: 'Name already used in this environment',
  })
  create(
    @Body() dto: CreateServiceDto,
    @CurrentUser() me: AuthUser,
    @Req() req: Request,
  ) {
    return this.services.create(dto, { id: me.id, ip: req.ip });
  }

  @Patch(':id')
  @Roles(UserRole.Admin)
  @ApiOperation({
    summary: 'Edit a service or pause/resume monitoring (admin)',
  })
  @ApiOkResponse({ type: ServiceResponseDto })
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateServiceDto,
    @CurrentUser() me: AuthUser,
    @Req() req: Request,
  ) {
    return this.services.update(id, dto, { id: me.id, ip: req.ip });
  }

  @Delete(':id')
  @Roles(UserRole.Admin)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary:
      'Delete a service (admin). History is kept; refused while an incident is open',
  })
  @ApiResponse({
    status: 409,
    description: 'Service has an unresolved incident',
  })
  remove(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() me: AuthUser,
    @Req() req: Request,
  ) {
    return this.services.remove(id, { id: me.id, ip: req.ip });
  }
}
