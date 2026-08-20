import { MigrationInterface, QueryRunner } from "typeorm";

export class InitialNotificationTable1787225128896 implements MigrationInterface {
    name = 'InitialNotificationTable1787225128896'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "notifications" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "userId" uuid NOT NULL, "message" text NOT NULL, "isRead" boolean NOT NULL DEFAULT false, "eventId" character varying(255) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_3337493bfdc5d0fccd4bd5f51e3" UNIQUE ("eventId"), CONSTRAINT "PK_6a72c3c0f683f6462415e653c3a" PRIMARY KEY ("id"))`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP TABLE "notifications"`);
    }

}
