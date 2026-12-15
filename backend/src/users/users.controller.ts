import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiBearerAuth,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Request } from 'express';
import type { AuthUser } from '../auth/auth.types.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { CreateUserDto } from './dto/create-user.dto.js';
import { ListUsersQueryDto } from './dto/list-users.query.js';
import { UpdateUserDto } from './dto/update-user.dto.js';
import { UserRole } from './user.entity.js';
import { UsersService } from './users.service.js';

@ApiTags('Users')
@ApiCookieAuth('access_token')
@ApiBearerAuth()
@Roles(UserRole.Admin)
@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  @ApiOperation({ summary: 'List users (admin)' })
  list(@Query() query: ListUsersQueryDto) {
    return this.users.list(query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get one user (admin)' })
  get(@Param('id', ParseIntPipe) id: number) {
    return this.users.getById(id);
  }

  @Post()
  @ApiOperation({ summary: 'Create a user with a role (admin)' })
  create(
    @Body() dto: CreateUserDto,
    @CurrentUser() me: AuthUser,
    @Req() req: Request,
  ) {
    return this.users.createByAdmin(dto, me.id, req.ip);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Change name, role or active status (admin)' })
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateUserDto,
    @CurrentUser() me: AuthUser,
    @Req() req: Request,
  ) {
    return this.users.update(id, dto, me.id, req.ip);
  }
}
