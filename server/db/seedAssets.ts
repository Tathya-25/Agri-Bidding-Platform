// Placeholder images for seeded data: generated SVG, so there are no licensing
// questions and nothing to download. Real user uploads are JPEG/PNG/WebP only.

const CROP_COLORS: Record<string, { sky: string; field: string; accent: string }> = {
  Wheat: { sky: '#fde68a', field: '#d97706', accent: '#92400e' },
  Paddy: { sky: '#bbf7d0', field: '#16a34a', accent: '#14532d' },
  Mustard: { sky: '#fef9c3', field: '#eab308', accent: '#713f12' },
  Maize: { sky: '#fef3c7', field: '#ca8a04', accent: '#3f6212' },
  Cotton: { sky: '#e0f2fe', field: '#65a30d', accent: '#f8fafc' },
  Sugarcane: { sky: '#dcfce7', field: '#15803d', accent: '#052e16' },
  Soybean: { sky: '#ecfccb', field: '#84cc16', accent: '#365314' },
};
const DEFAULT_COLORS = { sky: '#e5e7eb', field: '#059669', accent: '#064e3b' };

function escapeXml(text: string): string {
  return text.replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[c]!);
}

/** A 800×500 landscape card: sky, sun, furrowed field rows, crop name and a caption. */
export function cropPlaceholderSvg(crop: string, caption: string): string {
  const c = CROP_COLORS[crop] ?? DEFAULT_COLORS;
  const rows = Array.from({ length: 9 }, (_, i) => {
    const y = 300 + i * 24;
    return `<path d="M0 ${y} Q400 ${y - 30 + i * 3} 800 ${y}" stroke="${c.accent}" stroke-opacity="0.35" stroke-width="6" fill="none"/>`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 500" width="800" height="500" role="img" aria-label="${escapeXml(crop)} field placeholder">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="${c.sky}"/></linearGradient>
    <linearGradient id="field" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c.field}"/><stop offset="1" stop-color="${c.accent}"/></linearGradient>
  </defs>
  <rect width="800" height="500" fill="url(#sky)"/>
  <circle cx="660" cy="110" r="52" fill="#fbbf24" fill-opacity="0.85"/>
  <path d="M0 290 Q200 250 400 280 T800 270 V500 H0 Z" fill="url(#field)"/>
  ${rows}
  <rect x="32" y="32" rx="14" width="${Math.max(220, crop.length * 26 + 60)}" height="64" fill="#ffffff" fill-opacity="0.88"/>
  <text x="58" y="76" font-family="Segoe UI, Arial, sans-serif" font-size="36" font-weight="700" fill="#064e3b">${escapeXml(crop)}</text>
  <text x="32" y="470" font-family="Segoe UI, Arial, sans-serif" font-size="20" fill="#ffffff" fill-opacity="0.95">${escapeXml(caption)} · placeholder image</text>
</svg>
`;
}

/** Placeholder "proof of completion" photo for the seeded submitted_for_review contract. */
export function proofPlaceholderSvg(caption: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 500" width="800" height="500" role="img" aria-label="Harvest completion proof placeholder">
  <rect width="800" height="500" fill="#f1f5f9"/>
  <path d="M0 300 H800 V500 H0 Z" fill="#a16207"/>
  ${Array.from({ length: 12 }, (_, i) => `<rect x="${20 + i * 66}" y="250" width="40" height="50" rx="8" fill="#facc15" stroke="#854d0e" stroke-width="3"/>`).join('')}
  <g transform="translate(470 170)">
    <rect width="220" height="90" rx="10" fill="#15803d"/>
    <rect x="150" y="-40" width="70" height="60" rx="6" fill="#166534"/>
    <circle cx="45" cy="100" r="34" fill="#1f2937"/><circle cx="175" cy="100" r="34" fill="#1f2937"/>
  </g>
  <rect x="32" y="32" rx="12" width="400" height="56" fill="#ffffff" fill-opacity="0.9"/>
  <text x="52" y="70" font-family="Segoe UI, Arial, sans-serif" font-size="28" font-weight="700" fill="#14532d">Harvest completed ✓</text>
  <text x="32" y="470" font-family="Segoe UI, Arial, sans-serif" font-size="20" fill="#ffffff">${escapeXml(caption)} · placeholder proof photo</text>
</svg>
`;
}
