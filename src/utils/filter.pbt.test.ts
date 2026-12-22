// プロパティベーステスト（fast-check）。
// 検索の正規化（カタカナ→ひらがな、大小文字、前後の空白）と絞り込みについて、
// 別途の検証で確かめた性質を実装に当てる。normalize は非公開なので filterCastles を通して確かめる。
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { FILTER_ALL } from "../config";
import type { Castle, CastleType } from "../types";
import { filterCastles, INITIAL_FILTER_STATE, type FilterState } from "./filter";

// ---- モデル（素朴な実装。コードポイント単位で書く） ----
const KATA_FIRST = 0x30a1; // ァ
const KATA_LAST = 0x30f6; // ヶ
const HIRA_FIRST = 0x3041; // ぁ
const HIRA_LAST = 0x3096; // ゖ
const SHIFT = 0x60;

const mapChars = (s: string, f: (c: number) => number): string =>
  Array.from(s, (ch) => String.fromCodePoint(f(ch.codePointAt(0) as number))).join("");
const kataToHira = (c: number): number => (c >= KATA_FIRST && c <= KATA_LAST ? c - SHIFT : c);
const hiraToKata = (c: number): number => (c >= HIRA_FIRST && c <= HIRA_LAST ? c + SHIFT : c);

const modelNormalize = (s: string): string => mapChars(s.toLowerCase(), kataToHira).trim();

const modelHaystacks = (c: Castle): string[] => [
  c.name,
  c.kana,
  c.prefecture,
  c.type,
  ...c.lords,
  ...c.tags,
];

const modelFilter = (castles: readonly Castle[], st: FilterState): string[] =>
  castles
    .filter((c) => {
      const k = modelNormalize(st.keyword);
      const kw = k === "" || modelHaystacks(c).some((h) => modelNormalize(h).includes(k));
      const pref = st.prefecture === FILTER_ALL || c.prefecture === st.prefecture;
      const type = st.type === FILTER_ALL || c.type === st.type;
      return kw && pref && type;
    })
    .map((c) => c.id);

const ids = (cs: readonly Castle[]): string[] => cs.map((c) => c.id);

// ---- 生成器 ----
const cp = (n: number): string => String.fromCodePoint(n);
// 境界の文字: 範囲の両端とすぐ外、長音記号、「ヶ」と「ケ」、半角カナ、全角英数、空白、漢字など
const boundaryChars = [
  cp(0x30a0), // ゠（範囲の 1 つ前）
  cp(0x30a1), // ァ（範囲の先頭）
  cp(0x30a2), // ア
  cp(0x30b1), // ケ
  cp(0x30f4), // ヴ
  cp(0x30f5), // ヵ
  cp(0x30f6), // ヶ（範囲の末尾）
  cp(0x30f7), // ヷ（範囲の 1 つ後）
  cp(0x30fa), // ヺ
  cp(0x30fb), // ・
  cp(0x3097), // 範囲の外を 0x60 引いたときに行き着く文字（ヷ〜ヺ・ー の移り先）
  cp(0x3098),
  cp(0x3099),
  cp(0x309a),
  cp(0x309c), // ゜（ー の 0x60 引き）
  cp(0x30fc), // ー（長音記号）
  cp(0x30fd), // ヽ
  cp(0x3040), // ひらがなの 1 つ前
  cp(0x3041), // ぁ
  cp(0x3042), // あ
  cp(0x3051), // け
  cp(0x3096), // ゖ
  cp(0x3097), // ひらがなの 1 つ後
  cp(0x309b), // ゛
  "ｱ", // 半角カナ
  "ｶﾞ".charAt(0),
  "ﾞ",
  "ｰ", // 半角長音
  "A",
  "Z",
  "a",
  "z",
  "Ａ",
  "ａ",
  "Ｚ",
  "1",
  "１",
  "-",
  "−",
  " ",
  "　",
  "\t",
  "\n", // 空白（半角・全角・タブ・改行）
  "吉",
  "野",
  "里",
  "城",
  "松",
  "本",
  "ゞ",
  "々",
  "İ",
  "Σ", // toLowerCase で長さや形が変わる文字
  "😀", // サロゲートペア
];
const anyChar = fc.oneof(
  { weight: 4, arbitrary: fc.constantFrom(...boundaryChars) },
  { weight: 3, arbitrary: fc.integer({ min: 0x3041, max: 0x3096 }).map(cp) }, // ひらがな
  { weight: 3, arbitrary: fc.integer({ min: 0x30a1, max: 0x30f6 }).map(cp) }, // カタカナ
  { weight: 1, arbitrary: fc.integer({ min: 0x20, max: 0x7e }).map(cp) },
  { weight: 1, arbitrary: fc.integer({ min: 0x4e00, max: 0x4e80 }).map(cp) }
);
const anyText = (maxLength: number): fc.Arbitrary<string> =>
  fc.array(anyChar, { maxLength }).map((a) => a.join(""));

