// Animated practicum icons (thick ink outline + the chemistry colour of each practicum).
// Each SVG animates when it, its parent card/link is hovered or focused, or when `.play` is added.
import asamBasa from '../assets/lab-icons/titrasi-asam-basa.svg?raw';
import permanganometri from '../assets/lab-icons/permanganometri.svg?raw';
import kompleksometri from '../assets/lab-icons/kompleksometri.svg?raw';
import uvVis from '../assets/lab-icons/spektrofotometri-uv-vis.svg?raw';
import gravimetri from '../assets/lab-icons/gravimetri.svg?raw';
import kualitatif from '../assets/lab-icons/analisis-kualitatif.svg?raw';

const SVG = { 'asam-basa': asamBasa, redoks: permanganometri, kompleksometri, uv: uvVis, gravimetri, kualitatif };

export const labIcon = id => (SVG[id] || '').trim();

/** On touch screens there is no hover: play each icon once as its card scrolls into view. */
export function playOnView(root) {
  if (!matchMedia('(hover: none)').matches || !('IntersectionObserver' in window)) return;
  const io = new IntersectionObserver(list => {
    for (const e of list) {
      if (!e.isIntersecting) continue;
      io.unobserve(e.target);
      const svg = e.target;
      setTimeout(() => { svg.classList.add('play'); setTimeout(() => svg.classList.remove('play'), 2600); }, 250);
    }
  }, { threshold: 0.6 });
  root.querySelectorAll('.mgrid svg.lv').forEach(s => io.observe(s));
}
