const bcrypt = require('bcryptjs');
const db = require('../config/db');
const { ROLES, isOfficial, requireFields, pick, today, chamaOf, assignMemberNo } = require('../utils/helpers');

const MEMBER_FIELDS = 'id, chama_id, member_no, full_name, phone, email, id_number, role, status, joined_at, created_at';
const EDITABLE = ['full_name', 'phone', 'email', 'id_number', 'role', 'status', 'joined_at'];

async function findMember(chamaId, id) {
  const [rows] = await db.query(`SELECT ${MEMBER_FIELDS} FROM members WHERE id = ? AND chama_id = ?`, [id, chamaId]);
  return rows[0];
}

// Inserts a member into a chama and gives them the next member number there.
// The chama row is locked so two sign-ups at the same moment cannot get the same number.
async function insertMember(chamaId, data, conn = null) {
  const own = !conn;
  if (own) {
    conn = await db.getConnection();
    await conn.beginTransaction();
  }
  try {
    await conn.query('SELECT id FROM chamas WHERE id = ? FOR UPDATE', [chamaId]);
    const [result] = await conn.query('INSERT INTO members SET ?', [{ ...data, chama_id: chamaId }]);
    await assignMemberNo(conn, chamaId, result.insertId);
    if (own) await conn.commit();
    return result.insertId;
  } catch (err) {
    if (own) await conn.rollback();
    throw err;
  } finally {
    if (own) conn.release();
  }
}

async function list(req, res) {
  const [rows] = await db.query(`SELECT ${MEMBER_FIELDS} FROM members WHERE chama_id = ? ORDER BY full_name`, [chamaOf(req)]);
  res.json(rows);
}

async function show(req, res) {
  const id = Number(req.params.id);
  if (!isOfficial(req.user) && id !== req.user.id) {
    return res.status(403).json({ message: 'You can only view your own profile' });
  }
  const member = await findMember(chamaOf(req), id);
  if (!member) return res.status(404).json({ message: 'Member not found' });
  res.json(member);
}

async function create(req, res) {
  const body = req.body || {};
  const invalid = requireFields(body, ['full_name', 'phone', 'password']);
  if (invalid) return res.status(422).json(invalid);
  if (String(body.password).length < 6) {
    return res.status(422).json({ message: 'Password must be at least 6 characters' });
  }

  const data = pick(body, EDITABLE);
  data.role = data.role || 'member';
  if (!ROLES.includes(data.role)) return res.status(422).json({ message: 'Unknown role' });
  if (data.role !== 'member' && req.user.role !== 'chairperson') {
    return res.status(403).json({ message: 'Only the chairperson can assign official roles' });
  }
  data.joined_at = data.joined_at || today();
  data.password = await bcrypt.hash(String(body.password), 10);

  const id = await insertMember(chamaOf(req), data);
  res.status(201).json(await findMember(chamaOf(req), id));
}

async function update(req, res) {
  const body = req.body || {};
  const existing = await findMember(chamaOf(req), req.params.id);
  if (!existing) return res.status(404).json({ message: 'Member not found' });

  const data = pick(body, EDITABLE);
  if (data.role && !ROLES.includes(data.role)) return res.status(422).json({ message: 'Unknown role' });
  if (data.role && data.role !== existing.role && req.user.role !== 'chairperson') {
    return res.status(403).json({ message: 'Only the chairperson can change roles' });
  }
  if (existing.id === req.user.id && data.role && data.role !== existing.role) {
    return res.status(422).json({ message: 'You cannot change your own role. Make someone else chairperson first, then ask them to change yours.' });
  }
  if (body.password) {
    if (String(body.password).length < 6) {
      return res.status(422).json({ message: 'Password must be at least 6 characters' });
    }
    data.password = await bcrypt.hash(String(body.password), 10);
  }
  if (Object.keys(data).length) {
    await db.query('UPDATE members SET ? WHERE id = ? AND chama_id = ?', [data, existing.id, chamaOf(req)]);
  }
  res.json(await findMember(chamaOf(req), existing.id));
}

// Members are never deleted, so their financial history stays intact.
async function deactivate(req, res) {
  if (Number(req.params.id) === req.user.id) {
    return res.status(422).json({ message: 'You cannot deactivate your own account' });
  }
  const [result] = await db.query(
    "UPDATE members SET status = 'inactive' WHERE id = ? AND chama_id = ?", [req.params.id, chamaOf(req)]);
  if (!result.affectedRows) return res.status(404).json({ message: 'Member not found' });
  res.json(await findMember(chamaOf(req), req.params.id));
}

module.exports = { MEMBER_FIELDS, findMember, insertMember, list, show, create, update, deactivate };
