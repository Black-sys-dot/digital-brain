// Choices about looks, kept on this computer.
const START = { skin: '#c98d63', hair: '#241a1a', hoodie: '#e8a33a', light: 'clock' };
let now = { ...START };
try { now = { ...now, ...JSON.parse(localStorage.getItem('looks') || '{}') }; } catch { /* unreadable: start afresh */ }
export const looks = () => now;
export function setLooks(change) { now = { ...now, ...change }; localStorage.setItem('looks', JSON.stringify(now)); return now; }

export const CHOICES = {
  skin: ['#f1c9a5', '#dba578', '#c98d63', '#a36a42', '#7a4a2c', '#4f2f1e'],
  hair: ['#241a1a', '#4a2c1a', '#8a5a2b', '#d9b36a', '#b5402f', '#c9cfdd', '#5a7bff', '#d65bb0'],
  hoodie: ['#e8a33a', '#d8574a', '#3f9a78', '#3d6fd1', '#7a5bd0', '#e6e2d8', '#2b2f3d', '#e889b0'],
};
