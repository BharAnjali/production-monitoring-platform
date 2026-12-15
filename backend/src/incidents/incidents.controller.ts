import {
  Body,
  Controller,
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
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Request } from 'express';
import type { AuthUser } from '../auth/auth.types.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import {
  CreateNoteDto,
  ListIncidentsQueryDto,
  ResolveIncidentDto,
  UpdateIncidentDto,
} from './dto/incident.dto.js';
import { IncidentsService } from './incidents.service.js';

/** Any signed-in user (ADMIN or DEVELOPER) may investigate and resolve incidents. */
@ApiTags('Incidents')
@ApiCookieAuth('access_token')
@ApiBearerAuth()
@Controller('incidents')
export class IncidentsController {
  constructor(private readonly incidents: IncidentsService) {}

  @Get()
  @ApiOperation({
    summary: 'Incidents, newest first. status=ACTIVE for open + investigating',
  })
  list(@Query() q: ListIncidentsQueryDto) {
    return this.incidents.list(q);
  }

  @Get('stats')
  @ApiOperation({
    summary: 'Counts by status, and active incidents by severity',
  })
  stats() {
    return this.incidents.stats();
  }

  @Get(':id')
  get(@Param('id', ParseIntPipe) id: number) {
    return this.incidents.get(id);
  }

  @Patch(':id')
  @ApiOperation({
    summary: 'Triage: OPEN <-> INVESTIGATING, or change severity',
  })
  @ApiResponse({
    status: 409,
    description: 'Resolved incidents are final; invalid transition',
  })
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateIncidentDto,
    @CurrentUser() me: AuthUser,
    @Req() req: Request,
  ) {
    return this.incidents.update(id, dto, { id: me.id, ip: req.ip });
  }

  @Post(':id/resolve')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Resolve manually with a note. Notes are kept; the alert is resolved too',
  })
  resolve(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ResolveIncidentDto,
    @CurrentUser() me: AuthUser,
    @Req() req: Request,
  ) {
    return this.incidents.resolve(id, dto, { id: me.id, ip: req.ip });
  }

  @Get(':id/timeline')
  @ApiOperation({ summary: 'Lifecycle events and notes, oldest first' })
  timeline(@Param('id', ParseIntPipe) id: number) {
    return this.incidents.timeline(id);
  }

  @Post(':id/notes')
  @ApiOperation({
    summary: 'Add an investigation note (allowed after resolution too)',
  })
  addNote(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: CreateNoteDto,
    @CurrentUser() me: AuthUser,
    @Req() req: Request,
  ) {
    return this.incidents.addNote(id, dto, { id: me.id, ip: req.ip });
  }
}
