import { MigrationInterface, QueryRunner } from 'typeorm';

export class MonitoringEngine1797318802937 implements MigrationInterface {
  name = 'MonitoringEngine1797318802937';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`services\` ADD \`consecutive_failures\` smallint UNSIGNED NOT NULL DEFAULT '0'`,
    );
    await queryRunner.query(
      `ALTER TABLE \`services\` ADD \`consecutive_successes\` smallint UNSIGNED NOT NULL DEFAULT '0'`,
    );
    await queryRunner.query(
      `ALTER TABLE \`services\` ADD \`next_check_at\` datetime(3) NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE \`services\` ADD \`lease_owner\` varchar(64) NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE \`services\` ADD \`lease_until\` datetime(3) NULL`,
    );
    await queryRunner.query(
      `CREATE INDEX \`IDX_0af82aaa1b52d4ea24260b4017\` ON \`services\` (\`monitoring_enabled\`, \`next_check_at\`)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX \`IDX_0af82aaa1b52d4ea24260b4017\` ON \`services\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`services\` DROP COLUMN \`lease_until\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`services\` DROP COLUMN \`lease_owner\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`services\` DROP COLUMN \`next_check_at\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`services\` DROP COLUMN \`consecutive_successes\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`services\` DROP COLUMN \`consecutive_failures\``,
    );
  }
}
