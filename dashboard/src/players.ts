// The console command for a player action. rcon-cli gets it as one argument, so only line breaks
// and other control characters could smuggle something in.
const ACTIONS = ['whitelist add', 'whitelist remove', 'op', 'deop', 'kick', 'ban', 'pardon'];
const bad = (message: string) => Object.assign(new Error(message), { status: 400 });

// rcon answers 200 even when the command did nothing. Only known refusals are matched, never success texts:
// plugins reword those.
const REFUSED = /^(That player does not exist|Player is (already|not) whitelisted|Nothing changed\.|No player was found)/;
export const refused = (output: string) => REFUSED.test(output);

export function playerCommand(action: unknown, name: unknown, reason: unknown = '') {
  if (!ACTIONS.includes(action as string)) throw bad('Unbekannte Aktion');
  if (typeof name !== 'string' || !/^\w{3,16}$/.test(name)) throw bad('Ungültiger Spielername');
  const why = typeof reason === 'string' ? reason.trim() : '';
  if (why.length > 100 || /[\x00-\x1f\x7f]/.test(why)) throw bad('Der Grund darf höchstens 100 Zeichen haben, ohne Zeilenumbruch');
  return why && (action === 'kick' || action === 'ban') ? `${action} ${name} ${why}` : `${action} ${name}`;
}
