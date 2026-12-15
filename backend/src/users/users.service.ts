import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { AuditAction, AuditEntity } from '../audit-logs/audit-actions.js';
import { AuditLogsService } from '../audit-logs/audit-logs.service.js';
import { RefreshToken } from '../auth/refresh-token.entity.js';
import { PasswordService } from '../auth/password.service.js';
import { isDuplicateEntryError } from '../common/db-errors.js';
import { paginate, Paginated } from '../common/dto/pagination.dto.js';
import { CreateUserDto } from './dto/create-user.dto.js';
import { ListUsersQueryDto } from './dto/list-users.query.js';
import { UpdateUserDto } from './dto/update-user.dto.js';
import { UserResponseDto } from './dto/user-response.dto.js';
import { User, UserRole } from './user.entity.js';

type NewUser = {
  email: string;
  fullName: string;
  password: string;
  role: UserRole;
};

@Injectable()
export class UsersService {
  private readonly logger = new Logger(UsersService.name);

  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly passwords: PasswordService,
    private readonly audit: AuditLogsService,
  ) {}

  findActiveById(id: number): Promise<User | null> {
    return this.users.findOneBy({ id, isActive: true });
  }

  /** The only query that loads the password hash. */
  findByEmailWithPassword(email: string): Promise<User | null> {
    return this.users
      .createQueryBuilder('u')
      .addSelect('u.passwordHash')
      .where('u.email = :email', { email })
      .getOne();
  }

  /**
   * Inserts a user. The UNIQUE index on email is the real duplicate check:
   * two concurrent requests can both pass a "does it exist?" lookup.
   */
  async create(
    input: NewUser,
    audit: { actorId: number | null; action: AuditAction; ip?: string | null },
  ): Promise<User> {
    const passwordHash = await this.passwords.hash(input.password);
    try {
      return await this.dataSource.transaction(async (manager) => {
        const { identifiers } = await manager.getRepository(User).insert({
          email: input.email,
          fullName: input.fullName,
          passwordHash,
          role: input.role,
        });
        const id = identifiers[0].id as number;
        await this.audit.record(
          {
            actorId: audit.actorId ?? id,
            action: audit.action,
            entityType: AuditEntity.User,
            entityId: id,
            metadata: { email: input.email, role: input.role },
            ipAddress: audit.ip,
          },
          manager,
        );
        return manager.getRepository(User).findOneByOrFail({ id });
      });
    } catch (error) {
      if (isDuplicateEntryError(error)) {
        throw new ConflictException('A user with this email already exists');
      }
      throw error;
    }
  }

  async createByAdmin(
    dto: CreateUserDto,
    actorId: number,
    ip?: string,
  ): Promise<UserResponseDto> {
    const user = await this.create(dto, {
      actorId,
      action: AuditAction.UserCreated,
      ip,
    });
    this.logger.log('User created by admin', {
      userId: user.id,
      actorId,
      role: user.role,
    });
    return UserResponseDto.from(user);
  }

  async list(q: ListUsersQueryDto): Promise<Paginated<UserResponseDto>> {
    const qb = this.users
      .createQueryBuilder('u')
      .orderBy('u.createdAt', 'DESC')
      .addOrderBy('u.id', 'DESC');
    if (q.search) {
      qb.andWhere('(u.email LIKE :s OR u.fullName LIKE :s)', {
        s: `%${escapeLike(q.search)}%`,
      });
    }
    if (q.role) qb.andWhere('u.role = :role', { role: q.role });
    if (q.isActive !== undefined)
      qb.andWhere('u.isActive = :active', { active: q.isActive });
    const [rows, total] = await qb
      .skip((q.page - 1) * q.limit)
      .take(q.limit)
      .getManyAndCount();
    return paginate(
      rows.map((u) => UserResponseDto.from(u)),
      total,
      q,
    );
  }

  async getById(id: number): Promise<UserResponseDto> {
    const user = await this.users.findOneBy({ id });
    if (!user) throw new NotFoundException('User not found');
    return UserResponseDto.from(user);
  }

  /**
   * Admin update. Runs in a transaction with row locks so two admins demoting
   * each other at the same moment cannot leave the system with no admin.
   */
  async update(
    id: number,
    dto: UpdateUserDto,
    actorId: number,
    ip?: string,
  ): Promise<UserResponseDto> {
    if (
      id === actorId &&
      (dto.role !== undefined || dto.isActive !== undefined)
    ) {
      throw new BadRequestException(
        'You cannot change your own role or status',
      );
    }
    const updated = await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(User);
      // Lock ordering prevents deadlocks: every admin update first locks all
      // active admin rows in id order, then its target. Two admins editing
      // each other now queue up instead of each holding a lock the other needs.
      await repo
        .createQueryBuilder('u')
        .setLock('pessimistic_write')
        .where('u.role = :role AND u.isActive = true', { role: UserRole.Admin })
        .orderBy('u.id', 'ASC')
        .getMany();
      const user = await repo.findOne({
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!user) throw new NotFoundException('User not found');

      const losesAdmin =
        user.role === UserRole.Admin &&
        user.isActive &&
        ((dto.role !== undefined && dto.role !== UserRole.Admin) ||
          dto.isActive === false);
      if (losesAdmin) await this.assertAnotherActiveAdmin(manager, id);

      const changes: Partial<User> = {};
      if (dto.fullName !== undefined) changes.fullName = dto.fullName;
      if (dto.role !== undefined && dto.role !== user.role)
        changes.role = dto.role;
      if (dto.isActive !== undefined && dto.isActive !== user.isActive)
        changes.isActive = dto.isActive;
      if (Object.keys(changes).length === 0) return user;

      await repo.update({ id }, changes);

      if (changes.role) {
        await this.audit.record(
          {
            actorId,
            action: AuditAction.UserRoleChanged,
            entityType: AuditEntity.User,
            entityId: id,
            metadata: { from: user.role, to: changes.role },
            ipAddress: ip,
          },
          manager,
        );
      }
      if (changes.isActive !== undefined) {
        await this.audit.record(
          {
            actorId,
            action: changes.isActive
              ? AuditAction.UserActivated
              : AuditAction.UserDeactivated,
            entityType: AuditEntity.User,
            entityId: id,
            ipAddress: ip,
          },
          manager,
        );
        if (!changes.isActive) {
          // End every session of a deactivated user right away.
          await manager
            .getRepository(RefreshToken)
            .createQueryBuilder()
            .update()
            .set({ revokedAt: () => 'CURRENT_TIMESTAMP' })
            .where('user_id = :id AND revoked_at IS NULL', { id })
            .execute();
        }
      }
      return repo.findOneByOrFail({ id });
    });
    this.logger.log('User updated by admin', {
      userId: id,
      actorId,
      changes: Object.keys(dto),
    });
    return UserResponseDto.from(updated);
  }

  private async assertAnotherActiveAdmin(
    manager: EntityManager,
    excludingId: number,
  ) {
    // A LOCKING read on purpose. A plain read would use the transaction's
    // snapshot: MySQL takes it at the first plain read (after our lock wait),
    // but TiDB takes it when the transaction starts, so after waiting for
    // another admin's change it would still see that admin as active and
    // allow both demotions (zero admins). Locking reads always see the latest
    // committed rows on both. The rows are already ours, so no deadlock.
    const others = await manager
      .getRepository(User)
      .createQueryBuilder('u')
      .setLock('pessimistic_write')
      .where('u.role = :role AND u.isActive = true AND u.id <> :id', {
        role: UserRole.Admin,
        id: excludingId,
      })
      .getCount();
    if (others === 0) {
      throw new ConflictException('At least one active admin must remain');
    }
  }

  async recordLogin(id: number): Promise<Date> {
    const at = new Date();
    await this.users.update({ id }, { lastLoginAt: at });
    return at;
  }
}

/** Escapes LIKE wildcards so a search for "100%" matches literally. */
function escapeLike(s: string): string {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`);
}
