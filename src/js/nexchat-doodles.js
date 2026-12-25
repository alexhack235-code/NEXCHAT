/**
 * NEXCHAT Official Doodles SVG Tile Generator
 * Crisp, zero-glare 440x440 seamless monoline wallpaper pattern inspired by classic messaging doodles.
 */

const DOODLE_SHAPES_MARKUP = `
  <!-- Row 1: Chat bubble, Paper plane, Padlock, Headphones, Shield, Coffee mug -->
  <g transform="translate(22,20) rotate(-10)">
    <path d="M4 6a6 6 0 0 1 6-6h30a6 6 0 0 1 6 6v18a6 6 0 0 1-6 6H19l-9 8v-8H10a6 6 0 0 1-6-6Z"/>
    <circle cx="17" cy="15" r="1.6" fill="currentColor" stroke="none"/>
    <circle cx="25" cy="15" r="1.6" fill="currentColor" stroke="none"/>
    <circle cx="33" cy="15" r="1.6" fill="currentColor" stroke="none"/>
  </g>
  <g transform="translate(105,16) rotate(14)">
    <path d="M2 18 38 2 24 36 18 22Z"/>
    <path d="M38 2 18 22"/>
  </g>
  <g transform="translate(182,22) rotate(-8)">
    <rect x="4" y="16" width="28" height="22" rx="5"/>
    <path d="M10 16v-6a8 8 0 0 1 16 0v6"/>
    <circle cx="18" cy="26" r="2.2"/>
    <path d="M18 28.5v4"/>
  </g>
  <g transform="translate(254,18) rotate(12)">
    <path d="M4 22a16 16 0 0 1 32 0"/>
    <rect x="2" y="21" width="7" height="14" rx="3.5"/>
    <rect x="31" y="21" width="7" height="14" rx="3.5"/>
  </g>
  <g transform="translate(332,16) rotate(-12)">
    <path d="M18 2 34 8v12c0 10.5-6.8 18-16 21C8.8 38 2 30.5 2 20V8Z"/>
    <path d="M11 20l5 5 10-10"/>
  </g>
  <g transform="translate(394,24) rotate(16)">
    <path d="M4 12h24v14a8 8 0 0 1-8 8h-8a8 8 0 0 1-8-8Z"/>
    <path d="M28 15h4a4 4 0 0 1 0 8h-4"/>
    <path d="M10 4c0 3 3 3 3 6M19 4c0 3 3 3 3 6"/>
  </g>

  <!-- Row 2: Camera, Rocket, Music note, Gamepad, Spark/AI, Envelope -->
  <g transform="translate(18,104) rotate(11)">
    <rect x="2" y="8" width="38" height="26" rx="5"/>
    <path d="M13 8l3-5h10l3 5"/>
    <circle cx="21" cy="21" r="7"/>
    <circle cx="33" cy="14" r="1.5" fill="currentColor" stroke="none"/>
  </g>
  <g transform="translate(96,96) rotate(28)">
    <path d="M18 2c7 6 10 15 10 24H8C8 17 11 8 18 2Z"/>
    <path d="M8 21l-6 6h6M28 21l6 6h-6"/>
    <circle cx="18" cy="15" r="3.5"/>
    <path d="M14 26l4 7 4-7"/>
  </g>
  <g transform="translate(178,102) rotate(-14)">
    <path d="M14 28V7l18-4v20"/>
    <circle cx="9" cy="29" r="5"/>
    <circle cx="27" cy="24" r="5"/>
  </g>
  <g transform="translate(248,102) rotate(-6)">
    <rect x="2" y="8" width="42" height="22" rx="11"/>
    <path d="M14 15v8M10 19h8"/>
    <circle cx="31" cy="17" r="1.8" fill="currentColor" stroke="none"/>
    <circle cx="35" cy="21" r="1.8" fill="currentColor" stroke="none"/>
  </g>
  <g transform="translate(330,98) rotate(18)">
    <path d="M18 2l3.8 11.2L33 17l-11.2 3.8L18 32l-3.8-11.2L3 17l11.2-3.8Z"/>
    <circle cx="32" cy="5" r="2"/>
  </g>
  <g transform="translate(388,108) rotate(-15)">
    <rect x="2" y="6" width="38" height="26" rx="4"/>
    <path d="M3 8l18 13L39 8"/>
  </g>

  <!-- Row 3: Lightning, Microphone, Heart, Globe, Code Terminal, Moon & Star -->
  <g transform="translate(24,186) rotate(-12)">
    <path d="M20 2 6 20h11l-3 16 16-20H19Z"/>
  </g>
  <g transform="translate(92,180) rotate(9)">
    <rect x="11" y="2" width="14" height="22" rx="7"/>
    <path d="M5 18a13 13 0 0 0 26 0M18 31v7M11 38h14"/>
  </g>
  <g transform="translate(170,188) rotate(16)">
    <path d="M18 31S4 22.4 4 12.5A7.5 7.5 0 0 1 18 8.8a7.5 7.5 0 0 1 14 3.7C32 22.4 18 31 18 31Z"/>
  </g>
  <g transform="translate(244,180) rotate(-10)">
    <circle cx="19" cy="19" r="16"/>
    <ellipse cx="19" cy="19" rx="7.5" ry="16"/>
    <path d="M4 14h30M4 24h30"/>
  </g>
  <g transform="translate(322,184) rotate(8)">
    <rect x="2" y="4" width="40" height="28" rx="4"/>
    <path d="M13 14l-5 4 5 4M29 14l5 4-5 4M23 12l-4 12"/>
  </g>
  <g transform="translate(394,184) rotate(-18)">
    <path d="M26 24A13 13 0 0 1 14 5a13 13 0 1 0 17 17 12.9 12.9 0 0 1-5 2Z"/>
    <path d="M29 6l1.5 3.5L34 11l-3.5 1.5L29 16l-1.5-3.5L24 11l3.5-1.5Z"/>
  </g>

  <!-- Row 4: Smiley, Clapperboard/Reels, Compass, Key, Clock, Cassette -->
  <g transform="translate(20,268) rotate(12)">
    <circle cx="18" cy="18" r="15"/>
    <circle cx="13" cy="14" r="1.6" fill="currentColor" stroke="none"/>
    <circle cx="23" cy="14" r="1.6" fill="currentColor" stroke="none"/>
    <path d="M12 21a7 7 0 0 0 12 0"/>
  </g>
  <g transform="translate(96,264) rotate(-11)">
    <rect x="2" y="10" width="36" height="24" rx="4"/>
    <path d="M2 16h36M8 10l6-6M18 10l6-6M28 10l6-6"/>
    <path d="M16 21l9 4.5-9 4.5Z"/>
  </g>
  <g transform="translate(174,266) rotate(14)">
    <circle cx="18" cy="18" r="15"/>
    <polygon points="23,13 16,16 13,23 20,20"/>
  </g>
  <g transform="translate(252,272) rotate(-22)">
    <circle cx="11" cy="15" r="7"/>
    <path d="M18 15h20M31 15v6M36 15v4"/>
  </g>
  <g transform="translate(328,266) rotate(9)">
    <circle cx="18" cy="18" r="15"/>
    <path d="M18 10v8l6 4"/>
  </g>
  <g transform="translate(390,270) rotate(-9)">
    <rect x="2" y="6" width="38" height="24" rx="4"/>
    <circle cx="13" cy="18" r="4"/>
    <circle cx="29" cy="18" r="4"/>
    <path d="M17 18h8M8 30l3-5h20l3 5"/>
  </g>

  <!-- Row 5: Paperclip, Pin, Wi-Fi Waves, Dice, Bell, Sunburst -->
  <g transform="translate(24,348) rotate(26)">
    <path d="M22 10v16a7 7 0 0 1-14 0V8a5 5 0 0 1 10 0v15a3 3 0 0 1-6 0V11"/>
  </g>
  <g transform="translate(96,348) rotate(-14)">
    <path d="M18 35s12-11.5 12-20a12 12 0 1 0-24 0c0 8.5 12 20 12 20Z"/>
    <circle cx="18" cy="15" r="4"/>
  </g>
  <g transform="translate(170,354) rotate(8)">
    <path d="M4 12a22 22 0 0 1 30 0M9 18a15 15 0 0 1 20 0M14 24a8 8 0 0 1 10 0"/>
    <circle cx="19" cy="30" r="2" fill="currentColor" stroke="none"/>
  </g>
  <g transform="translate(250,352) rotate(-15)">
    <rect x="4" y="4" width="28" height="28" rx="6"/>
    <circle cx="12" cy="12" r="2" fill="currentColor" stroke="none"/>
    <circle cx="24" cy="12" r="2" fill="currentColor" stroke="none"/>
    <circle cx="18" cy="18" r="2" fill="currentColor" stroke="none"/>
    <circle cx="12" cy="24" r="2" fill="currentColor" stroke="none"/>
    <circle cx="24" cy="24" r="2" fill="currentColor" stroke="none"/>
  </g>
  <g transform="translate(324,350) rotate(13)">
    <path d="M18 4a10 10 0 0 1 10 10c0 7 3 10 5 12H3c2-2 5-5 5-12A10 10 0 0 1 18 4Z"/>
    <path d="M15 29a3.2 3.2 0 0 0 6 0"/>
  </g>
  <g transform="translate(394,352) rotate(-8)">
    <circle cx="18" cy="18" r="7"/>
    <path d="M18 3v4M18 29v4M3 18h4M29 18h4M7.4 7.4l2.8 2.8M25.8 25.8l2.8 2.8M28.6 7.4l-2.8 2.8M10.2 25.8l-2.8 2.8"/>
  </g>

  <!-- Subtle filler dots & tiny rings so the tile feels rich & balanced like WhatsApp doodles -->
  <circle cx="78" cy="64" r="2.2"/>
  <circle cx="158" cy="72" r="1.8"/>
  <circle cx="308" cy="70" r="2.4"/>
  <circle cx="68" cy="152" r="2"/>
  <circle cx="228" cy="148" r="2.2"/>
  <circle cx="372" cy="156" r="1.8"/>
  <circle cx="144" cy="236" r="2.4"/>
  <circle cx="298" cy="234" r="1.8"/>
  <circle cx="68" cy="316" r="1.8"/>
  <circle cx="228" cy="322" r="2.2"/>
  <circle cx="372" cy="314" r="2.4"/>
  <circle cx="152" cy="408" r="2"/>
  <circle cx="302" cy="412" r="2"/>
  <circle cx="426" cy="418" r="2"/>
`;

