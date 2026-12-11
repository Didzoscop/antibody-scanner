// Usage : npm install opentype.js@1.3.4 puis node tools/greek-font.js (écrit fonts/ByteBounceGreek.ttf)
// Police complémentaire : lettres grecques en pixels sur la grille de ByteBounce (pixel = 64 unités, 1024 / em,
// minuscules 5 px de haut posées à y = 128, hautes 6 px, 1 px sous la ligne, chasse = largeur + 1 px)
const ot = require('opentype.js'), fs = require('fs');
const BB = ot.loadSync(require('path').join(__dirname, '../fonts/ByteBounce.ttf'));
const P = 64, BASE = 128;
// kind : x = minuscule (5 lignes), a = haute (6 lignes), d = descend d'une ligne de plus en bas
const G = {
  'α': ['x', ['.###.##', '##..##.', '##..##.', '##..##.', '.###.##']],
  'β': ['ad', ['.####.', '##..##', '#####.', '##..##', '##..##', '#####.', '##....']],
  'γ': ['xd', ['##..##', '##..##', '.#..#.', '.####.', '..##..', '..##..']],
  'δ': ['a', ['.####.', '##....', '.####.', '##..##', '##..##', '.####.']],
  'ε': ['x', ['.####.', '##....', '.###..', '##....', '.####.']],
  'ζ': ['ad', ['######', '...##.', '..##..', '.##...', '##....', '.####.', '....##']],
  'η': ['xd', ['#####.', '##..##', '##..##', '##..##', '##..##', '....##']],
  'θ': ['a', ['.####.', '##..##', '######', '##..##', '##..##', '.####.']],
  'ι': ['x', ['##.', '##.', '##.', '##.', '.##']],
  'κ': ['x', ['##..##', '##.##.', '####..', '##.##.', '##..##']],
  'λ': ['a', ['##....', '.##...', '..##..', '.####.', '##..##', '##..##']],
  'ν': ['x', ['##..##', '##..##', '##..##', '.####.', '..##..']],
  'ξ': ['ad', ['######', '.##...', '####..', '##....', '##....', '.####.', '...##.']],
  'ο': ['x', ['.####.', '##..##', '##..##', '##..##', '.####.']],
  'π': ['x', ['######', '.##.##', '.##.##', '.##.##', '.##.##']],
  'ρ': ['xd', ['.####.', '##..##', '##..##', '##..##', '#####.', '##....']],
  'ς': ['xd', ['.####.', '##....', '##....', '.###..', '...##.', '..##..']],
  'σ': ['x', ['.#####', '##.##.', '##..##', '##..##', '.####.']],
  'τ': ['x', ['######', '..##..', '..##..', '..##..', '...##.']],
  'υ': ['x', ['##..##', '##..##', '##..##', '##..##', '.####.']],
  'φ': ['ad', ['..##..', '.####.', '#.##.#', '#.##.#', '.####.', '..##..', '..##..']],
  'χ': ['xd', ['##..##', '.####.', '..##..', '.####.', '##..##', '##..##']],
  'ψ': ['ad', ['..##..', '#.##.#', '#.##.#', '#.##.#', '.####.', '..##..', '..##..']],
  'ω': ['x', ['.##..##.', '##....##', '##.##.##', '##.##.##', '.##..##.']],
  'Γ': ['a', ['######', '##....', '##....', '##....', '##....', '##....']],
  'Δ': ['a', ['..##..', '.####.', '.#..#.', '##..##', '##..##', '######']],
  'Θ': ['a', ['.####.', '##..##', '#.##.#', '#.##.#', '##..##', '.####.']],
  'Λ': ['a', ['..##..', '.####.', '.#..#.', '##..##', '##..##', '##..##']],
  'Ξ': ['a', ['######', '......', '.####.', '......', '......', '######']],
  'Π': ['a', ['######', '##..##', '##..##', '##..##', '##..##', '##..##']],
  'Σ': ['a', ['######', '.##...', '..##..', '.##...', '##....', '######']],
  'Φ': ['a', ['..##..', '.####.', '#.##.#', '#.##.#', '.####.', '..##..']],
  'Ψ': ['a', ['#.##.#', '#.##.#', '#.##.#', '.####.', '..##..', '..##..']],
  'Ω': ['a', ['.####.', '##..##', '##..##', '##..##', '.#..#.', '##..##']],
};
// lettres identiques au latin : copiées de ByteBounce (μ = µ, Α = A…)
const SAME = { 'μ': 'µ', 'Α': 'A', 'Β': 'B', 'Ε': 'E', 'Ζ': 'Z', 'Η': 'H', 'Ι': 'I', 'Κ': 'K', 'Μ': 'M', 'Ν': 'N', 'Ο': 'O', 'Ρ': 'P', 'Τ': 'T', 'Υ': 'Y', 'Χ': 'X' };
const glyphs = [new ot.Glyph({ name: '.notdef', unicode: 0, advanceWidth: 448, path: new ot.Path() })];
for (const [ch, [kind, rows]] of Object.entries(G)){
  const path = new ot.Path(), w = Math.max(...rows.map(r => r.length));
  const top = (kind[0] === 'a' ? BASE + 6 * P : BASE + 5 * P);
  rows.forEach((r, i) => [...r].forEach((px, c) => {
    if (px !== '#') return;
    const x = c * P, y = top - i * P;
    path.moveTo(x, y); path.lineTo(x, y - P); path.lineTo(x + P, y - P); path.lineTo(x + P, y); path.close();
  }));
  glyphs.push(new ot.Glyph({ name: 'g' + ch.codePointAt(0).toString(16), unicode: ch.codePointAt(0), advanceWidth: (w + 1) * P, path }));
}
for (const [ch, src] of Object.entries(SAME)){
  const g = BB.charToGlyph(src);
  glyphs.push(new ot.Glyph({ name: 'g' + ch.codePointAt(0).toString(16), unicode: ch.codePointAt(0), advanceWidth: g.advanceWidth, path: g.path }));
}
const font = new ot.Font({ familyName: 'ByteBounce Greek', styleName: 'Regular', unitsPerEm: 1024, ascender: 704, descender: 0, glyphs });
fs.writeFileSync(process.argv[2] || require('path').join(__dirname, '../fonts/ByteBounceGreek.ttf'), Buffer.from(font.toArrayBuffer()));
console.log('glyphs', glyphs.length);
