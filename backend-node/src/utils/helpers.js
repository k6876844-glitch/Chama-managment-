const crypto = require('crypto');
const db = require('../config/db');

const ROLES = ['chairperson', 'treasurer', 'secretary', 'member'];
const OFFICIALS = ['chairperson', 'treasurer', 'secretary'];

const isOfficial = user => OFFICIALS.includes(user.role);

// Ordinary members only ever see their own records; officials may filter by ?member_id.
function scopedMemberId(req) {
  if (!isOfficial(req.user)) return req.user.id;
  return req.query.member_id ? Number(req.query.member_id) : null;
}

// Returns a 422 body if any required field is missing, otherwise null.
function requireFields(body, fields) {
  const errors = {};
  for (const field of fields) {
    if (body[field] === undefined || body[field] === null || body[field] === '') {
      errors[field] = [`The ${field.replace(/_/g, ' ')} field is required.`];
    }
  }
  return Object.keys(errors).length ? { message: 'Please fill in all required fields', errors } : null;
}

// Copies only the allowed fields from the request body.
function pick(body, fields) {
  const out = {};
  for (const field of fields) if (body[field] !== undefined) out[field] = body[field];
  return out;
}

// Builds " WHERE a = ? AND b >= ?" from [[sql, value], ...], skipping filters with no value.
function where(filters) {
  const active = filters.filter(([, value]) => value !== undefined && value !== null && value !== '');
  return {
    sql: active.length ? ' WHERE ' + active.map(([sql]) => sql).join(' AND ') : '',
    params: active.map(([, value]) => value),
  };
}

const today = () => new Date().toISOString().slice(0, 10);

/* ---------- Chamas ---------- */

// Every query is limited to the logged-in member's chama, taken from their login token.
const chamaOf = req => req.user.chama_id;

async function getChama(id) {
  const [rows] = await db.query('SELECT * FROM chamas WHERE id = ?', [id]);
  return rows[0];
}

// Short join code without look-alike characters (0/O, 1/I/L), e.g. "K7P3QX".
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function newChamaCode(length = 6) {
  return Array.from(crypto.randomBytes(length), b => CODE_CHARS[b % CODE_CHARS.length]).join('');
}

// A join code no chama is using yet. `conn` may be the pool or a connection inside a transaction.
async function unusedChamaCode(conn = db) {
  for (;;) {
    const code = newChamaCode();
    const [rows] = await conn.query('SELECT 1 FROM chamas WHERE code = ?', [code]);
    if (!rows.length) return code;
  }
}

// Throws a 422 unless every id is a member of this chama. Guards member_id values sent in request bodies,
// so nobody can record a contribution, fine, loan or attendance mark against another chama's member.
async function assertMembersInChama(chamaId, ids) {
  const unique = [...new Set(ids.map(Number))];
  if (!unique.length) return;
  const [rows] = await db.query('SELECT id FROM members WHERE chama_id = ? AND id IN (?)', [chamaId, unique]);
  if (rows.length !== unique.length) {
    throw Object.assign(new Error('The member you chose is not part of this chama'), { status: 422 });
  }
}

// Member numbers count up within each chama: M001, M002, ...
async function assignMemberNo(conn, chamaId, memberId) {
  const [[{ next }]] = await conn.query(`SELECT COALESCE(MAX(CAST(SUBSTRING(member_no, 2) AS UNSIGNED)), 0) + 1 AS next
    FROM members WHERE chama_id = ? AND member_no REGEXP '^M[0-9]+$'`, [chamaId]);
  await conn.query('UPDATE members SET member_no = ? WHERE id = ?', [`M${String(next).padStart(3, '0')}`, memberId]);
}

module.exports = {
  ROLES, OFFICIALS, isOfficial, scopedMemberId, requireFields, pick, where, today,
  chamaOf, getChama, newChamaCode, unusedChamaCode, assertMembersInChama, assignMemberNo,
};
