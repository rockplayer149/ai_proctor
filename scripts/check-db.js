const SQL = require('sql.js');
const fs = require('fs');
(async () => {
  const s = await SQL();
  const b = fs.readFileSync('data/examguard.db');
  const d = new s.Database(b);
  const r = d.exec("SELECT id, email, role, force_password_change, length(password_hash) as hash_len FROM users");
  console.log(JSON.stringify(r, null, 2));
  d.close();
})();
