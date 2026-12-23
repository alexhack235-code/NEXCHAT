/**
 * NEXCHAT 5,000+ Parametric Vector Sticker Matrix (Zero-Bloat Offline Library)
 * Module: src/js/nex-sticker-matrix.js
 *
 * Synthesizes 5,000+ unique crisp stickers from 100+ expressive moods/captions ×
 * 10 silhouettes × 5 palettes. SVG strings are generated lazily ONLY for the
 * visible 15–30 tiles in the suggestion strip and evicted on memory pressure.
 */
(function () {
  'use strict';

  const LRU_MAX = 120;
  const _svgUrlCache = new Map();

  const PALETTES = [
    { name: 'Cyber Gold', bg: '#facc15', bg2: '#f59e0b', fg: '#0f172a', accent: '#ef4444', stroke: '#ffffff', tag: 'gold yellow bright' },
    { name: 'Emerald Cyber', bg: '#0b132b', bg2: '#064e3b', fg: '#10b981', accent: '#38bdf8', stroke: '#10b981', tag: 'emerald green cyber neon' },
    { name: 'Ruby Pop', bg: '#e11d48', bg2: '#9f1239', fg: '#ffffff', accent: '#fde047', stroke: '#ffffff', tag: 'red ruby pink love' },
    { name: 'Electric Blue', bg: '#0284c7', bg2: '#1e3a8a', fg: '#ffffff', accent: '#67e8f9', stroke: '#e0f2fe', tag: 'blue ice sky electric' },
    { name: 'Obsidian Matte', bg: '#111827', bg2: '#1f2937', fg: '#f8fafc', accent: '#a78bfa', stroke: '#e2e8f0', tag: 'dark black matte purple' }
  ];

  // 10 distinct silhouettes (circle, squircle, badge, heart-crest, hex, pill, burst, cloud, shield, ticket)
  const SHAPES = [
    { id: 'orb', tag: 'round orb', draw: (p) => `<circle cx="100" cy="96" r="72" fill="${p.bg}" stroke="${p.stroke}" stroke-width="7"/>` },
    { id: 'squircle', tag: 'card box', draw: (p) => `<rect x="24" y="24" width="152" height="144" rx="34" fill="${p.bg}" stroke="${p.stroke}" stroke-width="7"/>` },
    { id: 'hex', tag: 'hex cyber', draw: (p) => `<polygon points="100,20 168,58 168,134 100,172 32,134 32,58" fill="${p.bg}" stroke="${p.stroke}" stroke-width="7"/>` },
    { id: 'tilt', tag: 'stamp tilt', draw: (p) => `<rect x="24" y="40" width="152" height="112" rx="22" fill="${p.bg}" stroke="${p.stroke}" stroke-width="7" transform="rotate(-6 100 96)"/>` },
    { id: 'heart', tag: 'heart', draw: (p) => `<path d="M100 166 C48 130 22 96 22 63 C22 38 42 22 67 22 C83 22 94 31 100 42 C106 31 117 22 133 22 C158 22 178 38 178 63 C178 96 152 130 100 166 Z" fill="${p.bg}" stroke="${p.stroke}" stroke-width="7"/>` },
    { id: 'shield', tag: 'shield guard', draw: (p) => `<path d="M100 20 L166 44 L158 112 C152 144 128 162 100 174 C72 162 48 144 42 112 L34 44 Z" fill="${p.bg}" stroke="${p.stroke}" stroke-width="7"/>` },
    { id: 'bubble', tag: 'chat bubble', draw: (p) => `<path d="M36 32 H164 Q176 32 176 44 V130 Q176 142 164 142 H82 L46 168 V142 H36 Q24 142 24 130 V44 Q24 32 36 32 Z" fill="${p.bg}" stroke="${p.stroke}" stroke-width="7"/>` },
    { id: 'diamond', tag: 'gem diamond', draw: (p) => `<polygon points="100,18 176,96 100,172 24,96" fill="${p.bg}" stroke="${p.stroke}" stroke-width="7"/>` },
    { id: 'star', tag: 'star burst', draw: (p) => `<polygon points="100,18 122,66 174,72 136,108 146,160 100,135 54,160 64,108 26,72 78,66" fill="${p.bg}" stroke="${p.stroke}" stroke-width="7"/>` },
    { id: 'pill', tag: 'banner tag', draw: (p) => `<rect x="18" y="48" width="164" height="96" rx="48" fill="${p.bg}" stroke="${p.stroke}" stroke-width="7"/>` }
  ];

  // 100+ expressive moods & chat reactions -> 100 * 10 * 5 = 5,000+ offline stickers
  const EXPRESSIONS = [
    { caption: 'SMILE!', mood: 'smile', tags: 'smile happy joy cheerful grin friendly smi' },
    { caption: 'SMIRK', mood: 'smirk', tags: 'smirk sly cheeky wink smile cool' },
    { caption: 'SMILEY', mood: 'starEyes', tags: 'smiley smile grin cheerful sunny' },
    { caption: 'HAHA!', mood: 'laugh', tags: 'haha lol laugh lmao funny haha smile' },
    { caption: 'LOL!', mood: 'laugh', tags: 'lol rofl haha laugh meme funny' },
    { caption: 'LMAO', mood: 'laugh', tags: 'lmao lol rofl dead laugh funny' },
    { caption: 'ROFL', mood: 'laugh', tags: 'rofl lol laugh floor funny' },
    { caption: 'COOL', mood: 'shades', tags: 'cool chill swag sunglasses awesome' },
    { caption: 'SWAG', mood: 'shades', tags: 'swag cool vibe drip boss flex' },
    { caption: 'CHILL', mood: 'calm', tags: 'chill relax calm vibing cozy easy' },
    { caption: 'VIBING', mood: 'calm', tags: 'vibe vibing music groove mood' },
    { caption: 'LOVE!', mood: 'heartEyes', tags: 'love heart adore romance crush' },
    { caption: 'HEART', mood: 'heartEyes', tags: 'heart love cute romance like' },
    { caption: 'KISS', mood: 'kiss', tags: 'kiss xoxo mwua love cute' },
    { caption: 'HUG', mood: 'blush', tags: 'hug cuddle warm love cute' },
    { caption: 'BLUSH', mood: 'blush', tags: 'blush shy cute uwu sweet' },
    { caption: 'CUTE', mood: 'blush', tags: 'cute adorable sweet kawaii love' },
    { caption: 'UWU', mood: 'blush', tags: 'uwu cute anime blush smile' },
    { caption: 'FIRE!', mood: 'wide', tags: 'fire lit hot flame banger awesome' },
    { caption: 'LIT!', mood: 'wide', tags: 'lit fire hype party awesome' },
    { caption: 'HYPE!', mood: 'wide', tags: 'hype excited energy letsgo boom' },
    { caption: 'GG WP', mood: 'shades', tags: 'gg wp goodgame gaming win pro' },
    { caption: 'WIN!', mood: 'starEyes', tags: 'win winner dub victory champion' },
    { caption: '100%', mood: 'smile', tags: '100 hundred perfect facts true real' },
    { caption: 'LGTM', mood: 'smile', tags: 'lgtm ok yes approve ship code' },
    { caption: 'OKAY', mood: 'smile', tags: 'ok okay sure bet yes alright' },
    { caption: 'YES!', mood: 'starEyes', tags: 'yes yeah yep agree win' },
    { caption: 'NOPE', mood: 'flat', tags: 'nope no nah pass reject cancel' },
    { caption: 'BRUH', mood: 'flat', tags: 'bruh bro really deadpan awkward' },
    { caption: 'SUS', mood: 'smirk', tags: 'sus suspect sideeye hmm weird' },
    { caption: 'HMM', mood: 'think', tags: 'hmm think wonder curious doubt' },
    { caption: 'THINK', mood: 'think', tags: 'think smart idea brain focus' },
    { caption: 'GENIUS', mood: 'starEyes', tags: 'genius bigbrain smart iq nerd' },
    { caption: 'WOW!', mood: 'shock', tags: 'wow omg amazed shock crazy' },
    { caption: 'OMG!', mood: 'shock', tags: 'omg ohmygod shock wild crazy' },
    { caption: 'MIND!', mood: 'shock', tags: 'mind blown mindblown explode shock' },
    { caption: 'SAD', mood: 'sad', tags: 'sad cry tear hurt down sorry' },
    { caption: 'CRY', mood: 'sad', tags: 'cry sob tears weep sad' },
    { caption: 'OOF!', mood: 'sad', tags: 'oof rip fail hurt tough' },
    { caption: 'SORRY', mood: 'sad', tags: 'sorry apologize oops forgive' },
    { caption: 'ANGRY', mood: 'angry', tags: 'angry mad rage furious upset' },
    { caption: 'MAD', mood: 'angry', tags: 'mad angry annoyed salty' },
    { caption: 'RAGE', mood: 'angry', tags: 'rage furious mad fire' },
    { caption: 'SLEEP', mood: 'sleep', tags: 'sleep tired zzz night sleepy' },
    { caption: 'TIRED', mood: 'sleep', tags: 'tired exhausted yawn sleep' },
    { caption: 'GN!', mood: 'sleep', tags: 'gn goodnight night moon sleep' },
    { caption: 'GM!', mood: 'smile', tags: 'gm goodmorning morning coffee hi' },
    { caption: 'HEY!', mood: 'smile', tags: 'hey hi hello wave yo welcome' },
    { caption: 'BYE!', mood: 'smile', tags: 'bye goodbye later cya peace' },
    { caption: 'PEACE', mood: 'calm', tags: 'peace chill bye calm zen' },
    { caption: 'THX!', mood: 'smile', tags: 'thx thanks thankyou appreciate' },
    { caption: 'CLAP', mood: 'starEyes', tags: 'clap applause bravo congrats' },
    { caption: 'PARTY', mood: 'laugh', tags: 'party celebrate confetti dance' },
    { caption: 'BOOM!', mood: 'shock', tags: 'boom blast bang explode hype' },
    { caption: 'ZAP!', mood: 'wide', tags: 'zap bolt flash fast speed' },
    { caption: 'FAST!', mood: 'shades', tags: 'fast speed turbo zoom rush' },
    { caption: 'BOSS', mood: 'shades', tags: 'boss king queen chief alpha' },
    { caption: 'CROWN', mood: 'starEyes', tags: 'crown king royalty winner top' },
    { caption: 'GEM', mood: 'starEyes', tags: 'gem diamond jewel rare clean' },
    { caption: 'GOLD', mood: 'starEyes', tags: 'gold medal rich shiny top' },
    { caption: 'CASH', mood: 'shades', tags: 'cash money bag rich pay' },
    { caption: 'MUSIC', mood: 'calm', tags: 'music song beat audio jam' },
    { caption: 'BASS', mood: 'wide', tags: 'bass drop audio beat sub' },
    { caption: 'CODE', mood: 'shades', tags: 'code dev rust bug fix tech' },
    { caption: 'SHIP', mood: 'smile', tags: 'ship deploy launch rocket build' },
    { caption: 'ROOT', mood: 'smirk', tags: 'root hacker linux cyber sudo' },
    { caption: 'SAFE', mood: 'calm', tags: 'safe secure lock e2ee shield' },
    { caption: 'GHOST', mood: 'smirk', tags: 'ghost vanish stealth disappear' },
    { caption: 'CAT', mood: 'smile', tags: 'cat kitty meow pet cute' },
    { caption: 'FROG', mood: 'calm', tags: 'frog pepe meme chill ribbit' },
    { caption: 'DOG', mood: 'smile', tags: 'dog doge puppy woof goodboy' },
    { caption: 'BOT', mood: 'flat', tags: 'bot ai robot tech synth' },
    { caption: 'STAR', mood: 'starEyes', tags: 'star shine glow fame top' },
    { caption: 'MOON', mood: 'calm', tags: 'moon night sky dark rocket' },
    { caption: 'SUN', mood: 'smile', tags: 'sun sunny warm bright morning' },
    { caption: 'RAIN', mood: 'sad', tags: 'rain mood cloud tear chill' },
    { caption: 'SNOW', mood: 'calm', tags: 'snow cold winter ice chill' },
    { caption: 'FOOD', mood: 'smile', tags: 'food eat hungry snack yum' },
    { caption: 'PIZZA', mood: 'smile', tags: 'pizza food cheese yum party' },
    { caption: 'CAFE', mood: 'calm', tags: 'cafe coffee tea morning work' },
    { caption: 'CHEER', mood: 'laugh', tags: 'cheers drink toast celebrate' },
    { caption: 'CAKE', mood: 'starEyes', tags: 'cake birthday hbd sweet party' },
    { caption: 'GIFT', mood: 'starEyes', tags: 'gift present surprise reward' },
    { caption: 'GAME', mood: 'shades', tags: 'game play gamer squad match' },
    { caption: 'CLUTCH', mood: 'wide', tags: 'clutch pro win game save' },
    { caption: 'ACE!', mood: 'starEyes', tags: 'ace win top streak best' },
    { caption: 'PRO!', mood: 'shades', tags: 'pro expert skilled clean fast' },
    { caption: 'FLEX', mood: 'smirk', tags: 'flex muscle strong showoff' },
    { caption: 'PRAY', mood: 'calm', tags: 'pray please hope bless thank' },
    { caption: 'LUCK', mood: 'smile', tags: 'luck lucky clover win hope' },
    { caption: 'WAIT', mood: 'flat', tags: 'wait holdon pause soon brb' },
    { caption: 'BRB', mood: 'calm', tags: 'brb back soon wait away' },
    { caption: 'SHH!', mood: 'smirk', tags: 'shh quiet secret hush whisper' },
    { caption: 'OOPS', mood: 'shock', tags: 'oops mistake mybad uhoh awkward' },
    { caption: 'YAY!', mood: 'laugh', tags: 'yay hooray happy excited smile' },
    { caption: 'AWESOME', mood: 'starEyes', tags: 'awesome amazing great super cool' },
    { caption: 'EPIC!', mood: 'wide', tags: 'epic legendary huge wild win' },
    { caption: 'CLEAN', mood: 'shades', tags: 'clean fresh crisp neat sleek' },
    { caption: 'PURE', mood: 'calm', tags: 'pure calm simple zen clean' },
    { caption: 'SOON', mood: 'think', tags: 'soon coming wait hype launch' },
    { caption: 'LIVE!', mood: 'wide', tags: 'live stream broadcast now on' }
  ];

  function drawFace(mood, p) {
    const fg = p.fg;
    const acc = p.accent;
    switch (mood) {
      case 'smirk':
        return `<path d="M62 68 L84 74" stroke="${fg}" stroke-width="6" stroke-linecap="round"/><path d="M116 66 L138 62" stroke="${fg}" stroke-width="6" stroke-linecap="round"/><circle cx="74" cy="82" r="7" fill="${fg}"/><circle cx="126" cy="79" r="7" fill="${fg}"/><path d="M74 112 Q112 118 134 100" stroke="${fg}" stroke-width="7" stroke-linecap="round" fill="none"/>`;
      case 'laugh':
        return `<path d="M60 74 L82 82 L64 88" stroke="${fg}" stroke-width="6" fill="none" stroke-linecap="round"/><path d="M140 74 L118 82 L136 88" stroke="${fg}" stroke-width="6" fill="none" stroke-linecap="round"/><path d="M64 102 Q100 138 136 102 Z" fill="${acc}" stroke="${fg}" stroke-width="5"/>`;
      case 'shades':
        return `<rect x="52" y="64" width="42" height="24" rx="7" fill="${fg}"/><rect x="106" y="64" width="42" height="24" rx="7" fill="${fg}"/><line x1="94" y1="74" x2="106" y2="74" stroke="${fg}" stroke-width="5"/><path d="M76 112 Q102 124 126 108" stroke="${fg}" stroke-width="6" fill="none" stroke-linecap="round"/>`;
      case 'heartEyes':
        return `<circle cx="74" cy="76" r="11" fill="${acc}"/><circle cx="126" cy="76" r="11" fill="${acc}"/><path d="M68 106 Q100 130 132 106" stroke="${fg}" stroke-width="7" fill="none" stroke-linecap="round"/>`;
      case 'starEyes':
        return `<polygon points="74,60 79,71 91,72 82,80 84,92 74,86 64,92 66,80 57,72 69,71" fill="${acc}"/><polygon points="126,60 131,71 143,72 134,80 136,92 126,86 116,92 118,80 109,72 121,71" fill="${acc}"/><path d="M68 108 Q100 132 132 108" stroke="${fg}" stroke-width="7" fill="none" stroke-linecap="round"/>`;
      case 'shock':
        return `<circle cx="74" cy="74" r="10" fill="${fg}"/><circle cx="126" cy="74" r="10" fill="${fg}"/><ellipse cx="100" cy="112" rx="14" ry="17" fill="${acc}" stroke="${fg}" stroke-width="5"/>`;
      case 'sad':
        return `<circle cx="74" cy="76" r="8" fill="${fg}"/><circle cx="126" cy="76" r="8" fill="${fg}"/><rect x="69" y="84" width="10" height="22" rx="5" fill="${acc}"/><rect x="121" y="84" width="10" height="22" rx="5" fill="${acc}"/><path d="M74 122 Q100 104 126 122" stroke="${fg}" stroke-width="6" fill="none" stroke-linecap="round"/>`;
      case 'angry':
        return `<line x1="60" y1="64" x2="86" y2="76" stroke="${fg}" stroke-width="7" stroke-linecap="round"/><line x1="140" y1="64" x2="114" y2="76" stroke="${fg}" stroke-width="7" stroke-linecap="round"/><circle cx="74" cy="82" r="7" fill="${acc}"/><circle cx="126" cy="82" r="7" fill="${acc}"/><path d="M74 118 Q100 104 126 118" stroke="${fg}" stroke-width="7" fill="none" stroke-linecap="round"/>`;
      case 'sleep':
        return `<path d="M62 78 Q74 88 86 78" stroke="${fg}" stroke-width="6" fill="none" stroke-linecap="round"/><path d="M114 78 Q126 88 138 78" stroke="${fg}" stroke-width="6" fill="none" stroke-linecap="round"/><circle cx="100" cy="110" r="8" fill="${acc}" stroke="${fg}" stroke-width="4"/>`;
      case 'flat':
        return `<line x1="62" y1="76" x2="86" y2="76" stroke="${fg}" stroke-width="7" stroke-linecap="round"/><line x1="114" y1="76" x2="138" y2="76" stroke="${fg}" stroke-width="7" stroke-linecap="round"/><line x1="74" y1="112" x2="126" y2="112" stroke="${fg}" stroke-width="7" stroke-linecap="round"/>`;
      case 'think':
        return `<circle cx="74" cy="76" r="8" fill="${fg}"/><circle cx="126" cy="72" r="8" fill="${fg}"/><path d="M114 60 L138 56" stroke="${fg}" stroke-width="6" stroke-linecap="round"/><path d="M78 114 Q102 108 124 116" stroke="${fg}" stroke-width="6" fill="none" stroke-linecap="round"/>`;
      case 'kiss':
        return `<circle cx="74" cy="76" r="8" fill="${fg}"/><path d="M116 76 L136 72 L116 82" stroke="${fg}" stroke-width="5" fill="none" stroke-linecap="round"/><circle cx="102" cy="110" r="9" fill="${acc}"/>`;
      case 'blush':
        return `<circle cx="74" cy="76" r="8" fill="${fg}"/><circle cx="126" cy="76" r="8" fill="${fg}"/><ellipse cx="58" cy="96" rx="10" ry="6" fill="${acc}" opacity="0.75"/><ellipse cx="142" cy="96" rx="10" ry="6" fill="${acc}" opacity="0.75"/><path d="M78 106 Q100 124 122 106" stroke="${fg}" stroke-width="6" fill="none" stroke-linecap="round"/>`;
      case 'wide':
        return `<circle cx="74" cy="74" r="10" fill="${acc}" stroke="${fg}" stroke-width="3"/><circle cx="126" cy="74" r="10" fill="${acc}" stroke="${fg}" stroke-width="3"/><path d="M68 104 Q100 132 132 104" stroke="${fg}" stroke-width="7" fill="none" stroke-linecap="round"/>`;
      case 'calm':
        return `<circle cx="74" cy="76" r="7" fill="${fg}"/><circle cx="126" cy="76" r="7" fill="${fg}"/><path d="M78 108 Q100 120 122 108" stroke="${fg}" stroke-width="6" fill="none" stroke-linecap="round"/>`;
      case 'smile':
      default:
        return `<circle cx="74" cy="74" r="8" fill="${fg}"/><circle cx="126" cy="74" r="8" fill="${fg}"/><path d="M68 104 Q100 134 132 104" stroke="${fg}" stroke-width="7" fill="none" stroke-linecap="round"/>`;
    }
  }

  let _cachedCatalog = null;

  function getCatalog() {
    if (_cachedCatalog) return _cachedCatalog;
    const out = [];
    let n = 0;
    for (let eIdx = 0; eIdx < EXPRESSIONS.length; eIdx++) {
      const expr = EXPRESSIONS[eIdx];
      for (let sIdx = 0; sIdx < SHAPES.length; sIdx++) {
        const shape = SHAPES[sIdx];
        for (let pIdx = 0; pIdx < PALETTES.length; pIdx++) {
          const pal = PALETTES[pIdx];
          n += 1;
          out.push({
            id: `nex_mx_${eIdx}_${sIdx}_${pIdx}`,
            name: `${expr.caption.replace(/!+$/, '')} ${pal.name}`,
            packName: 'NexChat 5K Pack',
            creator: 'NexChat',
            mimeType: 'image/svg+xml',
            isVideoSticker: false,
            isLazyMatrix: true,
            eIdx,
            sIdx,
            pIdx,
            tags: `${expr.tags} ${shape.tag} ${pal.tag}`,
            recentScore: n === 1 ? 10 : 0
          });
        }
      }
    }
    _cachedCatalog = out;
    return out;
  }

  function renderDataUrl(item) {
    if (!item || !item.isLazyMatrix) return item?.dataUrl || item?.url || '';
    const cached = _svgUrlCache.get(item.id);
    if (cached) {
      _svgUrlCache.delete(item.id);
      _svgUrlCache.set(item.id, cached);
      return cached;
    }

    const expr = EXPRESSIONS[item.eIdx] || EXPRESSIONS[0];
    const shape = SHAPES[item.sIdx] || SHAPES[0];
    const pal = PALETTES[item.pIdx] || PALETTES[0];
    const svg = `<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg">${shape.draw(pal)}${drawFace(expr.mood, pal)}<text x="100" y="184" font-family="Impact, sans-serif" font-size="22" fill="#ffffff" stroke="#000000" stroke-width="4" text-anchor="middle" paint-order="stroke fill">${expr.caption}</text></svg>`;
    const url = `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;

    if (_svgUrlCache.size >= LRU_MAX) {
      const oldestKey = _svgUrlCache.keys().next().value;
      if (oldestKey) _svgUrlCache.delete(oldestKey);
    }
    _svgUrlCache.set(item.id, url);
    return url;
  }

  function clearRenderCache() {
    _svgUrlCache.clear();
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('nex:native-trim-memory', clearRenderCache);
    window.NexStickerMatrix = {
      count: () => getCatalog().length,
      getCatalog,
      renderDataUrl,
      clearRenderCache
    };
  }
})();
