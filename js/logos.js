// WaveCloud logo variants. Pick one under Settings → Logo. Every logo is drawn on a 32×32 grid and uses theme colours
// (CSS variables) when shown in the page, or plain hex colours when exported as a standalone file (favicon / icon.svg).
import { Prefs } from './store.js';

export const THEME_COLORS = { bg: 'var(--logo-bg)', bg2: 'var(--logo-bg2)', fg: 'var(--logo-fg)', ac: 'var(--accent)' };
export const DEFAULT_LOGO = 'cloud';

const grad = (id, c, a = 0, b = 1) => `<linearGradient id="wcg-${id}" x1="0" y1="${a}" x2="0" y2="${b}"><stop offset="0" style="stop-color:${c.bg}"/><stop offset="1" style="stop-color:${c.bg2}"/></linearGradient>`;
const tile = (id, rx = 8) => `<rect width="32" height="32" rx="${rx}" fill="url(#wcg-${id})"/><rect width="32" height="16" rx="${rx}" fill="#fff" opacity=".10"/>`;   // soft top highlight

export const LOGOS = [
  {
    id: 'cloud', name: 'Cloud Wave', note: 'A cloud with a sound wave inside',
    svg: (c) => `<defs>${grad('cloud', c)}<mask id="wcm-cloud"><rect width="32" height="32" fill="#fff"/><g fill="#000"><rect x="9.1" y="17.4" width="2" height="4" rx="1"/><rect x="12.3" y="13.6" width="2" height="9" rx="1"/><rect x="15.5" y="11.2" width="2" height="13.4" rx="1"/><rect x="18.7" y="14.6" width="2" height="7.4" rx="1"/><rect x="21.9" y="17.2" width="2" height="4.4" rx="1"/></g></mask></defs>${tile('cloud')}
      <g mask="url(#wcm-cloud)" style="fill:${c.fg}"><circle cx="10.2" cy="18.6" r="4.6"/><circle cx="15.6" cy="14.4" r="6.2"/><circle cx="22.4" cy="18.2" r="4.9"/><rect x="10.2" y="18.2" width="12.2" height="5.2"/></g>`,
  },
  {
    id: 'pulse', name: 'Pulse', note: 'A glowing heartbeat line',
    svg: (c) => `<defs><linearGradient id="wcg-pulse" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#26262b"/><stop offset="1" stop-color="#060607"/></linearGradient><filter id="wcf-pulse" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="1.3"/></filter></defs>
      <rect width="32" height="32" rx="8" fill="url(#wcg-pulse)"/>
      <path d="M3.5 17.5h5.2l3-8.7 4.3 15.6 3.4-11.2 1.8 4.3h7.3" fill="none" style="stroke:${c.ac}" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round" filter="url(#wcf-pulse)" opacity=".85"/>
      <path d="M3.5 17.5h5.2l3-8.7 4.3 15.6 3.4-11.2 1.8 4.3h7.3" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`,
  },
  {
    id: 'eq', name: 'Equalizer', note: 'Bars with floating peak caps, like Disco mode',
    svg: (c) => `<defs>${grad('eq', c)}</defs>${tile('eq')}
      <g style="fill:${c.fg}"><rect x="4.8" y="18" width="3.2" height="8" rx="1.4"/><rect x="9.6" y="12" width="3.2" height="14" rx="1.4"/><rect x="14.4" y="6" width="3.2" height="20" rx="1.4"/><rect x="19.2" y="14" width="3.2" height="12" rx="1.4"/><rect x="24" y="10" width="3.2" height="16" rx="1.4"/></g>
      <g style="fill:${c.fg}" opacity=".55"><rect x="4.8" y="14.4" width="3.2" height="1.7" rx=".85"/><rect x="9.6" y="8.4" width="3.2" height="1.7" rx=".85"/><rect x="14.4" y="2.4" width="3.2" height="1.7" rx=".85"/><rect x="19.2" y="10.4" width="3.2" height="1.7" rx=".85"/><rect x="24" y="6.4" width="3.2" height="1.7" rx=".85"/></g>`,
  },
  {
    id: 'vinyl', name: 'Vinyl', note: 'A record with a coloured label',
    svg: (c) => `<defs><radialGradient id="wcg-vinyl" cx=".4" cy=".35" r=".9"><stop offset="0" stop-color="#34343a"/><stop offset="1" stop-color="#050506"/></radialGradient></defs>
      <circle cx="16" cy="16" r="15" fill="url(#wcg-vinyl)"/>
      <g fill="none" stroke="#fff" stroke-width=".6" opacity=".16"><circle cx="16" cy="16" r="12.4"/><circle cx="16" cy="16" r="10.2"/><circle cx="16" cy="16" r="8.4"/></g>
      <path d="M5.2 11.4A12 12 0 0 1 16 4" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round" opacity=".5"/>
      <path d="M26.8 20.6A12 12 0 0 1 16 28" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round" opacity=".25"/>
      <circle cx="16" cy="16" r="5.4" style="fill:${c.ac}"/>
      <path d="M12.6 16h1.3l1-2.6 1.6 5.2 1-2.6h1.3" fill="none" stroke="#fff" stroke-width="1.15" stroke-linecap="round" stroke-linejoin="round"/>`,
  },
  {
    id: 'w', name: 'W Wave', note: 'A monogram drawn as one wave',
    svg: (c) => `<defs>${grad('w', c)}</defs>${tile('w')}
      <path d="M5.6 9.6l4.8 13.2 5.6-12.4 5.6 12.4 4.8-13.2" fill="none" style="stroke:${c.fg}" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>
      <circle cx="5.6" cy="9.6" r="1.9" style="fill:${c.fg}"/><circle cx="26.4" cy="9.6" r="1.9" style="fill:${c.fg}"/>`,
  },
  {
    id: 'orbit', name: 'Broadcast', note: 'Sound radiating from a dot',
    svg: (c) => `<defs><linearGradient id="wcg-orbit" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#26262b"/><stop offset="1" stop-color="#060607"/></linearGradient></defs>
      <rect width="32" height="32" rx="8" fill="url(#wcg-orbit)"/>
      <g fill="none" stroke-width="2.8" stroke-linecap="round"><path d="M14 25a9 9 0 0 0-9-9" stroke="#fff" opacity=".95"/><path d="M20 25A15 15 0 0 0 5 10" stroke="#fff" opacity=".66"/><path d="M26 25A21 21 0 0 0 5 4" stroke="#fff" opacity=".36"/></g>
      <circle cx="7" cy="25" r="3.2" style="fill:${c.ac}"/>`,
  },
];

export const logoById = (id) => LOGOS.find((l) => l.id === id) || LOGOS[0];
export const currentLogo = () => logoById(Prefs.get('logo') || DEFAULT_LOGO);

/** Inline <svg> for the page (theme colours via CSS variables). */
export function logoHTML(id = currentLogo().id, cls = 'logo') {
  return `<svg class="${cls}" viewBox="0 0 32 32" aria-hidden="true">${logoById(id).svg(THEME_COLORS)}</svg>`;
}

/** Standalone SVG file text with fixed colours (favicon, icon.svg). */
export function logoFile(id, { bg = '#ff5500', bg2 = '#ff2e00', fg = '#ffffff', ac = '#ff5500' } = {}) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">${logoById(id).svg({ bg, bg2, fg, ac })}</svg>`;
}
