const db = require('../config/db');
const { isOfficial, pick, chamaOf, getChama, unusedChamaCode } = require('../utils/helpers');

// What a member may see about their chama. The join code is shown only to officials, who share it.
function chamaInfo(chama, member) {
  const info = {
    id: chama.id,
    name: chama.name,
    contribution_amount: Number(chama.contribution_amount),
    loan_interest_rate: Number(chama.loan_interest_rate),
    created_at: chama.created_at,
  };
  if (isOfficial(member)) info.code = chama.code;
  return info;
}

async function show(req, res) {
  const chama = await getChama(chamaOf(req));
  if (!chama) return res.status(404).json({ message: 'Chama not found' });
  const [[counts]] = await db.query(
    "SELECT COUNT(*) AS members, COALESCE(SUM(status = 'active'), 0) AS active_members FROM members WHERE chama_id = ?",
    [chama.id]);
  res.json({ ...chamaInfo(chama, req.user), members: Number(counts.members), active_members: Number(counts.active_members) });
}

// Chairperson only: rename the chama or change its contribution amount and standard loan interest rate.
async function update(req, res) {
  const data = pick(req.body || {}, ['name', 'contribution_amount', 'loan_interest_rate']);
  if (data.name !== undefined) {
    data.name = String(data.name).trim();
    if (data.name.length < 3) return res.status(422).json({ message: 'Give the chama a name of at least 3 characters' });
  }
  if (data.contribution_amount !== undefined && !(Number(data.contribution_amount) >= 0)) {
    return res.status(422).json({ message: 'Contribution amount cannot be negative' });
  }
  if (data.loan_interest_rate !== undefined) {
    const rate = Number(data.loan_interest_rate);
    if (!(rate >= 0 && rate <= 100)) return res.status(422).json({ message: 'Enter an interest rate between 0 and 100' });
  }
  if (Object.keys(data).length) await db.query('UPDATE chamas SET ? WHERE id = ?', [data, chamaOf(req)]);
  return show(req, res);
}

// Chairperson only: issue a new join code, for example after the old one was shared too widely.
// Existing members are not affected; only new sign-ups need the new code.
async function newCode(req, res) {
  await db.query('UPDATE chamas SET code = ? WHERE id = ?', [await unusedChamaCode(), chamaOf(req)]);
  return show(req, res);
}

module.exports = { chamaInfo, show, update, newCode };
