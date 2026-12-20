/** The same minimum the local sign-in lock uses; Supabase may ask for more. */
export const MIN_PASSWORD_LENGTH = 8;

/** Problem with a new password and its repeat, or null when fine. */
export function newPasswordProblems(password: string, repeat: string): { password?: string; repeat?: string } | null {
  const out: { password?: string; repeat?: string } = {};
  if (password.length < MIN_PASSWORD_LENGTH) out.password = `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
  if (repeat !== password) out.repeat = 'The two passwords are not the same. Type it again.';
  return Object.keys(out).length ? out : null;
}
