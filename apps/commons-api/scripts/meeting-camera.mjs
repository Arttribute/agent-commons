// Static, offline participant view. No account, calls, host bridge or device input.
import { Agent } from '../../commons-app/lib/commons-motion/agent';
import { avatarSide, avatarView, defaultLook, motionLook, readLook } from '../../commons-app/lib/agent-look';

const p = new URLSearchParams(location.hash.slice(1));
const look = readLook(p.get('look')) ?? defaultLook('');
function color(key, fallback) {
  const c = p.get(key);
  return c && /^#[a-f\d]{6}$/i.test(c) ? c : fallback;
}
const background = color('background', '#1b1a19');
const accent = color('accent', look.accent);
const [r, g, b] = [1, 3, 5].map(i => parseInt(background.slice(i, i + 2), 16));
document.body.style.background = `radial-gradient(ellipse 36% 51% at 50% 43%, ${accent}1f, transparent), ${background}`;
document.body.style.color = .299 * r + .587 * g + .114 * b >= 140 ? '#151413' : '#fafaf9';
const name = p.get('name');
if (name && /^[\p{L}\p{N} _-]{1,24}$/u.test(name)) {
  document.querySelector('bdi').textContent = name;
  document.querySelector('i').style.background = accent;
}
const agent = new Agent(document.querySelector('canvas'), {
  facing: avatarSide(look), view: avatarView(look), look: motionLook(look),
  sleepAfter: 0, live: !matchMedia('(prefers-reduced-motion: reduce)').matches,
});
agent.setPhase('listening');
window.addEventListener('pagehide', () => agent.destroy(), { once: true });
