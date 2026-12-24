/** コンポーネントの 3 分類 (FR-02) */
export type Classification = 'mui' | 'custom' | 'third-party';

/** 解決済みソース位置 */
export interface SourceLocation {
  fileName: string;
  lineNumber: number;
  columnNumber: number;
}

/** owner チェーンの 1 エントリ */
export interface OwnerEntry {
  name: string;
  classification: Classification;
  source: SourceLocation | null;
}

/** computed style から抽出したデザインプロパティ (production でも取得可) */
export interface DesignProp {
  label: string;
  value: string;
  /** 実装で宣言された CSS 変数名 (var(--x) の --x)。トークン準拠検証の主表示 (cssVars Tier1) */
  varName?: string;
  /** varName が複数候補 (shorthand で side 別変数等) の全件 */
  varNames?: string[];
  /** 変数が単一に絞れない (padding: var(--a) var(--b) 等) */
  ambiguous?: boolean;
  /**
   * 値の来歴 (cssVars.ValueOrigin)。'var' = 変数経由 / 'literal' = この要素でのベタ書き /
   * 'inherited' = 継承値・UA 既定 / 'unknown' = CSSOM を読めず判定不能。
   * トークン一致 (今の正しさ) とは直交する軸で、ハードコード検出の主材料。
   * バッジ表示では使わないため省略可 (ページ全体スキャン時のみ付与)。
   */
  origin?: 'var' | 'literal' | 'inherited' | 'unknown';
  /** value を lab() / oklch() などから #hex に直したときの元の値 (バッジを固定したときだけ隣に出す) */
  rawValue?: string;
}

/** ホバー中の要素について収集した情報 */
export interface InspectInfo {
  name: string;
  /** name がセマンティック名 (owner 由来) の場合、元の内部名 (例: MuiCardContentRoot) */
  internalName: string | null;
  classification: Classification;
  /** 表示用の主要 props (primitive のみ) */
  props: Record<string, string>;
  /** クリックジャンプ先 (MUI スキップ適用後) */
  jumpTarget: SourceLocation | null;
  /**
   * ジャンプ先の候補 (バンドル座標)。**先頭が最有力だが当たりとは限らない** —
   * React は Owner Stack の実捕捉を先頭 1 万要素までに制限しており、超えると
   * React 内部の共有スタックが入る。source map で戻した結果が利用者のコードで
   * なければ次を試すため、複数持つ (issue: React 19 対応)。
   */
  jumpCandidates?: SourceLocation[];
  /** owner チェーン (自身を先頭に、レンダリング元を遡る) */
  ownerChain: OwnerEntry[];
  /** dev ビルドの Fiber から解決できたか (false = セーフモード) */
  devMode: boolean;
  /** React 要素か (false = 非 React の素の DOM。design のみ表示) */
  isReact: boolean;
  /** computed style 由来のデザインプロパティ (production/デザイナー向け、常に取得可) */
  design: DesignProp[];
}

export interface Settings {
  /** MUI/サードパーティを飛ばして、自作コンポーネントの位置をバッジに出す (FR-09) */
  muiSkip: boolean;
  /**
   * バッジの情報量。compact=名前+場所のみ / normal=+内部名・主要props /
   * detailed=全props を複数行で。file:line は常に独立行で表示し省略しない。
   */
  badgeDetail: 'compact' | 'normal' | 'detailed';
  /**
   * デザイン値を「宣言された CSS 変数名優先」で表示するか (既定 true)。
   * ミッション = トークン準拠検証のため、var(--x) 宣言があれば変数名を主・生値を従で出す。
   * false にすると常に生値 (#hex/px) を主表示する。
   */
  showVarNames: boolean;
  colors: {
    mui: string;
    custom: string;
    thirdParty: string;
  };
  /**
   * MUI テーマ自動取得 (FR-14)。ThemeProvider の context からテーマトークンを抽出し、
   * 手動貼り付けトークンと併合して照合に使う (手動優先)。false で抽出・併合を停止。
   */
  autoTheme: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  muiSkip: true,
  badgeDetail: 'normal',
  showVarNames: true,
  // 白ページ上のハイライト枠が SC 1.4.11 (非テキスト 3:1) を満たす明度にする
  // (旧: #2196f3/#4caf50/#9e9e9e は緑 2.78:1 / グレー 2.68:1 で未達だった)。
  // 検算は overlayContrast.test.ts — 値を変えるならテストが機械で弾く
  colors: {
    mui: '#1976d2',
    custom: '#2e7d32',
    thirdParty: '#616161',
  },
  autoTheme: true,
};

/**
 * MAIN world (inspector / overlay / renderDebug) が表示する UI 文字列。
 * MAIN world は拡張 API (browser.i18n) を使えないため、bridge (ISOLATED) が
 * browser.i18n で解決して postMessage で流し込む。既定は英語 (default_locale=en)。
 * statsTitle の {n} は表示時に commit 数へ置換する。
 */
