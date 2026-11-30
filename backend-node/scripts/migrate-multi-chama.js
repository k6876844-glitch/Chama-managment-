// Upgrades a single-chama database to the multi-chama schema.
// Existing members and records are moved into one chama, named from the old settings table.
// Usage: npm run migrate      (safe to run more than once; finished steps are skipped)
require('dotenv').config();

const db = require('../src/config/db');
const { newChamaCode } = require('../src/utils/helpers');

// Tables that get their own chama_id. loan_repayments and attendance belong to a chama through their loan or meeting.
const TABLES = ['members', 'contributions', 'loans', 'fines', 'expenses', 'meetings', 'reminders'];

async function columnExists(table, column) {
  const [rows] = await db.query(
    'SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?', [table, column]);
  return rows.length > 0;
}

async function tableExists(table) {
  const [rows] = await db.query(
    'SELECT 1 FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?', [table]);
  return rows.length > 0;
}

// Single-column unique indexes on members (old global phone / email / member_no uniqueness).
async function singleColumnUniques(table) {
  const [rows] = await db.query(`SELECT INDEX_NAME AS name, GROUP_CONCAT(COLUMN_NAME) AS cols
    FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND NON_UNIQUE = 0 AND INDEX_NAME <> 'PRIMARY'
    GROUP BY INDEX_NAME`, [table]);
  return rows.filter(r => !r.cols.includes(','));
}

async function setting(name, fallback) {
  if (!(await tableExists('settings'))) return fallback;
  const [rows] = await db.query('SELECT value FROM settings WHERE name = ?', [name]);
  return rows[0] ? rows[0].value : fallback;
}

async function main() {
  await db.query(`CREATE TABLE IF NOT EXISTS chamas (
    id                   BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    name                 VARCHAR(120)  NOT NULL,
    code                 VARCHAR(12)   NOT NULL,
    contribution_amount  DECIMAL(12,2) NOT NULL DEFAULT 1000,
    loan_interest_rate   DECIMAL(5,2)  NOT NULL DEFAULT 10,
    created_at           TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at           TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY chamas_code_unique (code)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);

  let [[first]] = await db.query('SELECT * FROM chamas ORDER BY id LIMIT 1');
  if (!first) {
    const [result] = await db.query('INSERT INTO chamas SET ?', [{
      name: await setting('chama_name', 'My Chama'),
      code: newChamaCode(),
      contribution_amount: Number(await setting('contribution_amount', 1000)),
      loan_interest_rate: Number(await setting('loan_interest_rate', 10)),
    }]);
    [[first]] = await db.query('SELECT * FROM chamas WHERE id = ?', [result.insertId]);
    console.log(`Created chama "${first.name}" (join code ${first.code}) for the existing records.`);
  }

  for (const table of TABLES) {
    if (await columnExists(table, 'chama_id')) continue;
    await db.query(`ALTER TABLE \`${table}\` ADD COLUMN chama_id BIGINT UNSIGNED NULL AFTER id`);
    await db.query(`UPDATE \`${table}\` SET chama_id = ?`, [first.id]);
    await db.query(`ALTER TABLE \`${table}\` MODIFY chama_id BIGINT UNSIGNED NOT NULL,
      ADD CONSTRAINT \`${table}_chama_id_foreign\` FOREIGN KEY (chama_id) REFERENCES chamas (id)`);
    console.log(`Added chama_id to ${table}.`);
  }

  // Phone, email and member number become unique per chama instead of across the whole system.
  const uniques = await singleColumnUniques('members');
  for (const index of uniques.filter(i => ['phone', 'email', 'member_no'].includes(i.cols))) {
    await db.query(`ALTER TABLE members DROP INDEX \`${index.name}\``);
    console.log(`Dropped global unique index ${index.name}.`);
  }
  const [existing] = await db.query(
    "SELECT DISTINCT INDEX_NAME AS name FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'members'");
  const has = new Set(existing.map(r => r.name));
  const wanted = [
    ['members_chama_member_no_unique', 'UNIQUE KEY', '(chama_id, member_no)'],
    ['members_chama_phone_unique', 'UNIQUE KEY', '(chama_id, phone)'],
    ['members_chama_email_unique', 'UNIQUE KEY', '(chama_id, email)'],
    ['members_phone_index', 'KEY', '(phone)'],
  ];
  for (const [name, kind, cols] of wanted) {
    if (has.has(name)) continue;
    await db.query(`ALTER TABLE members ADD ${kind} \`${name}\` ${cols}`);
    console.log(`Added index ${name}.`);
  }

  // The settings table is replaced by columns on chamas. It is left in place, unused, rather than deleted.
  console.log('Multi-chama migration finished.');
  await db.end();
}

main().catch(async err => {
  console.error(err.message);
  await db.end().catch(() => {});
  process.exit(1);
});
