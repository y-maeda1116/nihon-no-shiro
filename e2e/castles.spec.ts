import { test, expect, type Page } from "@playwright/test";
import castles from "../src/data/castles.json" with { type: "json" };
import photos from "../src/data/castle-photos.json" with { type: "json" };

type Castle = (typeof castles)[number];

// 1x1 の透明 PNG（地図タイルと写真の代わり）
const BLANK_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64"
);

/** アプリとは別に書いた検索（カタカナはひらがなにそろえ、部分一致） */
const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[ァ-ヶ]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60))
    .trim();
function expected(f: { keyword?: string; prefecture?: string; type?: string }): Castle[] {
  return castles.filter((c) => {
    const k = norm(f.keyword ?? "");
    const hit =
      k === "" ||
      [c.name, c.kana, c.prefecture, c.type, ...c.lords, ...c.tags].some((t) =>
        norm(t).includes(k)
      );
    return (
      hit && (!f.prefecture || c.prefecture === f.prefecture) && (!f.type || c.type === f.type)
    );
  });
}

const cards = (page: Page) => page.locator("#castle-grid > li button");
/** 城名（カード内の見出し）が完全一致するカード。アクセシブルネームはカードの中身から決まるので名前では引けない */
const cardByName = (page: Page, name: string) =>
  cards(page).filter({ has: page.locator("span.font-bold", { hasText: new RegExp(`^${name}$`) }) });
const count = (page: Page) => page.locator("#result-count");
const keyword = (page: Page) => page.getByLabel("キーワード検索");
const markers = (page: Page) => page.locator("#castle-map .leaflet-marker-icon");

test.beforeEach(async ({ page }) => {
  // 外のサイトにはつながない: 地図タイルと Wikimedia の写真は空の画像を返す
  await page.route("https://tile.openstreetmap.org/**", (r) =>
    r.fulfill({ contentType: "image/png", body: BLANK_PNG })
  );
  await page.route("https://*.wikimedia.org/**", (r) =>
    r.fulfill({ contentType: "image/png", body: BLANK_PNG })
  );
  await page.goto("./");
});

test("100 城が一覧に出る", async ({ page }) => {
  expect(castles).toHaveLength(100);
  await expect(count(page)).toHaveText("100件の城が見つかりました");
  await expect(cards(page)).toHaveCount(100);
});

test("キーワード検索: 城名・カタカナの読み・城主で探せる", async ({ page }) => {
  await keyword(page).fill("姫路");
  await expect(cards(page)).toHaveCount(expected({ keyword: "姫路" }).length);
  await expect(cards(page).first()).toHaveAccessibleName(/姫路城/);

  // カタカナで入れても、ひらがなの読みに当たる
  await keyword(page).fill("マツモト");
  await expect(cards(page)).toHaveCount(1);
  await expect(cards(page).first()).toHaveAccessibleName(/松本城/);

  const lord = "徳川";
  const n = expected({ keyword: lord }).length;
  expect(n).toBeGreaterThan(1);
  await keyword(page).fill(lord);
  await expect(count(page)).toHaveText(`${n}件の城が見つかりました`);
});

test("都道府県・分類で絞り込み、リセットで全件に戻る", async ({ page }) => {
  await page.getByLabel("都道府県で絞り込み").selectOption("長野県");
  await expect(cards(page)).toHaveCount(expected({ prefecture: "長野県" }).length);
  await page.getByLabel("城の分類で絞り込み").selectOption("山城");
  await expect(cards(page)).toHaveCount(expected({ prefecture: "長野県", type: "山城" }).length);

  await page.getByRole("button", { name: "リセット" }).click();
  await expect(cards(page)).toHaveCount(100);
  await expect(page.getByLabel("都道府県で絞り込み")).toHaveValue("all");
  await expect(page.getByLabel("城の分類で絞り込み")).toHaveValue("all");

  await page.getByLabel("城の分類で絞り込み").selectOption("平城");
  await expect(cards(page)).toHaveCount(expected({ type: "平城" }).length);
});

