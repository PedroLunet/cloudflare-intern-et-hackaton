CREATE TABLE `assignments` (
	`id` text PRIMARY KEY NOT NULL,
	`responseId` text NOT NULL,
	`graderId` text NOT NULL,
	`state` text NOT NULL,
	`score` real,
	`lockedAt` integer,
	`gradedAt` integer,
	FOREIGN KEY (`responseId`) REFERENCES `responses`(`id`) ON UPDATE cascade ON DELETE cascade,
	FOREIGN KEY (`graderId`) REFERENCES `graders`(`id`) ON UPDATE cascade ON DELETE restrict,
	CONSTRAINT "assignments_state_check" CHECK("assignments"."state" in ('pending', 'locked', 'graded', 'double', 'conflict', 'final')),
	CONSTRAINT "assignments_score_check" CHECK("assignments"."score" is null or "assignments"."score" >= 0),
	CONSTRAINT "assignments_locked_at_check" CHECK("assignments"."lockedAt" is null or "assignments"."lockedAt" >= 0),
	CONSTRAINT "assignments_graded_at_check" CHECK("assignments"."gradedAt" is null or "assignments"."gradedAt" >= 0),
	CONSTRAINT "assignments_time_order_check" CHECK("assignments"."gradedAt" is null or "assignments"."lockedAt" is null or "assignments"."gradedAt" >= "assignments"."lockedAt")
);
--> statement-breakpoint
CREATE UNIQUE INDEX `assignments_response_grader_unique` ON `assignments` (`responseId`,`graderId`);--> statement-breakpoint
CREATE INDEX `assignments_response_state_idx` ON `assignments` (`responseId`,`state`);--> statement-breakpoint
CREATE INDEX `assignments_grader_state_idx` ON `assignments` (`graderId`,`state`);--> statement-breakpoint
CREATE TABLE `audit` (
	`seq` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`ts` integer NOT NULL,
	`actor` text NOT NULL,
	`action` text NOT NULL,
	`entityType` text NOT NULL,
	`entityId` text NOT NULL,
	`payloadHash` text NOT NULL,
	`prevHash` text NOT NULL,
	`thisHash` text NOT NULL,
	CONSTRAINT "audit_ts_check" CHECK("audit"."ts" >= 0),
	CONSTRAINT "audit_payload_hash_check" CHECK(length("audit"."payloadHash") = 64),
	CONSTRAINT "audit_prev_hash_check" CHECK(length("audit"."prevHash") = 64),
	CONSTRAINT "audit_this_hash_check" CHECK(length("audit"."thisHash") = 64)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `audit_this_hash_unique` ON `audit` (`thisHash`);--> statement-breakpoint
CREATE INDEX `audit_entity_idx` ON `audit` (`entityType`,`entityId`,`seq`);--> statement-breakpoint
CREATE INDEX `audit_ts_idx` ON `audit` (`ts`);--> statement-breakpoint
CREATE TABLE `exams` (
	`id` text PRIMARY KEY NOT NULL,
	`subject` text NOT NULL,
	`code` text NOT NULL,
	`phase` text NOT NULL,
	`examDate` text NOT NULL,
	CONSTRAINT "exams_phase_check" CHECK("exams"."phase" in ('first', 'second', 'special')),
	CONSTRAINT "exams_date_check" CHECK("exams"."examDate" glob '????-??-??')
);
--> statement-breakpoint
CREATE UNIQUE INDEX `exams_code_phase_date_unique` ON `exams` (`code`,`phase`,`examDate`);--> statement-breakpoint
CREATE INDEX `exams_subject_date_idx` ON `exams` (`subject`,`examDate`);--> statement-breakpoint
CREATE TABLE `graders` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`role` text NOT NULL,
	`subjects` text NOT NULL,
	CONSTRAINT "graders_role_check" CHECK("graders"."role" in ('teacher', 'senior', 'ministry')),
	CONSTRAINT "graders_subjects_json_check" CHECK(json_valid("graders"."subjects") and json_type("graders"."subjects") = 'array')
);
--> statement-breakpoint
CREATE INDEX `graders_role_idx` ON `graders` (`role`);--> statement-breakpoint
CREATE TABLE `grades` (
	`id` text PRIMARY KEY NOT NULL,
	`responseId` text NOT NULL,
	`graderId` text NOT NULL,
	`score` real NOT NULL,
	`pass` integer NOT NULL,
	FOREIGN KEY (`responseId`) REFERENCES `responses`(`id`) ON UPDATE cascade ON DELETE cascade,
	FOREIGN KEY (`graderId`) REFERENCES `graders`(`id`) ON UPDATE cascade ON DELETE restrict,
	CONSTRAINT "grades_score_check" CHECK("grades"."score" >= 0),
	CONSTRAINT "grades_pass_check" CHECK("grades"."pass" in (1, 2, 3))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `grades_response_pass_unique` ON `grades` (`responseId`,`pass`);--> statement-breakpoint
CREATE UNIQUE INDEX `grades_response_grader_unique` ON `grades` (`responseId`,`graderId`);--> statement-breakpoint
CREATE INDEX `grades_grader_id_idx` ON `grades` (`graderId`);--> statement-breakpoint
CREATE TABLE `incidents` (
	`id` text PRIMARY KEY NOT NULL,
	`ts` integer NOT NULL,
	`type` text NOT NULL,
	`message` text NOT NULL,
	`severity` text NOT NULL,
	`resolved` integer DEFAULT false NOT NULL,
	CONSTRAINT "incidents_ts_check" CHECK("incidents"."ts" >= 0),
	CONSTRAINT "incidents_type_check" CHECK("incidents"."type" in ('pipeline', 'security', 'integrity', 'deadline', 'delivery')),
	CONSTRAINT "incidents_severity_check" CHECK("incidents"."severity" in ('info', 'warning', 'critical')),
	CONSTRAINT "incidents_resolved_check" CHECK("incidents"."resolved" in (0, 1))
);
--> statement-breakpoint
CREATE INDEX `incidents_resolved_severity_ts_idx` ON `incidents` (`resolved`,`severity`,`ts`);--> statement-breakpoint
CREATE TABLE `items` (
	`id` text PRIMARY KEY NOT NULL,
	`examId` text NOT NULL,
	`number` integer NOT NULL,
	`maxScore` real NOT NULL,
	`rubric` text NOT NULL,
	`anchors` text NOT NULL,
	FOREIGN KEY (`examId`) REFERENCES `exams`(`id`) ON UPDATE cascade ON DELETE cascade,
	CONSTRAINT "items_number_check" CHECK("items"."number" > 0),
	CONSTRAINT "items_max_score_check" CHECK("items"."maxScore" > 0),
	CONSTRAINT "items_anchors_json_check" CHECK(json_valid("items"."anchors") and json_type("items"."anchors") = 'array')
);
--> statement-breakpoint
CREATE UNIQUE INDEX `items_exam_number_unique` ON `items` (`examId`,`number`);--> statement-breakpoint
CREATE UNIQUE INDEX `items_id_exam_id_unique` ON `items` (`id`,`examId`);--> statement-breakpoint
CREATE TABLE `papers` (
	`id` text PRIMARY KEY NOT NULL,
	`examId` text NOT NULL,
	`studentId` text NOT NULL,
	`scanKey` text NOT NULL,
	`status` text DEFAULT 'uploaded' NOT NULL,
	FOREIGN KEY (`examId`) REFERENCES `exams`(`id`) ON UPDATE cascade ON DELETE cascade,
	FOREIGN KEY (`studentId`) REFERENCES `students`(`id`) ON UPDATE cascade ON DELETE cascade,
	CONSTRAINT "papers_status_check" CHECK("papers"."status" in ('uploaded', 'processing', 'ready', 'error'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `papers_exam_student_unique` ON `papers` (`examId`,`studentId`);--> statement-breakpoint
CREATE UNIQUE INDEX `papers_scan_key_unique` ON `papers` (`scanKey`);--> statement-breakpoint
CREATE UNIQUE INDEX `papers_id_exam_id_unique` ON `papers` (`id`,`examId`);--> statement-breakpoint
CREATE INDEX `papers_exam_status_idx` ON `papers` (`examId`,`status`);--> statement-breakpoint
CREATE INDEX `papers_student_id_idx` ON `papers` (`studentId`);--> statement-breakpoint
CREATE TABLE `responses` (
	`id` text PRIMARY KEY NOT NULL,
	`paperId` text NOT NULL,
	`examId` text NOT NULL,
	`itemId` text NOT NULL,
	`cropKey` text,
	`ocrText` text NOT NULL,
	`embedId` text,
	`status` text DEFAULT 'pending' NOT NULL,
	FOREIGN KEY (`paperId`,`examId`) REFERENCES `papers`(`id`,`examId`) ON UPDATE cascade ON DELETE cascade,
	FOREIGN KEY (`itemId`,`examId`) REFERENCES `items`(`id`,`examId`) ON UPDATE cascade ON DELETE cascade,
	CONSTRAINT "responses_status_check" CHECK("responses"."status" in ('pending', 'locked', 'graded', 'double', 'conflict', 'final'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `responses_paper_item_unique` ON `responses` (`paperId`,`itemId`);--> statement-breakpoint
CREATE UNIQUE INDEX `responses_embed_id_unique` ON `responses` (`embedId`);--> statement-breakpoint
CREATE INDEX `responses_exam_item_status_idx` ON `responses` (`examId`,`itemId`,`status`);--> statement-breakpoint
CREATE INDEX `responses_paper_exam_idx` ON `responses` (`paperId`,`examId`);--> statement-breakpoint
CREATE INDEX `responses_item_exam_idx` ON `responses` (`itemId`,`examId`);--> statement-breakpoint
CREATE TABLE `schools` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`region` text NOT NULL,
	`clusterId` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `schools_region_idx` ON `schools` (`region`);--> statement-breakpoint
CREATE INDEX `schools_cluster_id_idx` ON `schools` (`clusterId`);--> statement-breakpoint
CREATE TABLE `students` (
	`id` text PRIMARY KEY NOT NULL,
	`schoolId` text NOT NULL,
	`name` text NOT NULL,
	`alias` text NOT NULL,
	`guardianEmail` text NOT NULL,
	`examNumber` text NOT NULL,
	FOREIGN KEY (`schoolId`) REFERENCES `schools`(`id`) ON UPDATE cascade ON DELETE restrict
);
--> statement-breakpoint
CREATE INDEX `students_school_id_idx` ON `students` (`schoolId`);--> statement-breakpoint
CREATE UNIQUE INDEX `students_alias_unique` ON `students` (`alias`);--> statement-breakpoint
CREATE UNIQUE INDEX `students_exam_number_unique` ON `students` (`examNumber`);
