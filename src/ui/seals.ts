/**
 * Official seals: every country stamps its passports with its own emblem, all in the same stamp ink,
 * so a forged seal only shows when the player compares it with the registry in the terminal.
 */
export const SEAL_INK = '#6a2438';

/** Inner emblem of each country's seal (40x40 viewBox, centred on 20,20). */
const EMBLEMS: Record<string, string> = {
  // a five-point star
  korvan: `<path d="M20 11l2.6 6.2 6.4.5-4.9 4.2 1.6 6.3-5.7-3.5-5.7 3.5 1.6-6.3-4.9-4.2 6.4-.5z" fill="${SEAL_INK}"/>`,
  // a crenellated tower
  aldmere: `<path d="M14 29V15h2.4v2.4h2.4V15h2.4v2.4h2.4V15H26v14z" fill="${SEAL_INK}"/><rect x="18.6" y="23" width="2.8" height="6" fill="#fff8"/>`,
  // a three-point crown
  velmark: `<path d="M12.5 26.5l-1-11 5 5 3.5-7 3.5 7 5-5-1 11z" fill="${SEAL_INK}"/><rect x="12.5" y="27.5" width="15" height="2" fill="${SEAL_INK}"/>`,
  // a rising sun with rays
  tarsia: `<circle cx="20" cy="22" r="4.5" fill="${SEAL_INK}"/>${[0, 30, 60, 90, 120, 150, 180].map(a => {
    const r = (a * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
    return `<line x1="${(20 + 6.5 * c).toFixed(1)}" y1="${(22 - 6.5 * s).toFixed(1)}" x2="${(20 + 10 * c).toFixed(1)}" y2="${(22 - 10 * s).toFixed(1)}" stroke="${SEAL_INK}" stroke-width="1.6"/>`;
  }).join('')}<rect x="11" y="23" width="18" height="1.4" fill="${SEAL_INK}"/>`,
};

export const hasSeal = (country: string) => country in EMBLEMS;

/** The round seal stamped on a passport page, or shown in the registry. */
export const sealSvg = (country: string) => `<svg viewBox="0 0 40 40" width="100%" height="100%" aria-hidden="true">
  <circle cx="20" cy="20" r="17" fill="none" stroke="${SEAL_INK}" stroke-width="2"/>
  <circle cx="20" cy="20" r="14" fill="none" stroke="${SEAL_INK}" stroke-width="1"/>
  ${EMBLEMS[country] ?? `<circle cx="20" cy="20" r="5" fill="${SEAL_INK}"/>`}</svg>`;
