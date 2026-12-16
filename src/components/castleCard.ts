import type { Castle } from "../types";
import { castlePhoto, type CastlePhoto } from "../data/castlePhotos";
import { el } from "../utils/dom";
import { castleThumbnail } from "../utils/placeholder";

/** Wikimedia のサムネイル URL（960px）から 500px 版の URL を作る（標準サイズのみ許可される） */
export function smallThumbUrl(thumbUrl: string): string {
  return thumbUrl.replace(/\/960px-/, "/500px-");
}

/** お城カード（li 要素）を生成する。クリックで詳細モーダルを開く。 */
export function renderCastleCard(
  castle: Castle,
  onSelect: (castle: Castle) => void,
  photo: CastlePhoto | undefined = castlePhoto(castle.id),
  priority = false
): HTMLElement {
  const typeBadge = el("span", {
    className: "rounded-full bg-stone-100 px-2 py-0.5 text-xs font-medium text-stone-700",
    text: castle.type,
  });
  const badges: readonly Node[] = castle.existingTenshu
    ? [
        typeBadge,
        el("span", {
          className: "rounded-full bg-rose-100 px-2 py-0.5 text-xs font-medium text-rose-700",
          text: "現存天守",
        }),
      ]
    : [typeBadge];

  const image = el("img", {
    className: "h-40 w-full object-cover",
    attributes: {
      src: photo?.thumbUrl ?? castleThumbnail(castle),
      alt: photo ? `${castle.name}の写真` : `${castle.name}の外観イメージ`,
      loading: priority ? "eager" : "lazy",
      decoding: "async",
      // 画面外の写真は遅らせ、先頭の数枚だけ優先して取得する
      ...(priority ? { fetchpriority: "high" } : {}),
      ...(photo
        ? {
            srcset: `${smallThumbUrl(photo.thumbUrl)} 500w, ${photo.thumbUrl} 960w`,
            sizes: "(min-width: 1024px) 320px, (min-width: 640px) 45vw, 100vw",
            // Cookie を送受信させない（Wikimedia の第三者 Cookie 対策）
            crossorigin: "anonymous",
          }
        : {}),
    },
  });

  const name = el("span", {
    className: "block text-lg font-bold text-stone-900",
    text: castle.name,
  });
  const kana = el("span", {
    className: "mt-0.5 block text-xs text-stone-500",
    text: castle.kana,
  });
  const prefecture = el("span", {
    className: "mt-2 block text-sm text-stone-600",
    text: `📍 ${castle.prefecture}`,
  });
  const tags = el("div", {
    className: "mt-3 flex flex-wrap gap-1.5",
    children: castle.tags.slice(0, 3).map((tag) =>
      el("span", {
        className: "rounded bg-stone-100 px-1.5 py-0.5 text-[11px] text-stone-600",
        text: tag,
      })
    ),
  });

  const badgeRow = el("div", { className: "mb-2 flex flex-wrap gap-1.5", children: badges });
  const body = el("div", { className: "p-4", children: [badgeRow, name, kana, prefecture, tags] });
  const card = el("div", {
    className:
      "overflow-hidden bg-white shadow-sm ring-1 ring-stone-200 transition hover:shadow-md",
    children: [image, body],
  });

  const button = el("button", {
    className: "block w-full cursor-pointer text-left",
    // aria-label は付けない（見えている文字を含まない名前は WCAG 2.5.3 に反する。名前はカードの中身から決まる）
    attributes: { type: "button" },
    children: [card],
  });
  button.addEventListener("click", () => onSelect(castle));

  // 画面外のカードは描画を後回しにする（100 件ぶんのスタイル計算・レイアウトを減らす）
  return el("li", { className: "castle-card-item", children: [button] });
}
