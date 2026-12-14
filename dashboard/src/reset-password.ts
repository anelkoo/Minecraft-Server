// Forgotten password or lost phone: docker exec mcserver-dashboard-1 node src/reset-password.ts <name>
import { randomBytes } from 'node:crypto';
import { accounts, dropTotp, setPassword } from './accounts.ts';

const user = accounts().users.find(u => u.name.toLowerCase() === process.argv[2]?.toLowerCase());
if (!user) {
  console.error(`Nutzer nicht gefunden. Vorhanden: ${accounts().users.map(u => u.name).join(', ') || 'keiner'}`);
  process.exit(1);
}
const password = randomBytes(9).toString('base64url');
const had2fa = !!user.totp;
if (had2fa) dropTotp(user.id);
await setPassword(user.id, password);
console.log(`Neues Passwort für ${user.name}: ${password}${had2fa ? ' (Zwei-Faktor-Anmeldung ist aus)' : ''}`);