export function buildNexchatDoodlesSvg({
  bg = '#0b141a',
  stroke = '#e9edef',
  opacity = 0.068,
  includeBgRect = true,
} = {}) {
  const rect = includeBgRect ? `<rect width="440" height="440" fill="${bg}"/>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="440" height="440" viewBox="0 0 440 440">${rect}<g fill="none" stroke="${stroke}" color="${stroke}" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" opacity="${opacity}">${DOODLE_SHAPES_MARKUP}</g></svg>`;
}

export const toSvgDataUri = (svg) => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg.replace(/\s+/g, ' ').trim());

export const NEXCHAT_DOODLES_DARK_URI = toSvgDataUri(
  buildNexchatDoodlesSvg({ bg: '#0b141a', stroke: '#e9edef', opacity: 0.068, includeBgRect: true })
);

export const NEXCHAT_DOODLES_LIGHT_URI = toSvgDataUri(
  buildNexchatDoodlesSvg({ bg: '#efeae2', stroke: '#1f2937', opacity: 0.075, includeBgRect: true })
);

export const NEXCHAT_DOODLES_DARK_OVERLAY_URI = toSvgDataUri(
  buildNexchatDoodlesSvg({ stroke: '#e9edef', opacity: 0.068, includeBgRect: false })
);

export const NEXCHAT_DOODLES_LIGHT_OVERLAY_URI = toSvgDataUri(
  buildNexchatDoodlesSvg({ stroke: '#111827', opacity: 0.062, includeBgRect: false })
);
