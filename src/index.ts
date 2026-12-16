import "./style.css";
import castlesData from "./data/castles.json";
import { createCastleModal, openCastleModal } from "./components/castleModal";
import { renderCastleCard } from "./components/castleCard";
import { renderHeader } from "./components/header";
import { renderSearchFilter } from "./components/searchFilter";
import type { CastleMap } from "./components/castleMap";
import {
  INITIAL_FILTER_STATE,
  type FilterState,
  extractPrefectures,
  filterCastles,
} from "./utils/filter";
import { el } from "./utils/dom";
import type { Castle } from "./types";

/** 最初から読み込む（遅延させない）カードの枚数 */
const PRIORITY_CARDS = 3;

const castles = castlesData as readonly Castle[];

const headerElement = document.querySelector("header");
const filterMount = document.querySelector<HTMLElement>("#search-filter");
const countMount = document.querySelector<HTMLElement>("#result-count");
const gridMount = document.querySelector<HTMLElement>("#castle-grid");
const emptyMessage = document.querySelector<HTMLElement>("#empty-message");
const mapMount = document.querySelector<HTMLElement>("#castle-map");
const mapEmptyMessage = document.querySelector<HTMLElement>("#map-empty-message");
const viewListButton = document.querySelector<HTMLButtonElement>("#view-list");
const viewMapButton = document.querySelector<HTMLButtonElement>("#view-map");

if (
  !headerElement ||
  !filterMount ||
  !countMount ||
  !gridMount ||
  !emptyMessage ||
  !mapMount ||
  !mapEmptyMessage ||
  !viewListButton ||
  !viewMapButton
) {
  throw new Error("必要なマウントポイントが index.html に存在しません");
}

const modal = createCastleModal();
document.body.append(modal);

headerElement.replaceChildren(renderHeader(castles.length));

let state: FilterState = INITIAL_FILTER_STATE;
let mapView = false;

// 地図（Leaflet）は重いので、初めて「地図」を開いたときに読み込む
let castleMap: CastleMap | undefined;
let castleMapLoading: Promise<CastleMap> | undefined;

function loadCastleMap(container: HTMLElement): Promise<CastleMap> {
  castleMapLoading ??= import("./components/castleMap").then(({ createCastleMap }) => {
    const created = createCastleMap(container, (selected: Castle) =>
      openCastleModal(modal, selected)
    );
    castleMap = created;
    return created;
  });
  return castleMapLoading;
}

function setViewButtons(): void {
  viewListButton!.setAttribute("aria-selected", String(!mapView));
  viewMapButton!.setAttribute("aria-selected", String(mapView));
  viewListButton!.classList.toggle("bg-stone-800", !mapView);
  viewListButton!.classList.toggle("text-white", !mapView);
  viewListButton!.classList.toggle("text-stone-600", mapView);
  viewListButton!.classList.toggle("hover:bg-stone-100", mapView);
  viewMapButton!.classList.toggle("bg-stone-800", mapView);
  viewMapButton!.classList.toggle("text-white", mapView);
  viewMapButton!.classList.toggle("text-stone-600", !mapView);
  viewMapButton!.classList.toggle("hover:bg-stone-100", !mapView);
}

function renderResults(): void {
  const results = filterCastles(castles, state);

  countMount!.textContent = `${results.length}件の城が見つかりました`;
  emptyMessage!.classList.toggle("hidden", results.length > 0);
  mapEmptyMessage!.classList.toggle("hidden", results.length > 0);
  gridMount!.replaceChildren(
    ...results.map((castle, index) =>
      renderCastleCard(
        castle,
        (selected: Castle) => openCastleModal(modal, selected),
        undefined,
        index < PRIORITY_CARDS
      )
    )
  );
  castleMap?.update(results);
}

function setMapView(enabled: boolean): void {
  if (mapView === enabled) return;
  mapView = enabled;
  mapMount!.classList.toggle("hidden", !mapView);
  gridMount!.classList.toggle("hidden", mapView);
  setViewButtons();
  if (mapView) {
    emptyMessage!.classList.add("hidden");
    void loadCastleMap(mapMount!).then((loaded) => {
      // 読み込み中に一覧へ戻された場合は、次に開くときに描画する
      if (!mapView) return;
      loaded.invalidate();
      loaded.update(filterCastles(castles, state));
    });
  } else {
    // 空メッセージの表示は結果件数に従う（地図では常に非表示）
    emptyMessage!.classList.toggle("hidden", filterCastles(castles, state).length > 0);
  }
}

viewListButton!.addEventListener("click", () => setMapView(false));
viewMapButton!.addEventListener("click", () => setMapView(true));

filterMount.replaceChildren(
  renderSearchFilter(extractPrefectures(castles), INITIAL_FILTER_STATE, (next) => {
    state = next;
    renderResults();
    // 初回描画が済んだので、フッターを押し下げないための仮の高さを外す
    gridMount.classList.remove("min-h-[200vh]");
  })
);

gridMount.replaceChildren(el("li", { className: "text-sm text-stone-400", text: "読み込み中…" }));
renderResults();
// 初回描画が済んだので、フッターを押し下げないための仮の高さを外す
gridMount.classList.remove("min-h-[200vh]");
