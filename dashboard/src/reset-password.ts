// Forgotten password: docker exec mcserver-dashboard-1 node src/reset-password.ts <name>
import { randomBytes } from 'node:crypto';
import { accounts, setPassword } from './accounts.ts';

const user = accounts().users.find(u => u.name.toLowerCase() === process.argv[2]?.toLowerCase());
if (!user) {
  console.error(`Nutzer nicht gefunden. Vorhanden: ${accounts().users.map(u => u.name).join(', ') || 'keiner'}`);
  process.exit(1);
}
const password = randomBytes(9).toString('base64url');
await setPassword(user.id, password);
console.log(`Neues Passwort für ${user.name}: ${password}`);
