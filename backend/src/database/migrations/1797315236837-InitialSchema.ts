import { MigrationInterface, QueryRunner } from 'typeorm';

export class InitialSchema1797315236837 implements MigrationInterface {
  name = 'InitialSchema1797315236837';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Database name comes from the connection (generated code hardcoded it).
    const db = queryRunner.connection.options.database as string;
    await queryRunner.query(
      `CREATE TABLE \`users\` (\`id\` int NOT NULL AUTO_INCREMENT, \`email\` varchar(254) NOT NULL, \`full_name\` varchar(100) NOT NULL, \`password_hash\` varchar(255) NOT NULL, \`role\` enum ('ADMIN', 'DEVELOPER') NOT NULL DEFAULT 'DEVELOPER', \`is_active\` tinyint NOT NULL DEFAULT 1, \`last_login_at\` datetime NULL, \`created_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), \`updated_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), UNIQUE INDEX \`IDX_97672ac88f789774dd47f7c8be\` (\`email\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
    );
    await queryRunner.query(
      `CREATE TABLE \`audit_logs\` (\`id\` int UNSIGNED NOT NULL AUTO_INCREMENT, \`actor_id\` int NULL, \`action\` varchar(64) NOT NULL, \`entity_type\` varchar(32) NOT NULL, \`entity_id\` int NULL, \`metadata\` json NULL, \`ip_address\` varchar(45) NULL, \`created_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), INDEX \`IDX_2cd10fda8276bb995288acfbfb\` (\`created_at\`), INDEX \`IDX_4a85d553dbb4006bd350ab6f88\` (\`actor_id\`, \`created_at\`), INDEX \`IDX_489c43bce08ce9e013179157ae\` (\`entity_type\`, \`entity_id\`, \`created_at\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
    );
    await queryRunner.query(
      `CREATE TABLE \`services\` (\`id\` int NOT NULL AUTO_INCREMENT, \`name\` varchar(100) NOT NULL, \`description\` text NULL, \`environment\` enum ('DEVELOPMENT', 'STAGING', 'PRODUCTION') NOT NULL, \`url\` varchar(2048) NOT NULL, \`health_status\` enum ('HEALTHY', 'DEGRADED', 'UNHEALTHY', 'UNKNOWN') NOT NULL DEFAULT 'UNKNOWN', \`monitoring_enabled\` tinyint NOT NULL DEFAULT 1, \`last_checked_at\` datetime NULL, \`last_response_time_ms\` int UNSIGNED NULL, \`created_by_id\` int NULL, \`active_name\` varchar(100) AS (IF(\`deleted_at\` IS NULL, \`name\`, NULL)) STORED NULL, \`created_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), \`updated_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), \`deleted_at\` datetime(6) NULL, INDEX \`IDX_74b83255f4bbd339ddeee82a74\` (\`health_status\`), UNIQUE INDEX \`uq_services_env_active_name\` (\`environment\`, \`active_name\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
    );
    await queryRunner.query(
      `INSERT INTO \`typeorm_metadata\`(\`database\`, \`schema\`, \`table\`, \`type\`, \`name\`, \`value\`) VALUES (DEFAULT, ?, ?, ?, ?, ?)`,
      [
        db,
        'services',
        'GENERATED_COLUMN',
        'active_name',
        'IF(`deleted_at` IS NULL, `name`, NULL)',
      ],
    );
    await queryRunner.query(
      `CREATE TABLE \`incidents\` (\`id\` int NOT NULL AUTO_INCREMENT, \`service_id\` int NOT NULL, \`title\` varchar(200) NOT NULL, \`description\` text NULL, \`severity\` enum ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL') NOT NULL, \`status\` enum ('OPEN', 'INVESTIGATING', 'RESOLVED') NOT NULL DEFAULT 'OPEN', \`recovered_at\` datetime NULL, \`resolved_at\` datetime NULL, \`resolution_type\` enum ('MANUAL', 'AUTO_RECOVERY') NULL, \`resolution_note\` text NULL, \`resolved_by_id\` int NULL, \`active_service_id\` int AS (IF(\`status\` <> 'RESOLVED', \`service_id\`, NULL)) STORED NULL, \`created_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), \`updated_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), INDEX \`IDX_ec3823825f8b286b2e1da93496\` (\`severity\`), INDEX \`IDX_60a1c05870f2713c8ccb4d29fb\` (\`created_at\`), INDEX \`IDX_c25858a2ce564f30ccfccc6d66\` (\`service_id\`, \`created_at\`), INDEX \`IDX_21781958977035e56637a0d758\` (\`status\`, \`created_at\`), UNIQUE INDEX \`uq_incidents_active_service\` (\`active_service_id\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
    );
    await queryRunner.query(
      `INSERT INTO \`typeorm_metadata\`(\`database\`, \`schema\`, \`table\`, \`type\`, \`name\`, \`value\`) VALUES (DEFAULT, ?, ?, ?, ?, ?)`,
      [
        db,
        'incidents',
        'GENERATED_COLUMN',
        'active_service_id',
        "IF(`status` <> 'RESOLVED', `service_id`, NULL)",
      ],
    );
    await queryRunner.query(
      `CREATE TABLE \`alerts\` (\`id\` int NOT NULL AUTO_INCREMENT, \`incident_id\` int NOT NULL, \`message\` varchar(500) NOT NULL, \`status\` enum ('ACTIVE', 'ACKNOWLEDGED', 'RESOLVED') NOT NULL DEFAULT 'ACTIVE', \`acknowledged_at\` datetime NULL, \`acknowledged_by_id\` int NULL, \`resolved_at\` datetime NULL, \`created_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), \`updated_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), INDEX \`IDX_7e1abab0ba037d3de4e5acfc14\` (\`status\`, \`created_at\`), UNIQUE INDEX \`uq_alerts_incident\` (\`incident_id\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
    );
    await queryRunner.query(
      `CREATE TABLE \`refresh_tokens\` (\`id\` varchar(36) NOT NULL, \`user_id\` int NOT NULL, \`token_hash\` char(64) NOT NULL, \`expires_at\` datetime NOT NULL, \`revoked_at\` datetime NULL, \`replaced_by_id\` char(36) NULL, \`user_agent\` varchar(255) NULL, \`created_by_ip\` varchar(45) NULL, \`created_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), INDEX \`IDX_ba3bd69c8ad1e799c0256e9e50\` (\`expires_at\`), INDEX \`IDX_45d36c31cba19beca594c5934d\` (\`user_id\`, \`revoked_at\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
    );
    await queryRunner.query(
      `CREATE TABLE \`health_checks\` (\`id\` int UNSIGNED NOT NULL AUTO_INCREMENT, \`service_id\` int NOT NULL, \`checked_at\` datetime(3) NOT NULL, \`result\` enum ('UP', 'DEGRADED', 'DOWN') NOT NULL, \`status_code\` smallint UNSIGNED NULL, \`response_time_ms\` int UNSIGNED NULL, \`error_message\` varchar(500) NULL, INDEX \`IDX_392c25a04dc11b22a55ae5917b\` (\`checked_at\`), INDEX \`IDX_2480c7c33a133496232ddbcd5f\` (\`service_id\`, \`checked_at\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
    );
    await queryRunner.query(
      `CREATE TABLE \`incident_notes\` (\`id\` int NOT NULL AUTO_INCREMENT, \`incident_id\` int NOT NULL, \`author_id\` int NULL, \`body\` text NOT NULL, \`created_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), \`updated_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), INDEX \`IDX_e2396a6b48c3513f9b75f46baf\` (\`incident_id\`, \`created_at\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
    );
    await queryRunner.query(
      `ALTER TABLE \`audit_logs\` ADD CONSTRAINT \`FK_177183f29f438c488b5e8510cdb\` FOREIGN KEY (\`actor_id\`) REFERENCES \`users\`(\`id\`) ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE \`services\` ADD CONSTRAINT \`FK_f2f0b44cdbd031ed085c6c4c8d3\` FOREIGN KEY (\`created_by_id\`) REFERENCES \`users\`(\`id\`) ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE \`incidents\` ADD CONSTRAINT \`FK_29dc73d455eccd994405f591c82\` FOREIGN KEY (\`service_id\`) REFERENCES \`services\`(\`id\`) ON DELETE RESTRICT ON UPDATE RESTRICT`,
    );
    await queryRunner.query(
      `ALTER TABLE \`incidents\` ADD CONSTRAINT \`FK_6d6ac2a86678df88b110f9bc031\` FOREIGN KEY (\`resolved_by_id\`) REFERENCES \`users\`(\`id\`) ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE \`alerts\` ADD CONSTRAINT \`FK_6e15df0968c2ca8649f2cdeb22b\` FOREIGN KEY (\`incident_id\`) REFERENCES \`incidents\`(\`id\`) ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE \`alerts\` ADD CONSTRAINT \`FK_00f213b9af2a7f181a831e85182\` FOREIGN KEY (\`acknowledged_by_id\`) REFERENCES \`users\`(\`id\`) ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE \`refresh_tokens\` ADD CONSTRAINT \`FK_3ddc983c5f7bcf132fd8732c3f4\` FOREIGN KEY (\`user_id\`) REFERENCES \`users\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE \`health_checks\` ADD CONSTRAINT \`FK_c4a3bcc2ad56ec9b3c17e82ce5c\` FOREIGN KEY (\`service_id\`) REFERENCES \`services\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE \`incident_notes\` ADD CONSTRAINT \`FK_8bdc122a0f28fd8ab809920b1f1\` FOREIGN KEY (\`incident_id\`) REFERENCES \`incidents\`(\`id\`) ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE \`incident_notes\` ADD CONSTRAINT \`FK_3279074119d877fef8441729c7e\` FOREIGN KEY (\`author_id\`) REFERENCES \`users\`(\`id\`) ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const db = queryRunner.connection.options.database as string;
    await queryRunner.query(
      `ALTER TABLE \`incident_notes\` DROP FOREIGN KEY \`FK_3279074119d877fef8441729c7e\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`incident_notes\` DROP FOREIGN KEY \`FK_8bdc122a0f28fd8ab809920b1f1\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`health_checks\` DROP FOREIGN KEY \`FK_c4a3bcc2ad56ec9b3c17e82ce5c\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`refresh_tokens\` DROP FOREIGN KEY \`FK_3ddc983c5f7bcf132fd8732c3f4\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`alerts\` DROP FOREIGN KEY \`FK_00f213b9af2a7f181a831e85182\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`alerts\` DROP FOREIGN KEY \`FK_6e15df0968c2ca8649f2cdeb22b\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`incidents\` DROP FOREIGN KEY \`FK_6d6ac2a86678df88b110f9bc031\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`incidents\` DROP FOREIGN KEY \`FK_29dc73d455eccd994405f591c82\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`services\` DROP FOREIGN KEY \`FK_f2f0b44cdbd031ed085c6c4c8d3\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`audit_logs\` DROP FOREIGN KEY \`FK_177183f29f438c488b5e8510cdb\``,
    );
    await queryRunner.query(
      `DROP INDEX \`IDX_e2396a6b48c3513f9b75f46baf\` ON \`incident_notes\``,
    );
    await queryRunner.query(`DROP TABLE \`incident_notes\``);
    await queryRunner.query(
      `DROP INDEX \`IDX_2480c7c33a133496232ddbcd5f\` ON \`health_checks\``,
    );
    await queryRunner.query(
      `DROP INDEX \`IDX_392c25a04dc11b22a55ae5917b\` ON \`health_checks\``,
    );
    await queryRunner.query(`DROP TABLE \`health_checks\``);
    await queryRunner.query(
      `DROP INDEX \`IDX_45d36c31cba19beca594c5934d\` ON \`refresh_tokens\``,
    );
    await queryRunner.query(
      `DROP INDEX \`IDX_ba3bd69c8ad1e799c0256e9e50\` ON \`refresh_tokens\``,
    );
    await queryRunner.query(`DROP TABLE \`refresh_tokens\``);
    await queryRunner.query(`DROP INDEX \`uq_alerts_incident\` ON \`alerts\``);
    await queryRunner.query(
      `DROP INDEX \`IDX_7e1abab0ba037d3de4e5acfc14\` ON \`alerts\``,
    );
    await queryRunner.query(`DROP TABLE \`alerts\``);
    await queryRunner.query(
      `DELETE FROM \`typeorm_metadata\` WHERE \`type\` = ? AND \`name\` = ? AND \`schema\` = ? AND \`table\` = ?`,
      ['GENERATED_COLUMN', 'active_service_id', db, 'incidents'],
    );
    await queryRunner.query(
      `DROP INDEX \`uq_incidents_active_service\` ON \`incidents\``,
    );
    await queryRunner.query(
      `DROP INDEX \`IDX_21781958977035e56637a0d758\` ON \`incidents\``,
    );
    await queryRunner.query(
      `DROP INDEX \`IDX_c25858a2ce564f30ccfccc6d66\` ON \`incidents\``,
    );
    await queryRunner.query(
      `DROP INDEX \`IDX_60a1c05870f2713c8ccb4d29fb\` ON \`incidents\``,
    );
    await queryRunner.query(
      `DROP INDEX \`IDX_ec3823825f8b286b2e1da93496\` ON \`incidents\``,
    );
    await queryRunner.query(`DROP TABLE \`incidents\``);
    await queryRunner.query(
      `DELETE FROM \`typeorm_metadata\` WHERE \`type\` = ? AND \`name\` = ? AND \`schema\` = ? AND \`table\` = ?`,
      ['GENERATED_COLUMN', 'active_name', db, 'services'],
    );
    await queryRunner.query(
      `DROP INDEX \`uq_services_env_active_name\` ON \`services\``,
    );
    await queryRunner.query(
      `DROP INDEX \`IDX_74b83255f4bbd339ddeee82a74\` ON \`services\``,
    );
    await queryRunner.query(`DROP TABLE \`services\``);
    await queryRunner.query(
      `DROP INDEX \`IDX_489c43bce08ce9e013179157ae\` ON \`audit_logs\``,
    );
    await queryRunner.query(
      `DROP INDEX \`IDX_4a85d553dbb4006bd350ab6f88\` ON \`audit_logs\``,
    );
    await queryRunner.query(
      `DROP INDEX \`IDX_2cd10fda8276bb995288acfbfb\` ON \`audit_logs\``,
    );
    await queryRunner.query(`DROP TABLE \`audit_logs\``);
    await queryRunner.query(
      `DROP INDEX \`IDX_97672ac88f789774dd47f7c8be\` ON \`users\``,
    );
    await queryRunner.query(`DROP TABLE \`users\``);
  }
}
