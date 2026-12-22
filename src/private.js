// Which notes stay out of reach of AI agents, and which ones look as if they should.
const yes = (v) => !/^(|false|no|0|off)$/i.test(String(v ?? '').trim());
export const isPrivate = (n) => yes(n.extra?.private);
const settled = (n) => n.extra?.private !== undefined; // the person has already decided

function luhn(digits) {
  let sum = 0;
  [...digits].reverse().forEach((c, i) => { let d = +c; if (i % 2) { d *= 2; if (d > 9) d -= 9; } sum += d; });
  return sum % 10 === 0;
}
const D = [[0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 2, 3, 4, 0, 6, 7, 8, 9, 5], [2, 3, 4, 0, 1, 7, 8, 9, 5, 6], [3, 4, 0, 1, 2, 8, 9, 5, 6, 7], [4, 0, 1, 2, 3, 9, 5, 6, 7, 8], [5, 9, 8, 7, 6, 0, 4, 3, 2, 1], [6, 5, 9, 8, 7, 1, 0, 4, 3, 2], [7, 6, 5, 9, 8, 2, 1, 0, 4, 3], [8, 7, 6, 5, 9, 3, 2, 1, 0, 4], [9, 8, 7, 6, 5, 4, 3, 2, 1, 0]];
const P = [[0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 5, 7, 6, 2, 8, 3, 0, 9, 4], [5, 8, 0, 3, 7, 9, 6, 1, 4, 2], [8, 9, 1, 6, 0, 4, 3, 5, 2, 7], [9, 4, 5, 3, 1, 2, 6, 8, 7, 0], [4, 2, 8, 6, 5, 7, 3, 9, 0, 1], [2, 7, 9, 3, 8, 0, 6, 4, 1, 5], [7, 0, 4, 6, 9, 1, 3, 2, 5, 8]];
const verhoeff = (digits) => [...digits].reverse().reduce((c, x, i) => D[c][P[i % 8][+x]], 0) === 0; // the check digit in Aadhaar numbers

const KEYS = /-----BEGIN [A-Z ]*PRIVATE KEY|\b(?:AKIA|ASIA)[0-9A-Z]{16}\b|\bgh[opusr]_\w{30,}|\bgithub_pat_\w{30,}|\bsk-[\w-]{24,}|\bAIza[\w-]{35}|\bya29\.[\w-]{20,}|\bxox[abprs]-[\w-]{10,}|\bhf_\w{30,}|\bnpm_\w{36}|\bglpat-[\w-]{20}|\b[rs]k_(?:live|test)_\w{16,}|\beyJ[\w-]{10,}\.eyJ[\w-]{10,}\./;
const LABEL = /\b(?:pass ?word|passwd|pwd|passcode|pass ?phrase|api[ _-]?key|access[ _-]?key|secret(?:[ _-]?key)?|auth[ _-]?token|access[ _-]?token|recovery[ _-]?codes?|backup[ _-]?codes?|login)\b\s*(?:\([^)]*\)\s*)?(:|=|->|\bis\b)\s*["'`*]*([^\s"'`*]+)(.*)/i;
const PIN = /\b(?:pin|cvv|cvc|otp|upi pin|mpin|door code|alarm code|gate code)\b[^\n\d]{0,14}\b\d{3,8}\b/i;

/** Names what a text seems to hold ("a password"), or null. It would rather ask once too often than miss one. */
export function secretIn(text) {
  const t = String(text ?? '');
  if (KEYS.test(t)) return 'an access key';
  if (/\b[a-z][a-z+]*:\/\/[^\s/:@]+:[^\s/@]+@/i.test(t)) return 'a password';
  for (const line of t.split('\n')) {
    const m = line.match(LABEL);
    if (m) {
      const [, how, value, rest] = m, coded = /\d/.test(value) || /[^\w.,;!?'’)-]/.test(value) || /[a-z][A-Z]/.test(value);
      if (value.length >= 4 && (coded || (how !== 'is' && !/^is$/i.test(how) && !rest.trim() && value.length >= 6))) return 'a password';
    }
    if (PIN.test(line)) return 'a PIN or code';
    if (/\b(?:seed|recovery|secret) phrase\b|\bmnemonic\b/i.test(line) && /(?:\b[a-z]{3,8}\b[\s,]+){11,}[a-z]{3,8}\b/.test(t)) return 'a recovery phrase';
  }
  for (const [raw] of t.matchAll(/(?<![\d.])\d(?:[ -]?\d){11,18}(?![\d.])/g)) {
    const d = raw.replace(/\D/g, '');
    if (d.length >= 13 && /^[3-6]/.test(d) && luhn(d)) return 'a card number';
    if (d.length === 12 && /^[2-9]/.test(d) && verhoeff(d)) return 'an ID number';
  }
  if (/\b[A-Z]{3}[ABCFGHJLPT][A-Z]\d{4}[A-Z]\b/.test(t)) return 'an ID number';
  return null;
}
export const secretInNote = (n) => secretIn(`${n.title}\n${n.source}\n${n.link}\n${n.tags.join(' ')}\n${n.body}`);

/** Notes that look risky and nobody has decided about yet. */
export const needsReview = (n) => (settled(n) ? null : secretInNote(n));
/** True when agents and the terminal command must not see this note. */
export const heldBack = (n) => isPrivate(n) || !!needsReview(n);
