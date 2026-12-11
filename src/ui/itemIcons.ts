/** Small inline SVG drawings for items, keyed by ITEM_KINDS[...].icon. Add one per new icon. */
const ICONS: Record<string, (color: string) => string> = {
  // a green folded document: dog-eared corner, typed lines, a red wax seal
  papers: c => `<svg viewBox="0 0 40 48" width="40" height="48" aria-hidden="true">
    <path d="M6 3h21l9 9v32a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" fill="${c}" stroke="#1d3d20" stroke-width="1.5"/>
    <path d="M27 3v9h9" fill="#2c6e34" stroke="#1d3d20" stroke-width="1.5" stroke-linejoin="round"/>
    <g stroke="#d9efd6" stroke-width="2" stroke-linecap="round" opacity=".85">
      <path d="M10 17h14"/><path d="M10 23h20"/><path d="M10 29h20"/><path d="M10 35h11"/></g>
    <circle cx="28" cy="38" r="5" fill="#b8302a" stroke="#6e1a16" stroke-width="1"/>
    <path d="M26 38h4M28 36v4" stroke="#e7a39d" stroke-width="1.2"/>
  </svg>`,
};

/** SVG markup for an item icon; a plain box for icons not drawn yet. */
export function itemIcon(icon: string, color: string): string {
  return (ICONS[icon] ?? (col => `<svg viewBox="0 0 40 48" width="40" height="48"><rect x="6" y="6" width="28" height="36" rx="3" fill="${col}"/></svg>`))(color);
}
