const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../config/db');
const { requireFields, today, unusedChamaCode } = require('../utils/helpers');
const { MEMBER_FIELDS, insertMember } = require('./members.controller');
const { chamaInfo } = require('./chama.controller');

// The logged-in member plus the chama they are logged in to. Sent after login and by GET /auth/me,
// so the app can always show who is logged in, with what role, in which chama.
async function sessionUser(memberId) {
  const [[member]] = await db.query(`SELECT ${MEMBER_FIELDS} FROM members WHERE id = ?`, [memberId]);
  if (!member) return null;
  const [[chama]] = await db.query('SELECT * FROM chamas WHERE id = ?', [member.chama_id]);
  return { ...member, chama: chamaInfo(chama, member) };
}

function signToken(member) {
  return jwt.sign({ id: member.id, role: member.role, chama_id: member.chama_id }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN || '8h',
  });
}

async function startSession(res, memberId, status = 200) {
  const user = await sessionUser(memberId);
  res.status(status).json({ token: signToken(user), user });
}

// Body: { phone, password, chama_id? }. One phone number can belong to several chamas. When the password
// matches more than one of them and no chama_id was sent, the reply lists those chamas so the person can pick.
async function login(req, res) {
  const body = req.body || {};
  const invalid = requireFields(body, ['phone', 'password']);
  if (invalid) return res.status(422).json(invalid);

  const [rows] = await db.query(`SELECT m.id, m.password, m.status, m.role, c.id AS chama_id, c.name AS chama_name
    FROM members m JOIN chamas c ON c.id = m.chama_id
    WHERE m.phone = ? ORDER BY c.name`, [String(body.phone).trim()]);
  const matches = [];
  for (const row of rows) {
    if (await bcrypt.compare(String(body.password), row.password)) matches.push(row);
  }
  const chosen = body.chama_id ? matches.filter(m => m.chama_id === Number(body.chama_id)) : matches;
  if (!chosen.length) return res.status(401).json({ message: 'Wrong phone number or password' });

  if (chosen.length > 1) {
    return res.json({
      choose_chama: true,
      chamas: chosen.map(m => ({ id: m.chama_id, name: m.chama_name, role: m.role, status: m.status })),
    });
  }
  if (chosen[0].status !== 'active') {
    return res.status(403).json({ message: 'This account has been deactivated' });
  }
  return startSession(res, chosen[0].id);
}

function checkPerson(body) {
  if (String(body.password).length < 6) return 'Password must be at least 6 characters';
  return null;
}

function personData(body, role) {
  return {
    full_name: String(body.full_name).trim(),
    phone: String(body.phone).trim(),
    email: body.email ? String(body.email).trim() : null,
    id_number: body.id_number ? String(body.id_number).trim() : null,
    role,
    joined_at: today(),
  };
}

// Self sign-up into an existing chama, using the join code the chama's officials share.
// New accounts are always ordinary members: only the chairperson can give someone an official role later.
async function register(req, res) {
  const body = req.body || {};
  const invalid = requireFields(body, ['chama_code', 'full_name', 'phone', 'password']);
  if (invalid) return res.status(422).json(invalid);
  const problem = checkPerson(body);
  if (problem) return res.status(422).json({ message: problem });

  const [[chama]] = await db.query('SELECT * FROM chamas WHERE code = ?', [String(body.chama_code).trim().toUpperCase()]);
  if (!chama) return res.status(422).json({ message: 'No chama has that join code. Check it with your chama officials.' });

  const data = personData(body, 'member');
  const [taken] = await db.query(
    'SELECT phone, email FROM members WHERE chama_id = ? AND (phone = ? OR (email IS NOT NULL AND email = ?))',
    [chama.id, data.phone, data.email]);
  if (taken.some(m => m.phone === data.phone)) {
    return res.status(422).json({ message: `You are already a member of ${chama.name}. Please log in.` });
  }
  if (taken.length) return res.status(422).json({ message: `Someone in ${chama.name} already uses this email` });

  data.password = await bcrypt.hash(String(body.password), 10);
  const id = await insertMember(chama.id, data);
  return startSession(res, id, 201);
}

// Starts a new chama. The person who creates it becomes its chairperson.
async function createChama(req, res) {
  const body = req.body || {};
  const invalid = requireFields(body, ['chama_name', 'full_name', 'phone', 'password']);
  if (invalid) return res.status(422).json(invalid);
  const problem = checkPerson(body);
  if (problem) return res.status(422).json({ message: problem });
  const name = String(body.chama_name).trim();
  if (name.length < 3) return res.status(422).json({ message: 'Give the chama a name of at least 3 characters' });

  const data = personData(body, 'chairperson');
  data.password = await bcrypt.hash(String(body.password), 10);

  const conn = await db.getConnection();
  let memberId;
  try {
    await conn.beginTransaction();
    const [chama] = await conn.query('INSERT INTO chamas SET ?', [{ name, code: await unusedChamaCode(conn) }]);
    memberId = await insertMember(chama.insertId, data, conn);
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
  return startSession(res, memberId, 201);
}

async function me(req, res) {
  const user = await sessionUser(req.user.id);
  if (!user || user.chama_id !== req.user.chama_id) return res.status(401).json({ message: 'Please log in first' });
  res.json(user);
}

// JWTs are stateless, so logging out is just the frontend forgetting the token.
async function logout(req, res) {
  res.json({ message: 'Logged out' });
}

module.exports = { login, register, createChama, me, logout };