export interface UiStrings {
  inspectOn: string;
  /** React の production ビルドを検出したとき (名前とソースが取れない) */
  inspectOnSafe: string;
  /** React がそもそも無いページ (素の HTML / 他フレームワーク)。**production と混同しない** */
  inspectOnNoReact: string;
  inspectOff: string;
  noOuterComponent: string;
  /** バッジ最下行の操作の案内 (固定していないとき) */
  navHint: string;
  /** 固定中の案内 */
  navPinnedHint: string;
  /** 固定中のボタン: 1つ外側へ / 1つ内側へ / 固定を外す */
  navOuter: string;
  navInner: string;
  navUnpin: string;
  noInnerElement: string;
  jumpUnresolved: string;
  sourceUnavailable: string;
  prodSafeMode: string;
  /** バンドル出力パス (ハッシュ付きチャンク) でジャンプ不可な時の注記 */
  sourceMinified: string;
  ownerPanelTitle: string;
  /** 描画元リストが空 (素の DOM / production ビルド) のときの説明 */
  chainEmpty: string;
  /** インスペクトモード中の常設ピル (マウスだけで終了できる導線) */
  inspectPill: string;
  inspectPillClose: string;
  /** Web Vitals ブロック */
  /** デザインチップの表示名 (DesignProp.label は内部 id のまま、表示層でここに解決) */
  dsColor: string;
  dsBg: string;
  dsFont: string;
  dsWeight: string;
  dsLineHeight: string;
  dsPadding: string;
  dsMargin: string;
  dsRadius: string;
  dsShadow: string;
  dsGap: string;
  /** 野良値警告。{label}=表示名 / {values}=グリッド外 px 値 / {grid}=グリッド幅 px */
  offGridWarn: string;
  /** デザイントークン照合 (Figma)。miss 時のチップ注釈。{name}=最近傍トークン名 */
  tokenNear: string;
  tokenNone: string;
  /** MUI テーマ自動取得 (FR-14) 成功時のトースト。{colors}/{sizes} = 抽出件数 */
  themeTokensLoaded: string;
}

export const DEFAULT_STRINGS: UiStrings = {
  // 案内する操作は実装と 1 対 1 で対応させる。以前は「Click: editor」(実際は ⌘/Ctrl 必須) と
  // 「Alt+Click: rendered-by tree」(ハンドラ不在) を案内しており、画面の指示どおり操作しても
  // 無反応になっていた (Alt+Click は preventDefault されるためページ本来の動作も潰れていた)
  inspectOn:
    'Inspect ON — hover to inspect, click to pin, Esc to exit. Alt+Click: what rendered this / ↑↓: widen or narrow',
  // 「名前のみ」は嘘だった: production でもデザイン値・CSS 変数名・トークン照合・野良値警告は
  // すべて出る。出ないのは「自作コンポーネント名」と「ソースジャンプ」だけ
  inspectOnSafe:
    'Inspect ON — React production build: component names are not available, but design values and token matching work. Esc to exit',
  // 素の HTML ページで「本番ビルドだから出ない」と説明していたのは嘘だった (React が無い)
  inspectOnNoReact:
    'Inspect ON — no React on this page. Design values, CSS variable names and grid checks work. Esc to exit',
  inspectOff: 'Inspect OFF',
  noOuterComponent: 'No further outer element',
  navHint: 'Click to pin · ↑↓ to widen or narrow',
  navPinnedHint: 'Selection pinned · ↑↓ keys work too · click it again or press Esc to unpin',
  navOuter: 'Wider (parent)',
  navInner: 'Narrower (child)',
  navUnpin: 'Pick by hovering',
  noInnerElement: 'No further inner element',
  jumpUnresolved:
    'Nothing to inspect under the pointer.',
  sourceUnavailable: 'source unavailable',
  prodSafeMode: 'production build (safe mode)',
  sourceMinified:
    'bundled output',
  ownerPanelTitle:
    'Rendered by',
  chainEmpty: 'Nothing to show — this element has no React owner (plain DOM, or a production build with names stripped).',
  inspectPill: 'Inspecting — Esc to exit',
  inspectPillClose: 'Exit inspect mode',
  dsColor: 'text color',
  dsBg: 'background',
  dsFont: 'font size',
  dsWeight: 'weight',
  dsLineHeight: 'line height',
  dsPadding: 'padding',
  dsMargin: 'margin',
  dsRadius: 'radius',
  dsShadow: 'shadow',
  dsGap: 'gap',
  offGridWarn: '{label} {values}px (not on the {grid}px grid)',
  tokenNear: '≠ token · near {name}',
  tokenNone: '≠ token',
  themeTokensLoaded: 'MUI theme detected — color tokens: {colors} / size tokens: {sizes}',
};

/**
 * page (MAIN world) と bridge (ISOLATED) 間の postMessage 識別子。
 * 末尾の2は、更新前から開いていたタブに残る0.7.11以前のinspectorへ合図を届けないため。
 * 届くと、新しいほうと二重に検査が始まる
 */
export const BRIDGE_SOURCE = 'domdom-inspector-bridge-2';
export const PAGE_SOURCE = 'domdom-inspector-page-2';
/** 0.7.11以前の識別子。残っている検査を切るときだけ使う */
export const LEGACY_BRIDGE_SOURCE = 'domdom-inspector-bridge';