test("見つからないときは、一覧と地図それぞれでお知らせが出る", async ({ page }) => {
  await keyword(page).fill("存在しないお城");
  await expect(count(page)).toHaveText("0件の城が見つかりました");
  await expect(page.locator("#empty-message")).toBeVisible();
  await page.getByRole("tab", { name: "地図" }).click();
  await expect(page.locator("#empty-message")).toBeHidden();
  await expect(page.locator("#map-empty-message")).toBeVisible();
  await expect(markers(page)).toHaveCount(0);
});

test("カードから詳細を開き、写真のクレジットが出る。閉じるボタン・Esc で閉じる", async ({
  page,
}) => {
  const himeji = castles.find((c) => c.id === "himeji")!;
  await cardByName(page, "姫路城").click();
  const dialog = page.locator("dialog[open]");
  await expect(dialog.locator("h2")).toHaveText("姫路城");
  await expect(dialog).toContainText(himeji.builtYearLabel);
  await expect(dialog).toContainText(
    `緯度 ${himeji.coordinates.lat} / 経度 ${himeji.coordinates.lng}`
  );
  await expect(dialog).toContainText("現存天守");
  const photo = (photos as Record<string, { author: string; license: string; sourceUrl: string }>)[
    "himeji"
  ]!;
  await expect(dialog).toContainText(`写真: ${photo.author} / ${photo.license}`);
  await expect(dialog.getByRole("link", { name: "Wikimedia Commons" })).toHaveAttribute(
    "href",
    photo.sourceUrl
  );
  await dialog.getByRole("button", { name: "閉じる" }).click();
  await expect(page.locator("dialog[open]")).toHaveCount(0);

  await cardByName(page, "松本城").click();
  await expect(page.locator("dialog[open] h2")).toHaveText("松本城");
  await page.keyboard.press("Escape");
  await expect(page.locator("dialog[open]")).toHaveCount(0);
});

test("写真のない城は、外観イメージの代わりの画像が出てクレジットは出ない", async ({ page }) => {
  const noPhoto = castles.filter((c) => !(c.id in photos));
  expect(noPhoto.map((c) => c.name).sort()).toEqual(["大野城", "福山城", "郡山城"].sort());
  for (const c of noPhoto) {
    await expect(page.getByRole("img", { name: `${c.name}の外観イメージ` })).toHaveCount(1);
  }
  // 「福山城」は松前城の別名でもあるので、カードは名前で完全一致させる
  await cardByName(page, "福山城").click();
  await expect(page.locator("dialog[open]")).not.toContainText("写真:");
});

test("地図のマーカーが絞り込みに連動し、押すと詳細が開く", async ({ page }) => {
  await page.getByRole("tab", { name: "地図" }).click();
  await expect(page.getByRole("tab", { name: "地図" })).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#castle-grid")).toBeHidden();
  await expect(markers(page)).toHaveCount(100);
  await expect(page.locator("#castle-map .castle-marker-pin--existing")).toHaveCount(
    castles.filter((c) => c.existingTenshu).length
  );

  await page.getByLabel("都道府県で絞り込み").selectOption("兵庫県");
  await expect(markers(page)).toHaveCount(expected({ prefecture: "兵庫県" }).length);

  await page.locator('#castle-map .leaflet-marker-icon[title="姫路城"]').click();
  await expect(page.locator("dialog[open] h2")).toHaveText("姫路城");
  await page.keyboard.press("Escape");

  // 一覧に戻すと、地図で入れた絞り込みのまま出る
  await page.getByRole("tab", { name: "一覧" }).click();
  await expect(cards(page)).toHaveCount(expected({ prefecture: "兵庫県" }).length);
  await expect(page.locator(".leaflet-control-attribution")).toContainText("OpenStreetMap");
});

test("スマホ幅では 1 列、PC 幅では 3 列で並ぶ", async ({ page }) => {
  const columns = () =>
    page
      .locator("#castle-grid")
      .evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(" ").length);
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect.poll(columns).toBe(3);
  await page.setViewportSize({ width: 375, height: 800 });
  await expect.poll(columns).toBe(1);
});
