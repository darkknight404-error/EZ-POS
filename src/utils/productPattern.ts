import { BusinessType } from '../types/pos';

/**
 * Generates original dense seamless line-art SVG data-URI backgrounds
 * tailored to each business type (F&B, Retail, Toko Umum, Jasa).
 */
const patternCache = new Map<string, string>();

function buildTileInnerSvg(businessType: BusinessType, stroke: string): string {
  const s = `stroke="${stroke}" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" fill="none" opacity="0.22"`;
  const dot = `fill="${stroke}" opacity="0.18"`;

  if (businessType === 'retail') {
    // Shopping tote, shirt hanger, price tag, perfume bottle, gift box, shoe, t-shirt, sunglasses, watch, star badge
    return `
      <g ${s} transform="translate(6,6) rotate(-14 11 11)">
        <rect x="3" y="7" width="16" height="13" rx="2.5" />
        <path d="M7 7V5a4 4 0 0 1 8 0v2" />
      </g>
      <g ${s} transform="translate(46,4) rotate(14 11 11)">
        <path d="M11 4a2 2 0 1 1 1.6 3.2L3 14h16L9.4 7.2" />
        <path d="M4 14v3h14v-3" />
      </g>
      <g ${s} transform="translate(86,8) rotate(-12 11 11)">
        <path d="M3 10.5V3h7.5l8.5 8.5-7.5 7.5L3 10.5Z" />
        <circle cx="7.5" cy="7.5" r="1.3" />
      </g>
      <g ${s} transform="translate(24,38) rotate(16 11 11)">
        <rect x="5" y="8" width="12" height="11" rx="2.5" />
        <path d="M8 8V5h6v3M11 2.5V5" />
      </g>
      <g ${s} transform="translate(64,34) rotate(-10 11 11)">
        <rect x="3" y="7" width="16" height="12" rx="1.8" />
        <path d="M2.5 7h17M11 7v12M8 4c1.2 0 3 1.5 3 3M14 4c-1.2 0-3 1.5-3 3" />
      </g>
      <g ${s} transform="translate(98,42) rotate(18 11 11)">
        <path d="M4 15h14l-1.5-4-4-3.5-3.5 2.5-3.5-1.5L4 15Z" />
        <path d="M10.5 8.5l1.5-1.5" />
      </g>
      <g ${s} transform="translate(4,68) rotate(12 11 11)">
        <path d="M7 4l4 2 4-2 4 3-2 4h-2v8H7v-8H5L3 7l4-3Z" />
      </g>
      <g ${s} transform="translate(44,72) rotate(-16 11 11)">
        <circle cx="7" cy="12" r="3.5" />
        <circle cx="15" cy="12" r="3.5" />
        <path d="M10.5 11.5h1M3.5 11l1.5-4M18.5 11l-1.5-4" />
      </g>
      <g ${s} transform="translate(84,74) rotate(12 11 11)">
        <rect x="6" y="6" width="10" height="10" rx="2.5" />
        <path d="M8 3h6v3H8zM8 16h6v3H8zM11 9v2.5l1.8 1.2" />
      </g>
      <g ${s} transform="translate(26,96) rotate(-8 11 11)">
        <path d="M11 3l2.2 4.8 5.2.6-3.8 3.6 1 5.2-4.6-2.5-4.6 2.5 1-5.2-3.8-3.6 5.2-.6L11 3Z" />
      </g>
      <g ${s} transform="translate(68,98) rotate(15 11 11)">
        <rect x="4" y="6" width="14" height="10" rx="2" />
        <path d="M7 9v4M10 9v4M13 9v4M15 9v4" />
      </g>
      <circle ${dot} cx="35" cy="16" r="1.4" />
      <circle ${dot} cx="110" cy="24" r="1.4" />
      <circle ${dot} cx="16" cy="54" r="1.3" />
      <circle ${dot} cx="108" cy="108" r="1.4" />
    `;
  }

  if (businessType === 'toko_umum') {
    // Shopping basket, box, awning, jar, receipt, coin, milk carton, canned item, trolley, barcode tag
    return `
      <g ${s} transform="translate(6,6) rotate(-12 11 11)">
        <path d="M3 9h16l-2 9H5L3 9Z" />
        <path d="M7 9l2.5-5M15 9l-2.5-5M8 12v3M11 12v3M14 12v3" />
      </g>
      <g ${s} transform="translate(46,4) rotate(14 11 11)">
        <path d="M4 7.5L11 3.5l7 4v8.5l-7 4-7-4V7.5Z" />
        <path d="M4 7.5l7 4 7-4M11 11.5v8.5" />
      </g>
      <g ${s} transform="translate(86,6) rotate(-10 11 11)">
        <path d="M3 7.5L5 3.5h12l2 4" />
        <path d="M3 7.5a2.6 2.6 0 0 0 5.3 0 2.6 2.6 0 0 0 5.4 0 2.6 2.6 0 0 0 5.3 0" />
        <path d="M5 10v8.5h12V10" />
      </g>
      <g ${s} transform="translate(24,38) rotate(-15 11 11)">
        <rect x="6" y="6.5" width="10" height="12.5" rx="2" />
        <path d="M8 3.5h6v3H8zM8 11.5h6" />
      </g>
      <g ${s} transform="translate(64,36) rotate(15 11 11)">
        <path d="M5.5 3h11v16l-2.8-1.6-2.7 1.6-2.8-1.6L5.5 19V3Z" />
        <path d="M8 8h6M8 11.5h4.5" />
      </g>
      <g ${s} transform="translate(98,42) rotate(-12 11 11)">
        <circle cx="11" cy="11" r="7.5" />
        <path d="M11 6.5v9M8.5 9c0-.9 1.1-1.5 2.5-1.5s2.5.6 2.5 1.5-1.1 1.4-2.5 1.7-2.5.8-2.5 1.7 1.1 1.5 2.5 1.5 2.5-.6 2.5-1.5" />
      </g>
      <g ${s} transform="translate(6,68) rotate(12 11 11)">
        <path d="M6 8l3-4h6l1.5 4v10.5H6V8Z" />
        <path d="M6 8h10.5M9 12.5h4" />
      </g>
      <g ${s} transform="translate(44,72) rotate(-14 11 11)">
        <ellipse cx="11" cy="6" rx="6" ry="2.2" />
        <path d="M5 6v10c0 1.2 2.7 2.2 6 2.2s6-1 6-2.2V6" />
        <path d="M5 11c0 1.2 2.7 2.2 6 2.2s6-1 6-2.2" />
      </g>
      <g ${s} transform="translate(84,74) rotate(10 11 11)">
        <path d="M3 5h3l2 9h9l2-6H7" />
        <circle cx="9" cy="17.5" r="1.4" />
        <circle cx="15.5" cy="17.5" r="1.4" />
      </g>
      <g ${s} transform="translate(26,96) rotate(16 11 11)">
        <rect x="4" y="6" width="14" height="10" rx="2" />
        <path d="M7 9v4M10 9v4M13 9v4M15.5 9v4" />
      </g>
      <g ${s} transform="translate(68,96) rotate(-14 11 11)">
        <path d="M3 10.5V3h7.5l8.5 8.5-7.5 7.5L3 10.5Z" />
        <circle cx="7.5" cy="7.5" r="1.3" />
      </g>
      <circle ${dot} cx="34" cy="16" r="1.4" />
      <circle ${dot} cx="110" cy="24" r="1.4" />
      <circle ${dot} cx="16" cy="54" r="1.3" />
      <circle ${dot} cx="108" cy="108" r="1.4" />
    `;
  }

  if (businessType === 'jasa') {
    // Scissors, wrench, droplet, sparkle, clock, spray bottle, comb, cog, shield check, broom/brush
    return `
      <g ${s} transform="translate(6,6) rotate(-18 11 11)">
        <circle cx="6.5" cy="16" r="2.6" />
        <circle cx="15.5" cy="16" r="2.6" />
        <path d="M8 14L15 4M14 14L7 4" />
      </g>
      <g ${s} transform="translate(46,4) rotate(18 11 11)">
        <path d="M15 4.5a4 4 0 0 0-5.2 5.2L4.5 15l2.5 2.5 5.2-5.3A4 4 0 0 0 17.5 7L15 9.5 13.5 8 15 4.5Z" />
      </g>
      <g ${s} transform="translate(86,6) rotate(-8 11 11)">
        <path d="M11 3c2.8 4 5.5 7.3 5.5 10.3a5.5 5.5 0 0 1-11 0C5.5 10.3 8.2 7 11 3Z" />
        <circle cx="16.5" cy="6.5" r="1.5" />
      </g>
      <g ${s} transform="translate(24,38) rotate(15 11 11)">
        <path d="M11 3l1.8 5.4L18.2 10l-5.4 1.8L11 17.2l-1.8-5.4L3.8 10l5.4-1.8L11 3Z" />
      </g>
      <g ${s} transform="translate(64,36) rotate(12 11 11)">
        <circle cx="11" cy="11" r="7.5" />
        <path d="M11 6.5V11l3 2" />
      </g>
      <g ${s} transform="translate(98,42) rotate(-14 11 11)">
        <path d="M8 7.5h6l1.5 4v7H6.5v-7l1.5-4Z" />
        <path d="M8.5 4.5h5v3h-5zM13.5 4.5h3.5" />
      </g>
      <g ${s} transform="translate(6,68) rotate(-16 11 11)">
        <rect x="4" y="6" width="14" height="4" rx="1.5" />
        <path d="M6 10v5M9 10v5M12 10v5M15 10v5" />
      </g>
      <g ${s} transform="translate(44,72) rotate(12 11 11)">
        <circle cx="11" cy="11" r="3" />
        <path d="M11 3.5v2M11 16.5v2M3.5 11h2M16.5 11h2M5.7 5.7l1.4 1.4M14.9 14.9l1.4 1.4M16.3 5.7l-1.4 1.4M7.1 14.9l-1.4 1.4" />
      </g>
      <g ${s} transform="translate(84,74) rotate(-10 11 11)">
        <path d="M11 3l6.5 2.5v5c0 4.2-2.7 7.3-6.5 8.5-3.8-1.2-6.5-4.3-6.5-8.5v-5L11 3Z" />
        <path d="M8 11l2 2 4-4" />
      </g>
      <g ${s} transform="translate(26,96) rotate(14 11 11)">
        <path d="M11 4v6M6 10h10l1.5 7h-13L6 10Z" />
        <path d="M8.5 14v3M11 14v3M13.5 14v3" />
      </g>
      <g ${s} transform="translate(68,98) rotate(-16 11 11)">
        <circle cx="8" cy="14" r="3.5" />
        <circle cx="14.5" cy="7.5" r="2.2" />
      </g>
      <circle ${dot} cx="35" cy="16" r="1.4" />
      <circle ${dot} cx="110" cy="24" r="1.4" />
      <circle ${dot} cx="16" cy="54" r="1.3" />
      <circle ${dot} cx="108" cy="108" r="1.4" />
    `;
  }

  if (businessType === 'percetakan') {
    // Large format printer, paper roll, ruler, crop marks, CMYK swatches, ink drop, banner stand, cutter
    return `
      <g ${s} transform="translate(6,6) rotate(-10 11 11)">
        <rect x="4" y="7" width="14" height="8" rx="1.5" />
        <path d="M7 7V3.5h8V7M7 13h8v5.5H7V13Z" />
      </g>
      <g ${s} transform="translate(46,4) rotate(14 11 11)">
        <ellipse cx="7" cy="11" rx="3.5" ry="6.5" />
        <path d="M7 4.5h9.5c1.8 0 3 2.9 3 6.5s-1.2 6.5-3 6.5H7" />
        <circle cx="7" cy="11" r="1.2" />
      </g>
      <g ${s} transform="translate(86,6) rotate(-14 11 11)">
        <rect x="3" y="7" width="16" height="8" rx="1.2" />
        <path d="M6.5 7v3M10 7v2M13.5 7v3M16.5 7v2" />
      </g>
      <g ${s} transform="translate(24,38) rotate(12 11 11)">
        <path d="M3 6V3h3M19 6V3h-3M3 16v3h3M19 16v3h-3" />
        <rect x="6" y="6" width="10" height="10" rx="1" />
      </g>
      <g ${s} transform="translate(64,36) rotate(-12 11 11)">
        <rect x="5" y="4" width="6" height="14" rx="1.5" />
        <path d="M11 6l5 2-4.5 9.5M11 10l6.5 4.5-6.5 3.5" />
      </g>
      <g ${s} transform="translate(98,42) rotate(15 11 11)">
        <path d="M11 3.5c2.8 4 5.2 7 5.2 10a5.2 5.2 0 0 1-10.4 0c0-3 2.4-6 5.2-10Z" />
      </g>
      <g ${s} transform="translate(6,68) rotate(10 11 11)">
        <rect x="6" y="3.5" width="10" height="14" rx="1.2" />
        <path d="M4 18.5h14M11 17.5v1" />
      </g>
      <g ${s} transform="translate(44,72) rotate(-14 11 11)">
        <circle cx="6.5" cy="16" r="2.3" />
        <circle cx="15.5" cy="16" r="2.3" />
        <path d="M8 14L14.5 4.5M14 14L7.5 4.5" />
      </g>
      <g ${s} transform="translate(84,74) rotate(12 11 11)">
        <path d="M4 17L15 6l2.5 2.5L6.5 19.5H4V17Z" />
        <path d="M13 8l2.5 2.5" />
      </g>
      <g ${s} transform="translate(26,96) rotate(-10 11 11)">
        <rect x="4" y="5" width="14" height="12" rx="1.5" />
        <path d="M4 9h14M8 5v12M14 5v12" />
      </g>
      <g ${s} transform="translate(68,96) rotate(16 11 11)">
        <rect x="4" y="4" width="14" height="14" rx="2" />
        <path d="M7.5 8.5h7M7.5 12h5M7.5 15.5h6" />
      </g>
      <circle ${dot} cx="35" cy="16" r="1.4" />
      <circle ${dot} cx="110" cy="24" r="1.4" />
      <circle ${dot} cx="16" cy="54" r="1.3" />
      <circle ${dot} cx="108" cy="108" r="1.4" />
    `;
  }

  // Default: 'fnb' — Cloche dome, steaming mug, iced drink, noodle bowl, croissant, chef toque, pizza, burger, utensils, cupcake
  return `
    <g ${s} transform="translate(6,6) rotate(-14 11 11)">
      <path d="M3 14.5h16M4.5 14.5a6.5 6.5 0 0 1 13 0M11 6v2" />
      <circle cx="11" cy="5" r="1.1" />
    </g>
    <g ${s} transform="translate(46,4) rotate(14 11 11)">
      <path d="M5 8.5h9.5v5.5a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4V8.5Z" />
      <path d="M14.5 9.5h1.8a2 2 0 0 1 0 4h-1.8M7.5 4.8c0 1 .8 1.3.8 2.1M11 4.8c0 1 .8 1.3.8 2.1" />
    </g>
    <g ${s} transform="translate(86,6) rotate(12 11 11)">
      <path d="M6.5 8h9L14.2 18.5H7.8L6.5 8Z" />
      <path d="M5.5 8h11M12 3l-1.5 5" />
    </g>
    <g ${s} transform="translate(24,38) rotate(-16 11 11)">
      <path d="M4 10.5h14a7 7 0 0 1-14 0Z" />
      <path d="M8.5 4.5l4 6M13 4l1.5 6.5" />
    </g>
    <g ${s} transform="translate(64,36) rotate(16 11 11)">
      <path d="M4 13.5c1.2-4 4-6.5 7-6.5s5.8 2.5 7 6.5c-1.5 1.5-3.2 2-4.6 1.2-1.5.8-3.3.8-4.8 0-1.4.8-3.1.3-4.6-1.2Z" />
      <path d="M8 8.2l1.2 4.8M14 8.2l-1.2 4.8" />
    </g>
    <g ${s} transform="translate(98,42) rotate(-12 11 11)">
      <path d="M6.5 12a3.2 3.2 0 0 1-.8-6.2 4 4 0 0 1 7.6-1 3.2 3.2 0 0 1 2.7 5.6V15H6.5v-3Z" />
      <path d="M6.5 15h9.5v2.5H6.5z" />
    </g>
    <g ${s} transform="translate(6,68) rotate(14 11 11)">
      <path d="M11 3.5l7 13.5c-4.5 1.8-9.5 1.8-14 0L11 3.5Z" />
      <circle cx="10.5" cy="11" r="1.1" />
      <circle cx="13" cy="13.5" r="1.1" />
    </g>
    <g ${s} transform="translate(44,72) rotate(-10 11 11)">
      <path d="M4.5 10a6.5 5 0 0 1 13 0H4.5Z" />
      <path d="M4 12.5h14M5 15h12a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2Z" />
    </g>
    <g ${s} transform="translate(84,74) rotate(18 11 11)">
      <path d="M7 4v5a2 2 0 0 0 4 0V4M9 4v14M15.5 4c1.4 0 2 2 2 4.5S16.9 12 15.5 12V18" />
    </g>
    <g ${s} transform="translate(26,96) rotate(-14 11 11)">
      <path d="M5.5 11.5h11l-1.5 6.5h-8l-1.5-6.5Z" />
      <path d="M5 11.5c0-2.5 2-4 3.5-4 .5-1.5 2-2.5 2.5-2.5s2 1 2.5 2.5c1.5 0 3.5 1.5 3.5 4" />
    </g>
    <g ${s} transform="translate(68,96) rotate(10 11 11)">
      <path d="M4 13h14M6 13c0-3 2.2-5.5 5-5.5s5 2.5 5 5.5" />
      <path d="M7.5 15.5c1 1.5 2.2 2 3.5 2s2.5-.5 3.5-2" />
    </g>
    <circle ${dot} cx="35" cy="16" r="1.4" />
    <circle ${dot} cx="110" cy="24" r="1.4" />
    <circle ${dot} cx="16" cy="54" r="1.3" />
    <circle ${dot} cx="108" cy="108" r="1.4" />
  `;
}

export function getProductCardPatternDataUri(
  businessType: BusinessType,
  accentHex: string
): string {
  const key = `v2:${businessType}:${accentHex}`;
  const cached = patternCache.get(key);
  if (cached) return cached;

  const inner = buildTileInnerSvg(businessType, accentHex);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120" viewBox="0 0 120 120">${inner}</svg>`;
  const uri = `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
  patternCache.set(key, uri);
  return uri;
}
