/**
 * CSS Color 4 の色の形 (lab / lch / oklab / oklch / color(srgb)) と hsl を sRGB 8bit に変える。
 *
 * Chrome は、これらの形で指定された色を getComputedStyle で rgb() に直さず、そのままの形で返す
 * (Tailwind v4 と shadcn/ui のページで要素の色の半分以上が lab() / oklab() だった。2026-12-16 実測)。
 * 照合は rgb で行うので、ここで読めないとそのページの色はどれも照合できない。
 *
 * 色域の外の値は各チャンネルを 0..255 に切り詰める。Chrome の canvas も同じ結果を返した
 * (`colorSpace.test.ts` の表)。
 */

export interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

type Vec3 = [number, number, number];

const mul = (m: number[][], v: Vec3): Vec3 => [
  m[0][0] * v[0] + m[0][1] * v[1] + m[0][2] * v[2],
  m[1][0] * v[0] + m[1][1] * v[1] + m[1][2] * v[2],
  m[2][0] * v[0] + m[2][1] * v[1] + m[2][2] * v[2],
];

/** 線形 sRGB (0..1) → ガンマ補正して 0..255 の整数 */
function linearToByte(c: number): number {
  const s = c <= 0.0031308 ? 12.92 * c : 1.055 * Math.sign(c) * Math.abs(c) ** (1 / 2.4) - 0.055;
  return Math.round(Math.min(1, Math.max(0, s)) * 255);
}

const toBytes = (lin: Vec3): Vec3 => [linearToByte(lin[0]), linearToByte(lin[1]), linearToByte(lin[2])];

// 行列の値は CSS Color 4 の参照実装 (https://www.w3.org/TR/css-color-4/#color-conversion-code)
const D50_TO_D65 = [
  [0.9554734527042182, -0.023098536874261423, 0.0632593086610217],
  [-0.028369706963208136, 1.0099954580058226, 0.021041398966943008],
  [0.012314001688319899, -0.020507696433477912, 1.3303659366080753],
];
const XYZ_D65_TO_LINEAR_SRGB = [
  [3.2409699419045226, -1.537383177570094, -0.4986107602930034],
  [-0.9692436362808796, 1.8759675015077202, 0.04155505740717559],
  [0.05563007969699366, -0.20397695888897652, 1.0569715142428786],
];
const D50_WHITE: Vec3 = [0.3457 / 0.3585, 1, (1 - 0.3457 - 0.3585) / 0.3585];

function labToLinearSrgb(L: number, a: number, b: number): Vec3 {
  const k = 24389 / 27;
  const e = 216 / 24389;
  const fy = (L + 16) / 116;
  const fx = a / 500 + fy;
  const fz = fy - b / 200;
  const xr = fx ** 3 > e ? fx ** 3 : (116 * fx - 16) / k;
  const yr = L > k * e ? fy ** 3 : L / k;
  const zr = fz ** 3 > e ? fz ** 3 : (116 * fz - 16) / k;
  const xyzD50: Vec3 = [xr * D50_WHITE[0], yr * D50_WHITE[1], zr * D50_WHITE[2]];
  return mul(XYZ_D65_TO_LINEAR_SRGB, mul(D50_TO_D65, xyzD50));
}

function oklabToLinearSrgb(L: number, a: number, b: number): Vec3 {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

function srgbByteFromUnit(c: number): number {
  return Math.round(Math.min(1, Math.max(0, c)) * 255);
}

function hslToBytes(h: number, s: number, l: number): Vec3 {
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    const a = s * Math.min(l, 1 - l);
    return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [srgbByteFromUnit(f(0)), srgbByteFromUnit(f(8)), srgbByteFromUnit(f(4))];
}

const NUM = '[+-]?(?:\\d+\\.?\\d*|\\.\\d+)(?:e[+-]?\\d+)?';

/** 1 つの成分を数に。`none` は 0 (CSS Color 4 の「欠けた成分」)。percentScale は % のときの 100% の値 */
function component(token: string, percentScale: number): number | null {
  if (token === 'none') return 0;
  const m = token.match(new RegExp(`^(${NUM})(%|deg)?$`, 'i'));
  if (!m) return null;
  const n = parseFloat(m[1]);
  return m[2] === '%' ? (n / 100) * percentScale : n;
}

function alphaOf(token: string | undefined): number | null {
  if (token === undefined) return 1;
  const a = component(token.trim(), 1);
  return a === null ? null : Math.min(1, Math.max(0, a));
}

/**
 * 関数の形の色を読む。読めない形 (display-p3 などの色空間、相対色、var() 入り) は null。
 * 呼び出し側 (parseColor) が #hex と rgb() を先に処理する。
 */
export function parseCssColor4(value: string): Rgba | null {
  const m = value.trim().match(/^(lab|lch|oklab|oklch|color|hsla?)\(\s*(.*?)\s*\)$/i);
  if (!m) return null;
  const fn = m[1].toLowerCase();
  let body = m[2];
  if (fn === 'color') {
    const space = body.match(/^srgb\s+(.*)$/i);
    if (!space) return null;
    body = space[1];
  }
  // 旧来のカンマ区切り (hsl(210, 50%, 40%, 0.5)) は 4 つめをアルファにする
  let alphaToken: string | undefined;
  let parts: string[];
  if (body.includes(',')) {
    parts = body.split(',').map((t) => t.trim());
    if (parts.length === 4) alphaToken = parts.pop();
  } else {
    const [main, alpha] = body.split('/');
    alphaToken = alpha;
    parts = main.trim().split(/\s+/);
  }
  if (parts.length !== 3) return null;
  const a = alphaOf(alphaToken);
  if (a === null) return null;

  let rgb: Vec3 | null = null;
  if (fn === 'lab' || fn === 'lch') {
    const L = component(parts[0], 100);
    const c1 = component(parts[1], fn === 'lab' ? 125 : 150);
    const c2 = component(parts[2], fn === 'lab' ? 125 : 1);
    if (L === null || c1 === null || c2 === null) return null;
    const [A, B] = fn === 'lab' ? [c1, c2] : [c1 * Math.cos((c2 * Math.PI) / 180), c1 * Math.sin((c2 * Math.PI) / 180)];
    rgb = toBytes(labToLinearSrgb(L, A, B));
  } else if (fn === 'oklab' || fn === 'oklch') {
    const L = component(parts[0], 1);
    const c1 = component(parts[1], 0.4);
    const c2 = component(parts[2], fn === 'oklab' ? 0.4 : 1);
    if (L === null || c1 === null || c2 === null) return null;
    const [A, B] = fn === 'oklab' ? [c1, c2] : [c1 * Math.cos((c2 * Math.PI) / 180), c1 * Math.sin((c2 * Math.PI) / 180)];
    rgb = toBytes(oklabToLinearSrgb(L, A, B));
  } else if (fn === 'color') {
    const cs = parts.map((t) => component(t, 1));
    if (cs.some((c) => c === null)) return null;
    rgb = [srgbByteFromUnit(cs[0] as number), srgbByteFromUnit(cs[1] as number), srgbByteFromUnit(cs[2] as number)];
  } else {
    const h = component(parts[0], 1);
    const s = component(parts[1], 1);
    const l = component(parts[2], 1);
    if (h === null || s === null || l === null) return null;
    rgb = hslToBytes(((h % 360) + 360) % 360, s, l);
  }
  return { r: rgb[0], g: rgb[1], b: rgb[2], a };
}
