-- Open Toilet Finder: initial schema for an EMPTY database only.
-- Select the intended local database before executing. Existing databases must be inspected first.
-- No data is included.

CREATE TABLE `app_user` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `username` varchar(50) NOT NULL,
  `password_hash` varchar(100) NOT NULL,
  `status` enum('ACTIVE','DISABLED') NOT NULL DEFAULT 'ACTIVE',
  `created_at` datetime NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_app_user_username` (`username`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `auth_session` (
  `token_hash` varchar(64) NOT NULL,
  `session_id` varchar(36) NOT NULL,
  `user_id` bigint NOT NULL,
  `refresh_token_hash` varchar(64) NOT NULL,
  `expires_at` datetime NOT NULL,
  `created_at` datetime NOT NULL,
  `last_used_at` datetime DEFAULT NULL,
  `revoked_at` datetime DEFAULT NULL,
  PRIMARY KEY (`token_hash`),
  UNIQUE KEY `uk_auth_session_session_id` (`session_id`),
  UNIQUE KEY `uk_auth_session_refresh_token_hash` (`refresh_token_hash`),
  KEY `idx_auth_session_user` (`user_id`),
  KEY `idx_auth_session_expiry` (`expires_at`),
  CONSTRAINT `fk_auth_session_user` FOREIGN KEY (`user_id`) REFERENCES `app_user` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `toilet` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `name` varchar(100) NOT NULL,
  `address` varchar(255) NOT NULL,
  `latitude` double DEFAULT NULL,
  `longitude` double DEFAULT NULL,
  `open_time_info` varchar(150) DEFAULT NULL,
  `is_open24h` bit(1) DEFAULT NULL,
  `door_lock_code` varchar(100) DEFAULT NULL,
  `is_unisex` bit(1) DEFAULT NULL,
  `male_water_closet_count` int DEFAULT NULL,
  `male_urinal_count` int DEFAULT NULL,
  `female_water_closet_count` int DEFAULT NULL,
  `has_disabled_toilet` bit(1) DEFAULT NULL,
  `has_diaper_table` bit(1) DEFAULT NULL,
  `has_tissue` bit(1) DEFAULT NULL,
  `hygiene_status` enum('CLEAN','NORMAL','DIRTY') DEFAULT NULL,
  `emergency_bell` bit(1) DEFAULT NULL,
  `cctv_installed` bit(1) DEFAULT NULL,
  `management_agency` varchar(100) DEFAULT NULL,
  `phone_number` varchar(30) DEFAULT NULL,
  `source_type` enum('PUBLIC_DATA','USER_REGISTERED') NOT NULL,
  `created_at` datetime(6) NOT NULL,
  `updated_at` datetime(6) NOT NULL,
  `lot_address` varchar(255) DEFAULT NULL,
  `facility_type` varchar(100) DEFAULT NULL,
  `opening_authority_code` varchar(20) DEFAULT NULL,
  `source_system` varchar(50) DEFAULT NULL,
  `source_record_id` varchar(100) DEFAULT NULL,
  `data_base_date` varchar(10) DEFAULT NULL,
  `source_updated_at` varchar(20) DEFAULT NULL,
  `source_payload` longtext,
  `approval_status` enum('PENDING','APPROVED','REJECTED') NOT NULL DEFAULT 'APPROVED',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_toilet_source_record` (`source_system`,`source_record_id`),
  KEY `idx_toilet_location` (`latitude`,`longitude`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `toilet_report` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `toilet_id` bigint NOT NULL,
  `has_tissue` bit(1) NOT NULL,
  `hygiene_status` enum('CLEAN','NORMAL','DIRTY') NOT NULL,
  `is_open` bit(1) NOT NULL,
  `door_lock_code` varchar(100) DEFAULT NULL,
  `comment` varchar(300) DEFAULT NULL,
  `user_fingerprint` varchar(100) DEFAULT NULL,
  `created_at` datetime(6) NOT NULL,
  `user_id` bigint DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_report_toilet_created` (`toilet_id`,`created_at`),
  KEY `idx_toilet_report_user_created` (`user_id`,`created_at`),
  CONSTRAINT `fk_toilet_report_user` FOREIGN KEY (`user_id`) REFERENCES `app_user` (`id`),
  CONSTRAINT `FKpdml52ttq0lme4o2i24w3mffd` FOREIGN KEY (`toilet_id`) REFERENCES `toilet` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `issue_report` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `toilet_id` bigint NOT NULL,
  `user_fingerprint` varchar(100) DEFAULT NULL,
  `issue_type` enum('CLOSED','WRONG_LOCATION','WRONG_PASSWORD','OTHER') NOT NULL,
  `content` varchar(500) NOT NULL,
  `status` enum('RECEIVED','IN_PROGRESS','RESOLVED','REJECTED') NOT NULL,
  `created_at` datetime(6) NOT NULL,
  `review_memo` varchar(500) DEFAULT NULL,
  `reviewed_at` datetime DEFAULT NULL,
  `user_id` bigint DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `FKggpo5vg2yb0oxn1x7ktv1xo2j` (`toilet_id`),
  KEY `idx_issue_report_user_created` (`user_id`,`created_at`),
  CONSTRAINT `fk_issue_report_user` FOREIGN KEY (`user_id`) REFERENCES `app_user` (`id`),
  CONSTRAINT `FKggpo5vg2yb0oxn1x7ktv1xo2j` FOREIGN KEY (`toilet_id`) REFERENCES `toilet` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `report_image` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `report_kind` enum('TOILET_STATUS','ISSUE') NOT NULL,
  `toilet_report_id` bigint DEFAULT NULL,
  `issue_report_id` bigint DEFAULT NULL,
  `owner_user_id` bigint DEFAULT NULL,
  `owner_fingerprint` varchar(100) DEFAULT NULL,
  `storage_key` varchar(50) NOT NULL,
  `media_type` varchar(30) NOT NULL,
  `file_size` bigint NOT NULL,
  `created_at` datetime NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_report_image_storage_key` (`storage_key`),
  KEY `fk_report_image_user` (`owner_user_id`),
  KEY `idx_report_image_toilet_report` (`toilet_report_id`),
  KEY `idx_report_image_issue_report` (`issue_report_id`),
  CONSTRAINT `fk_report_image_issue_report` FOREIGN KEY (`issue_report_id`) REFERENCES `issue_report` (`id`),
  CONSTRAINT `fk_report_image_toilet_report` FOREIGN KEY (`toilet_report_id`) REFERENCES `toilet_report` (`id`),
  CONSTRAINT `fk_report_image_user` FOREIGN KEY (`owner_user_id`) REFERENCES `app_user` (`id`),
  CONSTRAINT `chk_report_image_single_parent` CHECK (((`toilet_report_id` is null) <> (`issue_report_id` is null)))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `public_restroom_sync_state` (
  `sync_name` varchar(50) NOT NULL,
  `full_next_page` int NOT NULL DEFAULT '1',
  `total_count` bigint DEFAULT NULL,
  `last_full_success_at` datetime DEFAULT NULL,
  `last_incremental_point` varchar(19) DEFAULT NULL,
  `last_status` varchar(20) NOT NULL DEFAULT 'IDLE',
  `last_inserted` bigint NOT NULL DEFAULT '0',
  `last_updated` bigint NOT NULL DEFAULT '0',
  `last_skipped` bigint NOT NULL DEFAULT '0',
  `last_error` varchar(500) DEFAULT NULL,
  `updated_at` datetime NOT NULL,
  PRIMARY KEY (`sync_name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

