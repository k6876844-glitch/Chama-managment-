-- Chama Management System: MySQL schema (MySQL 8 / MariaDB 10.5+)
--
-- Multi-chama: one installation hosts many savings groups. Every record belongs
-- to a chama through chama_id, and the API only ever reads and writes rows of the
-- logged-in member's chama.
--
-- Used directly by backend-node (npm run db:init). An existing single-chama
-- database is upgraded with `npm run migrate` instead (scripts/migrate-multi-chama.js).
-- Safe to re-run: tables are created only if missing.

SET NAMES utf8mb4;

-- A savings group. `code` is the short join code members type when signing up.
CREATE TABLE IF NOT EXISTS chamas (
  id                   BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name                 VARCHAR(120)  NOT NULL,
  code                 VARCHAR(12)   NOT NULL,
  contribution_amount  DECIMAL(12,2) NOT NULL DEFAULT 1000,
  loan_interest_rate   DECIMAL(5,2)  NOT NULL DEFAULT 10,
  created_at           TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at           TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY chamas_code_unique (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Members are also the system's users: every member logs in with their phone
-- number and the role column drives role-based access control. A phone number is
-- unique within a chama, so one person can belong to several chamas.
CREATE TABLE IF NOT EXISTS members (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  chama_id    BIGINT UNSIGNED NOT NULL,
  member_no   VARCHAR(20)  NULL,
  full_name   VARCHAR(120) NOT NULL,
  phone       VARCHAR(20)  NOT NULL,
  email       VARCHAR(120) NULL,
  id_number   VARCHAR(20)  NULL,
  role        ENUM('chairperson','treasurer','secretary','member') NOT NULL DEFAULT 'member',
  password    VARCHAR(255) NOT NULL,
  status      ENUM('active','inactive') NOT NULL DEFAULT 'active',
  joined_at   DATE NOT NULL,
  created_at  TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY members_chama_member_no_unique (chama_id, member_no),
  UNIQUE KEY members_chama_phone_unique (chama_id, phone),
  UNIQUE KEY members_chama_email_unique (chama_id, email),
  KEY members_phone_index (phone),
  CONSTRAINT members_chama_id_foreign FOREIGN KEY (chama_id) REFERENCES chamas (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS contributions (
  id                 BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  chama_id           BIGINT UNSIGNED NOT NULL,
  member_id          BIGINT UNSIGNED NOT NULL,
  amount             DECIMAL(12,2) NOT NULL,
  method             ENUM('mpesa','cash','bank') NOT NULL DEFAULT 'mpesa',
  reference          VARCHAR(50)  NULL,
  contribution_date  DATE NOT NULL,
  notes              VARCHAR(255) NULL,
  recorded_by        BIGINT UNSIGNED NULL,
  created_at         TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at         TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  CONSTRAINT contributions_chama_id_foreign    FOREIGN KEY (chama_id)    REFERENCES chamas (id),
  CONSTRAINT contributions_member_id_foreign   FOREIGN KEY (member_id)   REFERENCES members (id),
  CONSTRAINT contributions_recorded_by_foreign FOREIGN KEY (recorded_by) REFERENCES members (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Flat interest: total_due = principal * (1 + interest_rate / 100).
CREATE TABLE IF NOT EXISTS loans (
  id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  chama_id       BIGINT UNSIGNED NOT NULL,
  member_id      BIGINT UNSIGNED NOT NULL,
  principal      DECIMAL(12,2) NOT NULL,
  interest_rate  DECIMAL(5,2)  NOT NULL,
  total_due      DECIMAL(12,2) NOT NULL,
  purpose        VARCHAR(255) NULL,
  status         ENUM('pending','active','cleared','rejected','defaulted') NOT NULL DEFAULT 'pending',
  applied_at     DATE NOT NULL,
  issue_date     DATE NULL,
  due_date       DATE NULL,
  approved_by    BIGINT UNSIGNED NULL,
  recorded_by    BIGINT UNSIGNED NULL,
  created_at     TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  CONSTRAINT loans_chama_id_foreign    FOREIGN KEY (chama_id)    REFERENCES chamas (id),
  CONSTRAINT loans_member_id_foreign   FOREIGN KEY (member_id)   REFERENCES members (id),
  CONSTRAINT loans_approved_by_foreign FOREIGN KEY (approved_by) REFERENCES members (id) ON DELETE SET NULL,
  CONSTRAINT loans_recorded_by_foreign FOREIGN KEY (recorded_by) REFERENCES members (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Belongs to a chama through its loan.
CREATE TABLE IF NOT EXISTS loan_repayments (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  loan_id       BIGINT UNSIGNED NOT NULL,
  amount        DECIMAL(12,2) NOT NULL,
  method        ENUM('mpesa','cash','bank') NOT NULL DEFAULT 'mpesa',
  reference     VARCHAR(50) NULL,
  payment_date  DATE NOT NULL,
  recorded_by   BIGINT UNSIGNED NULL,
  created_at    TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  CONSTRAINT loan_repayments_loan_id_foreign     FOREIGN KEY (loan_id)     REFERENCES loans (id)   ON DELETE CASCADE,
  CONSTRAINT loan_repayments_recorded_by_foreign FOREIGN KEY (recorded_by) REFERENCES members (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS fines (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  chama_id     BIGINT UNSIGNED NOT NULL,
  member_id    BIGINT UNSIGNED NOT NULL,
  reason       VARCHAR(255) NOT NULL,
  amount       DECIMAL(12,2) NOT NULL,
  fine_date    DATE NOT NULL,
  status       ENUM('unpaid','paid','waived') NOT NULL DEFAULT 'unpaid',
  paid_date    DATE NULL,
  recorded_by  BIGINT UNSIGNED NULL,
  created_at   TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at   TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  CONSTRAINT fines_chama_id_foreign    FOREIGN KEY (chama_id)    REFERENCES chamas (id),
  CONSTRAINT fines_member_id_foreign   FOREIGN KEY (member_id)   REFERENCES members (id),
  CONSTRAINT fines_recorded_by_foreign FOREIGN KEY (recorded_by) REFERENCES members (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS expenses (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  chama_id      BIGINT UNSIGNED NOT NULL,
  category      VARCHAR(60)  NOT NULL,
  description   VARCHAR(255) NULL,
  amount        DECIMAL(12,2) NOT NULL,
  expense_date  DATE NOT NULL,
  receipt_ref   VARCHAR(50) NULL,
  recorded_by   BIGINT UNSIGNED NULL,
  created_at    TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  CONSTRAINT expenses_chama_id_foreign    FOREIGN KEY (chama_id)    REFERENCES chamas (id),
  CONSTRAINT expenses_recorded_by_foreign FOREIGN KEY (recorded_by) REFERENCES members (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS meetings (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  chama_id      BIGINT UNSIGNED NOT NULL,
  title         VARCHAR(120) NOT NULL,
  meeting_date  DATE NOT NULL,
  venue         VARCHAR(120) NULL,
  agenda        TEXT NULL,
  minutes       TEXT NULL,
  created_by    BIGINT UNSIGNED NULL,
  created_at    TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  CONSTRAINT meetings_chama_id_foreign   FOREIGN KEY (chama_id)   REFERENCES chamas (id),
  CONSTRAINT meetings_created_by_foreign FOREIGN KEY (created_by) REFERENCES members (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Belongs to a chama through its meeting.
CREATE TABLE IF NOT EXISTS attendance (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  meeting_id  BIGINT UNSIGNED NOT NULL,
  member_id   BIGINT UNSIGNED NOT NULL,
  status      ENUM('present','absent','apology','late') NOT NULL DEFAULT 'present',
  created_at  TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY attendance_meeting_id_member_id_unique (meeting_id, member_id),
  CONSTRAINT attendance_meeting_id_foreign FOREIGN KEY (meeting_id) REFERENCES meetings (id) ON DELETE CASCADE,
  CONSTRAINT attendance_member_id_foreign  FOREIGN KEY (member_id)  REFERENCES members (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Payment and meeting reminders. member_id NULL means the whole chama.
CREATE TABLE IF NOT EXISTS reminders (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  chama_id    BIGINT UNSIGNED NOT NULL,
  member_id   BIGINT UNSIGNED NULL,
  type        ENUM('payment','meeting','loan','general') NOT NULL DEFAULT 'general',
  message     VARCHAR(255) NOT NULL,
  send_at     DATETIME NULL,
  sent_at     DATETIME NULL,
  read_at     DATETIME NULL,
  created_by  BIGINT UNSIGNED NULL,
  created_at  TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  CONSTRAINT reminders_chama_id_foreign   FOREIGN KEY (chama_id)   REFERENCES chamas (id),
  CONSTRAINT reminders_member_id_foreign  FOREIGN KEY (member_id)  REFERENCES members (id) ON DELETE CASCADE,
  CONSTRAINT reminders_created_by_foreign FOREIGN KEY (created_by) REFERENCES members (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