const types: readonly CastleType[] = ["平城", "平山城", "山城"];
const prefectures = ["北海道", "東京都", "ヶ島県", "ケ島県", "ひらがな県"];

const castleArb = (id: number): fc.Arbitrary<Castle> =>
  fc
    .record({
      name: anyText(6),
      kana: anyText(6),
      prefecture: fc.oneof(fc.constantFrom(...prefectures), anyText(3)),
      type: fc.constantFrom(...types),
      lords: fc.array(anyText(4), { maxLength: 2 }),
      tags: fc.array(anyText(4), { maxLength: 2 }),
    })
    .map((r): Castle => ({
      id: `c${id}`,
      ...r,
      builtYear: 1600,
      builtYearLabel: "",
      existingTenshu: false,
      hundredCastles: false,
      summary: "",
      features: [],
      coordinates: { lat: 0, lng: 0 },
    }));

const castlesArb = fc
  .integer({ min: 0, max: 8 })
  .chain((n) => fc.tuple(...Array.from({ length: n }, (_, i) => castleArb(i))));

// 城の検索対象の一部（部分文字列）。ヒットする場合を十分に作るため。
const substringOf = (s: string) =>
  fc
    .tuple(fc.nat(s.length), fc.nat(s.length))
    .map(([a, b]) => s.slice(Math.min(a, b), Math.max(a, b)));

// キーワード: ランダム / 城のどこかの部分文字列 / 部分文字列にカタカナ・ひらがな変換や空白を掛けたもの
const keywordFor = (castles: readonly Castle[]): fc.Arbitrary<string> => {
  const random = anyText(5);
  if (castles.length === 0) return random;
  const fromCastle = fc
    .constantFrom(...castles)
    .chain((c) => fc.constantFrom(...modelHaystacks(c)))
    .chain(substringOf);
  return fc.oneof({ weight: 2, arbitrary: random }, { weight: 4, arbitrary: fromCastle });
};

const stateFor = (castles: readonly Castle[]): fc.Arbitrary<FilterState> =>
  fc.record({
    keyword: keywordFor(castles),
    prefecture: fc.oneof(fc.constant(FILTER_ALL), fc.constantFrom(...prefectures)),
    type: fc.oneof(fc.constant(FILTER_ALL), fc.constantFrom(...types)),
  });

const scenario = castlesArb.chain((castles) => fc.tuple(fc.constant(castles), stateFor(castles)));
const keywordScenario = castlesArb.chain((castles) =>
  fc.tuple(fc.constant(castles), keywordFor(castles))
);

const runs = { numRuns: 500 };
const kw = (keyword: string): FilterState => ({ ...INITIAL_FILTER_STATE, keyword });

