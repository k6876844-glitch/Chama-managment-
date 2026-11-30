// Creates a new chama with its first chairperson, from the command line.
// (People can also do this themselves from the app's "Create a chama" screen.)
// Usage: npm run create-admin -- "Jane Wanjiru" 0712345678 secret123 "Umoja Chama"
require('dotenv').config();

const bcrypt = require('bcryptjs');
const db = require('../src/config/db');
const { unusedChamaCode } = require('../src/utils/helpers');
const { insertMember } = require('../src/controllers/members.controller');

async function main() {
  const [fullName, phone, password, chamaName] = process.argv.slice(2);
  if (!fullName || !phone || !password || password.length < 6 || !chamaName) {
    console.error('Usage: npm run create-admin -- "Full Name" <phone> <password of 6+ characters> "Chama name"');
    process.exit(1);
  }

  const code = await unusedChamaCode();
  const [chama] = await db.query('INSERT INTO chamas SET ?', [{ name: chamaName, code }]);
  await insertMember(chama.insertId, {
    full_name: fullName,
    phone,
    role: 'chairperson',
    password: await bcrypt.hash(password, 10),
    joined_at: new Date().toISOString().slice(0, 10),
  });
  console.log(`Chama "${chamaName}" created with join code ${code}.`);
  console.log(`Chairperson ${fullName} can log in with phone ${phone}.`);
  await db.end();
}

main().catch(err => {
  console.error(err.message);
  process.exit(1);
});
