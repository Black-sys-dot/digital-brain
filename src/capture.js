import '@fontsource-variable/oxanium/wght.css';
import '@fontsource-variable/figtree/wght.css';
import './capture.css';
import { readThought } from './thought.js';
import { secretIn } from './private.js';

const $ = (s) => document.querySelector(s), form = $('#box'), text = $('#thought'), hint = $('#hint');
const where = () => form.elements.to.value;
let busy = false;

function look() {
  const { tags, title } = readThought(text.value), risk = secretIn(text.value);
  hint.className = risk ? 'risk' : '';
  hint.textContent = !text.value.trim() ? '' : risk ? `Looks like ${risk}, so AI agents won’t see it.${where() === 'today' ? ' It will be a note of its own.' : ''}` : where() === 'today' ? 'Goes on today’s page' : [title, ...tags.map((t) => `#${t}`)].join('  ');
}
form.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (busy) return;
  if (!text.value.trim()) return window.capture.close();
  busy = true;
  try { await window.capture.save({ text: text.value, today: where() === 'today' }); form.classList.add('saved'); setTimeout(() => window.capture.close(), 420); }
  catch (err) { busy = false; hint.className = 'risk'; hint.textContent = `Could not save: ${String(err.message).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')}`; }
});
addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { e.preventDefault(); window.capture.close(); }
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); }
  if (e.key === 'Tab') { e.preventDefault(); form.elements.to.value = where() === 'new' ? 'today' : 'new'; look(); text.focus(); }
});
// Clicking away closes an empty box, but never one with words in it.
addEventListener('blur', () => { if (!text.value.trim() && !busy) window.capture.close(); });
form.addEventListener('change', () => { look(); text.focus(); });
text.addEventListener('input', look);
text.focus();
