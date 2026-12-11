// Who may call what. Everything that isn't named here needs a login.
export type Rule = 'public' | 'user';

const PUBLIC = [['GET', '/healthz'], ['GET', '/api/me'], ['POST', '/api/setup'], ['POST', '/api/login']];

export function ruleFor(method: string, path: string): Rule {
  const p = path.toLowerCase().replace(/\/+$/, '');
  return PUBLIC.some(([m, route]) => m === (method === 'HEAD' ? 'GET' : method) && route === p) ? 'public' : 'user';
}