describe("filterCastles のプロパティ（検索の正規化と絞り込み）", () => {
  it("素朴なモデルと同じ城（同じ順序）を返す", () => {
    fc.assert(
      fc.property(scenario, ([castles, st]) => {
        expect(ids(filterCastles(castles, st))).toEqual(modelFilter(castles, st));
      }),
      runs
    );
  });

  it("カタカナで打っても、ひらがなで打っても同じ結果になる", () => {
    fc.assert(
      fc.property(keywordScenario, ([castles, k]) => {
        const hira = mapChars(k, kataToHira);
        const kata = mapChars(k, hiraToKata);
        const expected = ids(filterCastles(castles, kw(k)));
        expect(ids(filterCastles(castles, kw(hira)))).toEqual(expected);
        expect(ids(filterCastles(castles, kw(kata)))).toEqual(expected);
      }),
      runs
    );
  });

  it("検索対象をカタカナ・ひらがなに書き換えても結果は変わらない", () => {
    fc.assert(
      fc.property(keywordScenario, ([castles, k]) => {
        const conv = (f: (c: number) => number) =>
          castles.map((c) => ({
            ...c,
            name: mapChars(c.name, f),
            kana: mapChars(c.kana, f),
            lords: c.lords.map((s) => mapChars(s, f)),
            tags: c.tags.map((s) => mapChars(s, f)),
          }));
        const expected = ids(filterCastles(castles, kw(k)));
        expect(ids(filterCastles(conv(kataToHira), kw(k)))).toEqual(expected);
        expect(ids(filterCastles(conv(hiraToKata), kw(k)))).toEqual(expected);
      }),
      runs
    );
  });

  it("正規化は冪等: キーワードを正規化した後で検索しても同じ結果になる", () => {
    fc.assert(
      fc.property(keywordScenario, ([castles, k]) => {
        const once = modelNormalize(k);
        const twice = modelNormalize(once);
        expect(twice).toBe(once);
        expect(ids(filterCastles(castles, kw(once)))).toEqual(ids(filterCastles(castles, kw(k))));
      }),
      runs
    );
  });

  it("検索対象の一部をそのまま（または変換して）打てば、その城に当たる", () => {
    fc.assert(
      fc.property(
        castlesArb
          .filter((cs) => cs.length > 0)
          .chain((cs) =>
            fc
              .constantFrom(...cs)
              .chain((c) => fc.constantFrom(...modelHaystacks(c)).chain(substringOf))
              .chain((s) =>
                fc.tuple(
                  fc.constant(cs),
                  fc.constant(cs),
                  fc.constantFrom(
                    (x: string) => x,
                    (x: string) => mapChars(x, kataToHira),
                    (x: string) => mapChars(x, hiraToKata),
                    (x: string) => x.toUpperCase(),
                    (x: string) => x.toLowerCase()
                  ),
                  fc.constant(s)
                )
              )
          ),
        ([cs, , f, s]) => {
          // 空文字・空白だけのキーワードは全件に当たるので、どの城に当たるかは問わず全件を期待する
          const result = new Set(ids(filterCastles(cs, kw(f(s)))));
          const expectedAll = modelNormalize(f(s)) === "";
          if (expectedAll) expect(result.size).toBe(cs.length);
          // 少なくとも 1 件は当たる（元の城）。toUpperCase で別の文字になるものがあるため、正規化後の包含で確認する
          const hit = cs.some((c) =>
            modelHaystacks(c).some((h) => modelNormalize(h).includes(modelNormalize(f(s))))
          );
          expect(result.size > 0).toBe(hit);
        }
      ),
      runs
    );
  });

  it("前後の空白（半角・全角・タブ・改行）は無視される", () => {
    const space = fc
      .array(fc.constantFrom(" ", "　", "\t", "\n"), { maxLength: 3 })
      .map((a) => a.join(""));
    fc.assert(
      fc.property(keywordScenario, space, space, ([castles, k], pre, post) => {
        expect(ids(filterCastles(castles, kw(pre + k + post)))).toEqual(
          ids(filterCastles(castles, kw(k)))
        );
      }),
      runs
    );
  });

  it("大文字小文字を区別しない", () => {
    fc.assert(
      fc.property(keywordScenario, ([castles, k]) => {
        expect(ids(filterCastles(castles, kw(k.toUpperCase())))).toEqual(
          ids(filterCastles(castles, kw(k.toLowerCase())))
        );
      }),
      { numRuns: 300 }
    );
  });

  it("空のキーワード（空白だけも）は条件にならない。結果は入力の部分列で、都道府県・分類の条件は AND", () => {
    fc.assert(
      fc.property(scenario, ([castles, st]) => {
        const result = ids(filterCastles(castles, st));
        const all = ids(castles);
        // 部分列（順序を保つ）
        const rest = [...result];
        for (const id of all) if (id === rest[0]) rest.shift();
        expect(rest).toEqual([]);
        // 空キーワードのときは都道府県・分類だけで決まる
        const blank = ids(filterCastles(castles, { ...st, keyword: " 　" }));
        expect(blank).toEqual(
          castles
            .filter(
              (c) =>
                (st.prefecture === FILTER_ALL || c.prefecture === st.prefecture) &&
                (st.type === FILTER_ALL || c.type === st.type)
            )
            .map((c) => c.id)
        );
      }),
      runs
    );
  });

  it("範囲外の文字（長音記号「ー」・半角カナ・漢字）は変換されず、別の文字と区別される", () => {
    const mk = (name: string): Castle => ({
      id: "x",
      name,
      kana: "",
      prefecture: "東京都",
      type: "平城",
      builtYear: 1600,
      builtYearLabel: "",
      lords: [],
      existingTenshu: false,
      hundredCastles: false,
      tags: [],
      summary: "",
      features: [],
      coordinates: { lat: 0, lng: 0 },
    });
    const outside = fc.constantFrom(
      "ー",
      "ｱ",
      "ｰ",
      "吉",
      "ゝ",
      cp(0x30a0),
      cp(0x30f7),
      cp(0x30f8),
      cp(0x30f9),
      cp(0x30fa),
      cp(0x30fd),
      "Ａ"
    );
    fc.assert(
      fc.property(
        outside,
        fc.constantFrom(
          "あ",
          "い",
          "ア",
          "-",
          "a",
          cp(0x3097),
          cp(0x3098),
          cp(0x3099),
          cp(0x309a),
          cp(0x309c)
        ),
        (o, other) => {
          // 自分自身には当たり、別の文字には当たらない（他の文字へ正規化されない）
          expect(ids(filterCastles([mk("あ" + o + "い")], kw(o)))).toEqual(["x"]);
          expect(filterCastles([mk(other)], kw(o))).toHaveLength(0);
        }
      ),
      { numRuns: 400 }
    );
  });

  it("既知の挙動: 小書きの「ヶ」は「ケ」と同じ扱いにならない（「吉野ケ里」で「吉野ヶ里」に当たらない）", () => {
    const base = { ...INITIAL_FILTER_STATE };
    const c: Castle = {
      id: "yoshinogari",
      name: "吉野ヶ里遺跡",
      kana: "よしのがり",
      prefecture: "佐賀県",
      type: "平城",
      builtYear: 0,
      builtYearLabel: "",
      lords: [],
      existingTenshu: false,
      hundredCastles: false,
      tags: [],
      summary: "",
      features: [],
      coordinates: { lat: 0, lng: 0 },
    };
    expect(filterCastles([c], { ...base, keyword: "吉野ヶ里" })).toHaveLength(1);
    expect(filterCastles([c], { ...base, keyword: "吉野ゖ里" })).toHaveLength(1);
    expect(filterCastles([c], { ...base, keyword: "吉野ケ里" })).toHaveLength(0);
    expect(filterCastles([c], { ...base, keyword: "よしのがり" })).toHaveLength(1);
  });
});
