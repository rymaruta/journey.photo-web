"use client";

import React from "react";
import dynamic from "next/dynamic";
import { tagKey } from "@/lib/utils/collections";
import { categoryChipMap } from "@/lib/utils/categoryMap";
import FilterBar from "./components/FilterBar";
import ChipRow from "./components/ChipRow";
import DiscoverSections from "./search/DiscoverSections";
import type { SearchSuggestData, SearchSuggestionsProps } from "./search/SearchSuggestions";
import SpotSearchResults, { SPOT_RESULTS_ID } from "./search/SpotSearchResults";
import { useSpotSearchIndex } from "../lib/hooks/useSpotSearchIndex";
import { searchSpotRows } from "../lib/utils/spots";
import FeaturedSections from "./components/FeaturedSections";
import DiscoverRail from "./components/DiscoverRail";
import { useLocale } from "./i18n/context";
import useGallery from "../lib/hooks/useGallery";
import { useSearchTracking } from "../lib/hooks/useSearchTracking";
import GalleryGrid from "./components/GalleryGrid";
import { SEARCH_ROWS } from "./components/gridSizes";
import GalleryModal from "./components/GalleryModal";
import SearchParamWatcher from "./components/SearchParamWatcher";
import { resolveShortPhotoId } from "@/lib/utils/shortPhotoLink";
import { firstPostPhotoIds } from "@/lib/utils/homeFeed";
import { usePhotos } from "../lib/hooks/usePhotos";
import { fetchPhotoById } from "@/lib/utils/photoById";
import { isDaily } from "@/lib/utils/photoKind";
import { addRecentSearch } from "@/lib/utils/recentSearches";
import { MAP_FILTER_KEY, type MapFilterState } from "@/lib/utils/mapFilter";
import { handToNextPage } from "@/lib/utils/returnState";
import type { FilterValues } from "../lib/types/gallery";
import { useToast } from "../lib/hooks/useToast";
import { useAuth } from "./auth/context";
import { ChevronRightIcon, MagnifyingGlassIcon, PhotoIcon } from "@heroicons/react/24/outline";
import { EmptyState, ErrorState, STATE_RETRY_CLASS } from "./components/StateViews";
import { QuizCard } from "./components/QuizCard";
import type { HomeSeasonal } from "../lib/data/spotTopics";
import type { HomePlaceCard } from "../lib/data/homePlaceTiles";
import type { HomeHeroData, HomeStats, HomeFirstSeats } from "../lib/data/homeHero";
import type { HeroSetting } from "@/lib/utils/homeHeroPhoto";
import { useMySaves } from "../lib/hooks/useMySaves";
import { PAGE_BOX } from "./components/spotListShape";
import GuestHome from "./components/home/GuestHome";
import MemberHome, { MemberHomeSkeleton, type HomeTabKey } from "./components/home/MemberHome";
import { HIDE_WHEN_SIGNED_IN_ATTR, SHOW_WHEN_SIGNED_IN_ATTR, clearSignedInHint, markSignedInHintReady } from "../lib/utils/signedInHint";
import SectionHead from "./components/SectionHead";
import OfflineBand from "./components/OfflineBand";
import Link from "next/link";
import { ROUTES } from "../lib/routes";
import { CHIP_ON, CHIP_OFF, CHIP_SIZE, CHIP_HIT } from "./components/chipStyles";
import ChipCheck from "./components/ChipCheck";

// フィルタバーに出すタグ数の上限（枚数の多い順）。残りは検索で辿る
const POPULAR_TAG_LIMIT = 10;

/** 検索欄を押してからの候補。ホームの JS に入れない（「探す」で後から読む）。読めなければ、候補を出さずに元の画面へ戻す */
const loadSuggestions = (): Promise<{ default: React.ComponentType<SearchSuggestionsProps> }> =>
  import("./search/SearchSuggestions").catch(() => ({ default: NoSuggestions }));
function NoSuggestions({ onClose }: Pick<SearchSuggestionsProps, "onClose">) {
  React.useEffect(() => { onClose(); }, [onClose]);
  return null;
}
const SearchSuggestions = dynamic(loadSuggestions, { ssr: false });

type SearchScopeKey = "all" | "photos" | "tags" | "places";
/** 「さがす」の対象のチップ（iOS の `SearchScope.allCases` の順） */
const SEARCH_SCOPES: ReadonlyArray<{ key: SearchScopeKey | "people"; ja: string; en: string }> = [
  { key: "all", ja: "すべて", en: "All" },
  { key: "photos", ja: "写真", en: "Photos" },
  { key: "people", ja: "人", en: "People" },
  { key: "tags", ja: "タグ", en: "Tags" },
  { key: "places", ja: "撮影地", en: "Places" },
];

type Props = {
  /**
   * どの面として描くか。**1つの部品のまま出し分ける**（2つに割ると `?photo=` の扱いを複製することになる）。
   *   `home`   … ログインの前は `GuestHome`、あとは `MemberHome`（タブ「フォロー中」「おすすめ」）
   *   `search` … 絞り込み＋件数＋サムネのグリッド
   */
  surface?: "home" | "search";
  /**
   * ホームの「いまの季節の撮影スポット」（ビルド時にサーバーが選んだ数件・`homeSeasonalSpots`）。
   * 台帳はクライアントに持ち込まない（`SpotsEntry` の注記）
   */
  seasonalSpots?: HomeSeasonal | null;
  /**
   * ホームの「日本地図から探す」（`HomeJapanMap`）。2026-12-02（札 journey.photo-ios#796）から**ホームの下のほうの行**
   * （`HomeMoreRows`）の中に畳んで置く。閉じていても HTML に在る（県のリンクは検索の入口）。
   * `app/page.tsx` が作って渡す（台帳を読むのはサーバー側）。ホームの `surface="home"` だけ
   */
  entryMap?: React.ReactNode;
  /** ホームの「場所から探す」の札（6県・台帳 `lib/data/homePlaceTiles.ts` に件数を添えたもの。サーバーが渡す） */
  placeCards?: readonly HomePlaceCard[];
  /**
   * ログインの前のホームの最初の画面の季節の写真（`homeHero`・ビルド時に選ぶ）と数（`homeStats`）。
   * 無いときは前の見出しの形（2026-12-16・デザインの板 頁27）
   */
  hero?: HomeHeroData | null;
  /** 大きな写真の管理者の設定（`siteHeroSetting`・ビルド時に読む）。無ければ既定の1枚を固定 */
  heroSetting?: HeroSetting;
  stats?: HomeStats | null;
  /** ビルドの時刻（ミリ秒）。ホームの「今週の5枚」の「今週」を、載る前に決めるのに使う */
  builtAt?: number;
  /** ホームの「最初の1枚の席」（`homeFirstSeats`・ビルド時に選ぶ） */
  firstSeats?: HomeFirstSeats | null;
  /** 「探す」の、サーバーが描いた段（場所、季節、構図）と、候補に出す名前と件数（`app/search/page.tsx`） */
  search?: { places: React.ReactNode; seasons: React.ReactNode; composition: React.ReactNode; suggest: SearchSuggestData } | null;
};

/** 文の下の字のボタン（板 `.txt`） */
const TEXT_ACTION = "mt-1 inline-flex items-center min-h-[44px] min-w-[44px] font-semibold rounded text-accent hover:text-accent-strong transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent";
const TEXT_ACTION_STYLE = { fontSize: "13px", lineHeight: "18px", touchAction: "manipulation" } as const;

const NO_CARDS: readonly HomePlaceCard[] = [];

export default function GalleryPageClient({ surface = "home", seasonalSpots = null, entryMap = null, placeCards = NO_CARDS, hero = null, heroSetting, stats = null, builtAt = 0, firstSeats = null, search = null }: Props) {
  const { locale, labels } = useLocale();
  const { showToast } = useToast();
  const { photos, loaded: photosLoaded, failed: photosFailed, retry: retryPhotos } = usePhotos();
  const { isAuthenticated, userId, loading: authLoading } = useAuth();
  const ownUserId = isAuthenticated ? userId : null;
  // 保存した写真の id を**1回で**引いてカードに配る（写真ごとに聞きに行かせない）
  const saves = useMySaves(isAuthenticated, authLoading);
  const savedIds = React.useMemo(() => (saves.pending || saves.failed ? null : new Set(saves.photoIds)), [saves.pending, saves.failed, saves.photoIds]);

  const {
    PHOTOS,
    filters,
    setFilters,
    filteredPhotos,
    currentIndex,
    openPhotoId,
    openById,
    setPendingPhoto,
    close,
    next,
    prev,
  } = useGallery(photos, ownUserId, {
    recommendOnFeatured: surface === "home",
    // ホームの新着は投稿日の新しい順（iOS の新着・api-user の /feed と同じ・2026-10-30）
    postedOrderOnNew: surface === "home",
  });

  /**
   * 「さがす」の対象（iOS の `SearchScope`・2026-10-31 束 1 S1）。「人」は人を探す頁へのリンクなので状態に持たない。
   * 写真の並びは `filteredPhotos`（語・カテゴリ・タグで絞ったもの）から、対象で更に絞る:
   *   タグ … タグを持つ写真だけ　撮影地 … 撮影地を持つ写真だけ
   */
  const [searchScope, setSearchScope] = React.useState<SearchScopeKey>("all");
  /** 検索欄を押して、候補を出している間 */
  const [suggesting, setSuggesting] = React.useState(false);
  const openSuggestions = React.useCallback(() => setSuggesting(true), []);
  const closeSuggestions = React.useCallback(() => setSuggesting(false), []);
  const underRef = React.useRef<HTMLDivElement>(null);
  const [landings, setLandings] = React.useState(0);
  /** 押した物ごと消える操作のあとに呼ぶ。描いたあと、下の効果が焦点を渡す */
  const landFocus = React.useCallback(() => setLandings((n) => n + 1), []);
  // 渡し先はここ1か所: 結果の最初の見出し（0件ならその題）、何も探していなければ頁の題。検索欄へは戻さない（スマホでキーボードが出る）
  React.useEffect(() => {
    if (landings === 0) return;
    const now = document.activeElement;
    // 押した物が残っていれば動かさない
    if (now && now !== document.body && now.id !== "filter-query") return;
    const discovering = underRef.current?.hasAttribute("data-discovering");
    const to = discovering ? document.getElementById("site-title") : underRef.current?.querySelector<HTMLElement>('h2, [role="heading"]');
    if (!to) return;
    to.tabIndex = -1;
    // 押せる物ではないので、枠は出さない
    to.style.outline = "none";
    to.focus({ preventScroll: true });
  }, [landings]);
  // 候補の外（`data-search-panel` の外）へ焦点が出たら閉じる。指やマウスで押している間に閉じると、
  // 押そうとした物が動いて外れるので、押し終わってから閉じる
  React.useEffect(() => {
    if (!suggesting) return;
    let pressing = false, left = false;
    const down = () => { pressing = true; left = false; };
    const key = () => { pressing = false; };
    const focus = (e: FocusEvent) => {
      const outside = !(e.target instanceof Element && e.target.closest("[data-search-panel]"));
      if (pressing) left = outside; else if (outside) setSuggesting(false);
    };
    const click = () => { pressing = false; if (left) setSuggesting(false); };
    document.addEventListener("pointerdown", down);
    document.addEventListener("keydown", key);
    document.addEventListener("focusin", focus);
    document.addEventListener("click", click);
    return () => {
      document.removeEventListener("pointerdown", down);
      document.removeEventListener("keydown", key);
      document.removeEventListener("focusin", focus);
      document.removeEventListener("click", click);
    };
  }, [suggesting]);
  const suggestingRef = React.useRef(false);
  React.useEffect(() => { suggestingRef.current = suggesting; }, [suggesting]);
  /** カテゴリかタグを選んだら、候補を閉じて結果を見せる。関数は替えない（替わると `FilterBar` が送る前の語を捨てる） */
  const onFilterChange = React.useCallback((next: Partial<FilterValues>) => {
    if (suggestingRef.current && (next.category !== undefined || next.selectedTags !== undefined)) { setSuggesting(false); landFocus(); }
    setFilters(next);
  }, [setFilters, landFocus]);
  // 欄を押してから待たせない（ホームでは読まない）
  React.useEffect(() => { if (surface === "search") void loadSuggestions(); }, [surface]);
  const searchDiscovering = filters.query.trim() === "" && (filters.category ?? "all") === "all"
    && (filters.selectedTags?.length ?? 0) === 0 && searchScope === "all";
  const scopedPhotos = React.useMemo(() => {
    if (searchScope === "tags") return filteredPhotos.filter((p) => (p.tags ?? []).length > 0);
    if (searchScope === "places") return filteredPhotos.filter((p) => typeof p.location === "string" && p.location.trim() !== "");
    return filteredPhotos;
  }, [filteredPhotos, searchScope]);
  /** ログインを確かめている間に送った語。誰のものか決まってから控える */
  const [unsavedWords, setUnsavedWords] = React.useState<string[]>([]);
  React.useEffect(() => {
    if (authLoading || unsavedWords.length === 0) return;
    for (const w of unsavedWords) addRecentSearch(w, userId);
    setUnsavedWords([]);
  }, [authLoading, userId, unsavedWords]);
  // サイト内検索を数える（語は送らず長さと件数だけ・2026-11-04）
  useSearchTracking(filters.query, scopedPhotos.length);
  /**
   * 上の観光スポットの節に当たりがあるか、まだ索引を読んでいるか（2026-12-21・最高の案「新しい案」8・ひゃんさん「まかせる」）。
   * 索引は1か所で取り、節（`SpotSearchResults`）にも同じ答えを渡す（「もう一度読み込む」のあとに、上と下で言うことが割れない）
   */
  const spotQuery = surface !== "home" && (searchScope === "all" || searchScope === "places") ? filters.query.trim() : "";
  const spotIndex = useSpotSearchIndex(spotQuery);
  const spotRows = spotIndex.rows;
  const spotHitCount = React.useMemo(
    () => (spotQuery && spotRows ? searchSpotRows(spotRows, spotQuery).length : 0), [spotRows, spotQuery]);
  // 語のほかに絞っているもの（カテゴリ・タグ・対象・フォロー中）。あれば「絞り込みを外す」（語は残す）
  const narrowedBeyondQuery = (filters.category ?? "all") !== "all" || (filters.selectedTags?.length ?? 0) > 0
    || searchScope !== "all" || (filters.scope ?? "all") !== "all";

  /**
   * **おすすめに出せる写真が1枚でもあるか**（運営が選んだ写真・`featured`）。あれば「おすすめ」の頭に
   * カテゴリごとの段（`FeaturedSections`）を出す。本番は 0 枚（2026-12-02 時点）
   */
  const hasFeatured = React.useMemo(() => PHOTOS.some((p) => p.featured === true), [PHOTOS]);

  /** **はじめての投稿**の写真（ホームの写真に印・iOS の `GalleryViewModel.firstPostIds`・札 journey.photo-ios#537 案1）。
   *  公開の全件から数える。時刻で決まるので、印そのものは載ったあとにだけ出す（`HomeMosaic`） */
  const firstPostIds = React.useMemo(() => firstPostPhotoIds(PHOTOS), [PHOTOS]);

  /** いま絞り込んでいるか（タブ以外の条件）。**絞り込み中は「おすすめ」の段を出さない** */
  const narrowedNow = filters.category !== "all" || filters.selectedTags.length > 0
    || filters.query.trim() !== "";

  /**
   * **ログインしている人のホームは「フォロー中」で開く**（owner「ホームの案いいね！」）。
   * ログイン中と分かった時点で、一度だけ倒す。**URL がタブか `?photo=` を指定していれば倒さない**
   * （URL はその時点で読む。倒すと、開いている写真の下で一覧が入れ替わる）。「さがす」では倒さない。
   *
   * **ログインしていない人のホームにタブは無い**——古い共有リンクの `?scope=` は「すべて」へ戻す
   */
  const scopeDecidedRef = React.useRef(false);
  React.useEffect(() => {
    if (authLoading || surface !== "home") return;
    if (!isAuthenticated) {
      scopeDecidedRef.current = false;
      // ログインの前のホームは「新着 みんなの写真」（新しい順）だけ。古いリンクの `?scope=featured`・`following` で来ても新しい順に戻す
      // （見出しと並び順をずらさない）
      if (filters.scope && filters.scope !== "all") setFilters({ scope: "all" });
      return;
    }
    // 決めるのは確定した1回だけ（利用者が別のタブを押したあとに戻さない）
    if (scopeDecidedRef.current) return;
    scopeDecidedRef.current = true;
    const q = new URLSearchParams(window.location.search);
    if (q.has("scope") || q.has("photo")) return;
    setFilters({ scope: "following" });
  }, [authLoading, isAuthenticated, filters.scope, setFilters, surface]);

  // 確かめ終わってログインしていなかったら、ちらつき止めの印を外す（控えが古いだけの人にも、すぐログインの前のホームを出す）
  // JS が読めて組み上がった印（描く前のスクリプトの時計が、骨組みのまま印を外してしまわないように）
  React.useEffect(() => { markSignedInHintReady(); }, []);
  React.useEffect(() => {
    if (!authLoading && !isAuthenticated) clearSignedInHint();
  }, [authLoading, isAuthenticated]);

  const onHomeScope = React.useCallback((next: HomeTabKey) => setFilters({ scope: next }), [setFilters]);

  // URLパラメータ(?photo=)で写真モーダルを開く。ビルド前の新着写真は、この経路だけが閲覧手段。
  // **遷移のたびに見る**——ホームに居るときの /?photo=<id> への遷移は同じルートなので、再マウントされない
  const [photoParam, setPhotoParam] = React.useState<string | null>(null);
  // 短縮リンク `/?p=<先頭8文字>`（`lib/utils/shortPhotoLink.ts`）。一覧と照らして
  // `/?photo=<id>` に置き換え、あとは上の `?photo=` の経路に任せる
  const [shortParam, setShortParam] = React.useState<string | null>(null);
  // 一度開いて閉じた写真を、同じ ?photo= のまま開き直さないための記録
  const dismissedRef = React.useRef<string | null>(null);
  // この `?photo=` はもう開いた、の記録。下の効果は一覧や URL が変わるたびにも走るので、これが無いと
  // **「次の写真」へ送った直後に最初の写真へ戻る**（前後のボタンも矢印キーも効かない・2026-12-27）
  const openedRef = React.useRef<string | null>(null);
  // 「見つかりません」を同じ写真について2回言わないための記録。
  // 上の dismissedRef とは**別物**（あちらは開くのを止めるゲート）
  const notFoundRef = React.useRef<string | null>(null);
  /** 前に読んだ `?photo=`。値から null に変わったときだけ閉じるために覚える（下の効果の注記） */
  const prevPhotoParamRef = React.useRef<string | null>(null);
  React.useEffect(() => {
    const prevPhotoParam = prevPhotoParamRef.current;
    prevPhotoParamRef.current = photoParam;
    // ?photo= が外れたら「閉じた覚え」も捨てる。
    // 捨てないと、同じ写真へもう一度遷移しても永久に開かなくなる
    // （通知からその写真を2回開こうとすると2回目が無反応になっていた）。
    if (!photoParam) {
      dismissedRef.current = null;
      openedRef.current = null;
      notFoundRef.current = null;
      // **URL から ?photo= が消えたら閉じる**（通知から開いて戻るを押した場合）。開けなかった `?photo=` は
      // `setPendingPhoto` に預けるので、自分で消した場合と区別しなくてよい。
      //
      // 🔴 **閉じるのは、値から null に変わったときだけ。** この効果は一覧や読み込みの状態が変わるたびにも走るので、
      // 値がまだ届いていないあいだに走ると、開いたばかりの窓を閉じる
      if (prevPhotoParam) close();
      return;
    }
    if (photoParam === dismissedRef.current || photoParam === openedRef.current) return;

    // **預けるのは「開けなかった」と決まってから。**
    // 試す前に預けると、開いたあとで同じ効果がもう一度走ったときに
    // （`photoParam` はまだ古い値のまま）**閉じた直後に預け直して**しまい、
    // 同期が `?photo=` を書き戻す＝閉じてもURLに残る。
    /**
     * **取りに行って駄目で、しかも開けないときだけ伝える。** 一覧が取れなくても、手元のスナップショットにある写真は
     * 開ける。判定を `openById` より前に置くと、開いている写真の上に「読み込めませんでした」を出す
     */
    const tellCouldNotLoad = () => {
      if (notFoundRef.current === photoParam) return;
      notFoundRef.current = photoParam;
      // **待ち id は捨てない。** `setPendingPhoto(null)` は `?photo=` を URL から
      // 削る（`useGallery`）。通信の失敗は一時的で、`usePhotos` は戻ってきた
      // ときに取り直すので、id を捨てると**取り直しが成功しても開き直せない**
      // うえ、アドレスバーからも復元できない（「見つからない」と同じ扱いに
      // しすぎていた）。伝えるのは1回だけ、id は預けたままにする
      setPendingPhoto(photoParam);
      showToast(locale === "en"
        ? "Could not load photos. Check your connection and try again."
        : "写真を読み込めませんでした。通信を確かめて、もう一度お試しください。", "error");
    };

    // **手元に無い写真で、一覧が空のとき**は下の救済まで届かないので、ここで
    // 取れていないなら理由を出す。**手元にある写真は下へ通す**——絞り込みや
    // 「自分」タブ（写真0枚の人には既定でそうなる）で空になっていても、
    // 絞りを外して開ける（レビューが実測した「開ける写真まで断る」を避ける）
    if (filteredPhotos.length === 0 && !PHOTOS.some((p) => p.id === photoParam) && !photosLoaded) {
      if (photosFailed) { tellCouldNotLoad(); return; }
      setPendingPhoto(photoParam);
      return;
    }
    if (openById(photoParam)) { dismissedRef.current = null; openedRef.current = photoParam; return; }

    // **開けなかったことを伝える**（消された写真の共有リンクなど）。
    // **一覧に無い＝存在しない、ではない**——`openById` が探すのは絞り込んだあとの一覧。`?photo=` は写真を
    // 名指ししているので、絞り込みを外して開き、外したことをトーストで伝える（並び順は触らない）
    if (PHOTOS.some((p) => p.id === photoParam)) {
      setPendingPhoto(photoParam);
      // **今まさに絞り込んでいるときだけ外す。** ここを ref の「一度きり」で
      // 守ると、外しても開けなかった場合に**同じ値を setFilters し続ける**
      // 形（毎回新しいオブジェクト＝毎回再描画）を作りかねない。今の状態を
      // 見て決めれば、外し終わったあとは自然に何もしない。
      const narrowed = filters.category !== "all" || filters.selectedTags.length > 0
        || filters.query.trim() !== "" || filters.scope !== "all";
      if (narrowed) {
        setFilters({ category: "all", selectedTags: [], query: "", scope: "all" });
        showToast(locale === "en"
          ? "Cleared the filters to open this photo."
          : "絞り込みを外して、この写真を開きました。", "info");
      }
      return;
    }

    // **API の一覧が届くまでは言わない。** `PHOTOS` の初期値はビルド時の
    // スナップショットなので、そこに無いことは「存在しない」を意味しない
    // ——ビルド後にアップロードされた写真は必ずここに来る。届く前に
    // 言ってしまうと、嘘をつくうえに下の記録が残って**あとから届いても
    // 開かなくなる**（このモーダルは新着写真の唯一の閲覧手段）。
    if (!photosLoaded) {
      // ここまで来た＝手元の一覧では開けなかった。取りに行って駄目だったなら、
      // 「まだ届いていない」ではないので待たせない
      if (photosFailed) { tellCouldNotLoad(); return; }
      setPendingPhoto(photoParam);
      return;
    }

    // **記録は専用の ref に置く。** `dismissedRef` は「一度閉じた写真を
    // 開き直さない」ゲートで、そこへ書くと「トーストを止める」つもりの
    // 1行が「開くのを止める」に化ける（実際そうなっていた）。
    if (notFoundRef.current === photoParam) return;
    notFoundRef.current = photoParam;
    setPendingPhoto(photoParam);
    // **日常の写真は一覧に入らない。** 1枚だけ読んで、日常なら日常の頁へ。そうでなければ「無い」と言う
    void fetchPhotoById(photoParam).then((p) => {
      if (isDaily(p)) { window.location.replace(ROUTES.DAILY(photoParam)); return; }
      if (notFoundRef.current !== photoParam) return;   // 待つ間に別の写真へ移った
      setPendingPhoto(null);   // 無いと分かったので、死んだ ?photo= を URL に残さない
      showToast(locale === "en" ? "That photo is no longer available." : "その写真は見つかりませんでした。", "error");
    }, () => {
      if (notFoundRef.current !== photoParam) return;
      notFoundRef.current = null;
      tellCouldNotLoad();
    });
  }, [photoParam, filteredPhotos, openById, PHOTOS, photosLoaded, photosFailed, showToast, locale, close, setPendingPhoto, setFilters, filters]);

  // **短縮リンクを `?photo=` に置き換える。** 一覧に1枚だけ当たればその写真へ。届いても当たらない・2枚当たるときは、
  // 8文字のまま渡して上の経路に「見つかりません」を言わせる。
  //
  // - 値は ref に覚える（待っている間に `useGallery` が URL から `p` を落とす）
  // - 一覧が取れなかったときは書かない（8文字を固めると、回線が戻っても二度と開けない）
  // - **`history.replaceState` の state は null で渡す。** Next は `__NA` も `_N` も無いときだけ拾う
  //   ——他の書き戻しの作法（`withNextHistoryState`）に揃えると、`?photo=` の監視が動かない
  const shortRef = React.useRef<string | null>(null);
  const shortFailToldRef = React.useRef(false);
  React.useEffect(() => {
    if (shortParam && resolveShortPhotoId(shortParam, []).kind !== "invalid") shortRef.current = shortParam;
    const short = shortRef.current;
    if (!short) return;
    const result = resolveShortPhotoId(short, PHOTOS.map((p) => p.id));
    if (result.kind === "none" && !photosLoaded) {
      if (photosFailed && !shortFailToldRef.current) {
        shortFailToldRef.current = true;
        showToast(locale === "en"
          ? "Couldn't load the photo. Check your connection and try again."
          : "写真を読み込めませんでした。通信を確かめて、もう一度お試しください。", "error");
      }
      return;
    }
    shortRef.current = null;
    const id = result.kind === "found" ? result.id : short.trim().toLowerCase();
    // いまの画面（トップ／さがす）とその時点のクエリは残し、`p` だけを `photo` に替える
    const params = new URLSearchParams(window.location.search);
    params.delete("p");
    params.set("photo", id);
    window.history.replaceState(null, "", `${window.location.pathname}?${params.toString()}`);
  }, [shortParam, PHOTOS, photosLoaded, photosFailed, showToast, locale]);

  const handleClose = React.useCallback(() => {
    dismissedRef.current = openPhotoId ?? null;
    close();
  }, [openPhotoId, close]);

  const categories = React.useMemo(() => {
    const set = new Set<string>();
    for (const p of PHOTOS) {
      if (p.category) set.add(p.category);
    }
    return [...Array.from(set)];
  }, [PHOTOS]);

  // タグの**字面と並び**は全写真で決める——絞り込み後の集合で決めると、検索1文字ごとにチップの字面が入れ替わる
  const tagLabels = React.useMemo(() => {
    const groups = new Map<string, { label: string; total: number; byLabel: Map<string, number> }>();
    for (const p of PHOTOS) {
      // 1枚の写真は1回しか数えない（`["旅","#旅"]` を2枚と数えない）
      const seen = new Set<string>();
      for (const t of p.tags ?? []) {
        const key = tagKey(t);
        // 空になるのは空白だけのタグのときで、それは `useGallery` が
        // ここへ渡す前に落としている（保険）
        if (!key || seen.has(key)) continue;
        seen.add(key);
        const g = groups.get(key) ?? { label: t, total: 0, byLabel: new Map<string, number>() };
        g.total += 1;
        const n = (g.byLabel.get(t) ?? 0) + 1;
        g.byLabel.set(t, n);
        const cur = g.byLabel.get(g.label) ?? 0;
        if (n > cur || (n === cur && t < g.label)) g.label = t;
        groups.set(key, g);
      }
    }
    return groups;
  }, [PHOTOS]);

  // 件数バッジは**いま出ている結果の中**で数える（「そのタグを足したらこうなる」を出す）
  const tagCounts = React.useMemo(() => {
    const map: Record<string, number> = {};
    for (const p of filteredPhotos) {
      const seen = new Set<string>();
      for (const t of p.tags ?? []) {
        const key = tagKey(t);
        if (!key || seen.has(key)) continue;
        seen.add(key);
        // 字面は全体で決めた代表を使う（絞り込みで変えない）
        const label = tagLabels.get(key)?.label ?? t;
        map[label] = (map[label] ?? 0) + 1;
      }
    }
    return map;
  }, [filteredPhotos, tagLabels]);

  // 表示するのは「よく使うタグ」だけ。1枚しかないタグまで全部並べても選べないので、
  // 枚数の多い順に上位だけ出し、残りは検索で辿ってもらう。
  const tags = React.useMemo(() => {
    // **並び順は全体の枚数で決める**——絞り込み後の数で並べ替えると、検索1文字ごとに押そうとした位置がずれる。
    // 結果に無いタグは `tagCounts` に載らない
    const totalOf = (label: string) => {
      const g = tagLabels.get(tagKey(label));
      return g ? g.total : (tagCounts[label] ?? 0);
    };
    const popular = Object.keys(tagCounts)
      .sort((a, b) => (totalOf(b) - totalOf(a)) || a.localeCompare(b))
      .slice(0, POPULAR_TAG_LIMIT);
    // 選択中のタグは上位に無くても必ず出す（消えると解除できなくなる）。
    // **突き合わせはスラッグで**——`?tags=<スラッグ>` で来たとき、同じタグのチップが2つ並ぶ
    const popularKeys = new Set(popular.map(tagKey));
    const extra = filters.selectedTags.filter((t) => !popularKeys.has(tagKey(t)));
    return [...popular, ...extra];
  }, [tagCounts, tagLabels, filters.selectedTags]);

  // **写真から作り直さない。** `categories` は `PHOTOS` の全カテゴリを
  // 重複除去したものなので、そこを埋めれば足りる（写真からもう一周する
  // ループを置いていたが、**1件も足せない死にコード**だった——中身を
  // `throw` に変えても GalleryPageClient 系9ファイル62件が全部緑）。
  // 名前の決め方は `categoryLabel` 1つ（`/favorites` と同じ）。
  /** カテゴリの丸の写真: その分類でいちばんいいねの多い1枚（iOS と同じ） */
  const categoryCovers = React.useMemo(() => {
    const top: Record<string, (typeof PHOTOS)[number]> = {};
    if (surface !== "search") return top;
    for (const p of PHOTOS) {
      if (p.category && (!top[p.category] || (Number(p.likes) || 0) > (Number(top[p.category].likes) || 0))) top[p.category] = p;
    }
    return top;
  }, [PHOTOS, surface]);
  const categoryDisplayMap = React.useMemo(
    () => categoryChipMap(categories, { all: labels.category.all, names: labels.category.names }),
    [labels, categories],
  );

  /**
   * ログインの前のホームの PC の右の柱の下（場所の札と季節の観光スポットの後ろ）に置く、カテゴリ・撮影地・機材・タグの入口。
   *
   * **同じものを二度作らない**——「さがす」の発見の節（`DiscoverSections`）と同じ数え方と行き先を使う（`DiscoverRail`）。
   * 2026-12-02（札 journey.photo-ios#796）: **トップから集約ページ（`/tag/*`・索引の頁）へ渡す
   * リンクはここだけ**（`lib/server/sitemap.ts`・`collectionIndexPath` の注記）で、ホームのリンクの数を減らさない（検索の入口）。
   * **架空の数字は出さない**（owner の指示書）。出るのはカテゴリ・撮影地・機材と、その実際の枚数だけ
   */
  const discoverRail = <DiscoverRail photos={PHOTOS} locale={locale} categoryDisplayMap={categoryDisplayMap} />;

  const renderSubtitle = (sub?: string | string[]) => {
    if (!sub) return null;
    const parts = Array.isArray(sub) ? sub : [sub];
    const first = parts[0] ?? "";
    const rest = parts.slice(1).join(" ");
    return (
      <p
        id="site-subtitle"
        className="text-sm text-text-2 sm:text-white/60 mt-1 leading-normal"
      >
        <span className="inline-block align-baseline sm:inline">{first}</span>
        {rest ? <br className="block sm:hidden" /> : null}
        {rest ? (
          <span className="inline-block align-baseline sm:inline -mt-1 sm:mt-0" style={{ lineHeight: "1.05" }}>
            {rest}
          </span>
        ) : null}
      </p>
    );
  };

  /** 見出しは面ごとに別の文（別の画面が同じ見出しを名乗ると、見出しで行き来する人に区別が付かない） */
  const isSearch = surface !== "home";
  const heading = isSearch
    ? (labels.search?.heading ?? (locale === "en" ? "Find photos" : "写真を探す"))
    : (labels.site?.title ?? "Gallery");

  const loc = locale === "en" ? "en" : "ja";
  /** ホームをログインしている人の形で描くか（確かめ中と静的 HTML はログインの前の形＝検索から来た人に出す形） */
  const member = surface === "home" && !authLoading && isAuthenticated && !!userId;
  /**
   * 見出し（h1）と一言。**見出しは HTML に1つだけ**（検索から見える数は変えない）。
   * ログインの前は最上部に見せる（明朝 26・一言は副文の text-2）。ログインのあとは読み上げだけ
   * （上のバーとストーリーの輪が頭。案の模型どおり）。文言は変えない（一言だけ 2026-12-02 に「何ができるか」へ）
   */
  const headingBlock = (
    <div className={member ? "sr-only" : ""}>
      {/* 探すは明朝 32、PC は 40（2026-12-26 の板 Search）。トップは 26、パソコンは 30 */}
      <h1 id="site-title" className={isSearch
          ? "font-serif font-bold m-0 text-[32px] leading-[38px] lg:text-[40px] lg:leading-[48px]"
          : "font-serif font-bold m-0 text-[26px] leading-[1.25] sm:text-3xl"}>
        {heading}
      </h1>
      {!isSearch && renderSubtitle(labels.site?.subtitle)}
    </div>
  );
  /**
   * **ログインの前のホームに大きな写真があるとき**の見出し（2026-12-26 の板 Home。写真には重ねず、写真の横と下に置く）。
   * h1 の文は同じ（サイト名と h1 は owner が決める）で、小さく眉の位置に置く。大きく見せるのは一言（`site.tagline`・`<p>`）
   */
  const tagline = labels.site?.tagline ?? [];
  const subtitleText = Array.isArray(labels.site?.subtitle) ? labels.site!.subtitle.join(" ") : (labels.site?.subtitle ?? "");
  // スマホでは最初の読点で折る（1行に入りきらず、「探せます。」だけが次の行に残るのを防ぐ）
  const subtitleCut = subtitleText.indexOf("、") + 1;
  const heroHeading = (
    <div data-testid="home-hero-heading">
      <h1 id="site-title" className="m-0 eyebrow text-accent">
        {heading}
      </h1>
      {tagline.length > 0 && (
        <p className="font-serif font-bold m-0 mt-2 lg:mt-3 text-white text-[32px] leading-[38px] lg:text-[40px] lg:leading-[48px]" data-testid="home-tagline">
          {tagline.map((line, i) => <React.Fragment key={i}>{i > 0 && <br />}{line}</React.Fragment>)}
        </p>
      )}
      {subtitleText && (
        <p id="site-subtitle" className="m-0 mt-2 lg:mt-4 text-text-2 text-[15px] leading-[22px]">
          {subtitleCut > 0 ? <>{subtitleText.slice(0, subtitleCut)}<br className="sm:hidden" />{subtitleText.slice(subtitleCut)}</> : subtitleText}
        </p>
      )}
    </div>
  );
  /** 一覧が取れなかったときの帯（下には前に見た写真をそのまま出す・空のときは各面の「もう一度」） */
  const offlineBand = photosFailed && !photosLoaded && PHOTOS.length > 0
    ? <OfflineBand testId={isSearch ? "search-offline" : "home-offline"} className={isSearch ? "-mt-3 mb-4 lg:-mt-8 lg:mb-8" : "mt-4 mb-4 lg:mb-0"} what={loc === "en" ? "photos" : "写真を"}
                   note={loc === "en" ? "Showing photos you've already seen" : "前に見た写真だけを出しています"} locale={loc} onRetry={retryPhotos} />
    : null;

  /** 語は残し、対象、カテゴリ、タグだけを戻す。`scope` も戻す（URL から来た `?scope=following` を、探すではここでしか外せない） */
  const clearNarrowing = () => { setSearchScope("all"); setFilters({ category: "all", selectedTags: [], scope: "all" }); landFocus(); };
  /** 上の観光スポットの区画へ送り、見出しへ焦点を渡す（読み上げとキーボードもそこから続く） */
  const showSpotResults = () => {
    const h = document.getElementById(SPOT_RESULTS_ID);
    if (!h) return;
    h.tabIndex = -1;
    h.focus({ preventScroll: true });
    h.scrollIntoView({ block: "center", behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  };
  const hasQuery = filters.query.trim() !== "";
  const clearQuery = () => { setFilters({ query: "" }); landFocus(); };
  const clearAll = () => { clearNarrowing(); clearQuery(); };
  const spotsShown = !!spotQuery && (spotHitCount > 0 || spotIndex.failed || spotIndex.pending);
  /** 写真の区画ごと、空か失敗の形に替えるか（観光スポットの側に何か出ているときは、区画を残して文で言う） */
  const photosEmptyNow = isSearch && scopedPhotos.length === 0 && (PHOTOS.length === 0 || !spotsShown);
  /** 打った語を、地図の検索欄へ渡す（写真のタグ、カテゴリは地図に無いので渡さない）。語だけで探して観光スポットにも無いと分かったときは、地図でも0件なので渡さない */
  const handQueryToMap = (e?: React.MouseEvent) => {
    if (spotQuery && spotRows && spotHitCount === 0 && !narrowedBeyondQuery) return;
    // 新しいタブで開く押し方では、この画面は移らない
    if (e && (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)) return;
    handToNextPage(ROUTES.MAP, MAP_FILTER_KEY, { query: filters.query.trim(), category: "all", view: "map", tab: "spots", area: null, viewport: null } satisfies MapFilterState);
  };
  const submitSearch = (q: string) => {
    if (authLoading) setUnsavedWords((w) => [...w, q]); else addRecentSearch(q, userId);
    setSuggesting(false);
  };
  /** 候補の中から選んだとき（選んだ行ごと候補が消える） */
  const submitFromPanel = (q: string) => { submitSearch(q); landFocus(); };
  const pickWord = (q: string) => { setFilters({ query: q }); submitFromPanel(q); };
  /** 打った語と同じタグ（写真にあるときだけ、候補に出す） */
  const typedTag = suggesting && hasQuery ? tagLabels.get(tagKey(filters.query.trim().replace(/^[#＃]/, "")))?.label ?? null : null;
  /** 候補を出している間に、下の面を隠すか（打っていて写真があるときは、下に写真を残す）。外さずに隠す（並べ替えの置き場を残す） */
  const underHidden = suggesting && (!hasQuery || scopedPhotos.length === 0);
  const zeroNow = isSearch && !searchDiscovering && scopedPhotos.length === 0;
  const STATE_TIGHT = "!px-2 !pt-10 !pb-2";
  const en = loc === "en";
  const emptyPhotos = !photosEmptyNow ? null : PHOTOS.length === 0 ? (
    photosFailed && !photosLoaded ? (
      // 読めなかったのに「まだありません」と言わない
      <ErrorState title={en ? "Couldn't load photos" : "写真を読み込めませんでした"} safe={en ? "Photo spot pages you've opened before are still available." : "観光スポットのページは、前に開いた分を見られます。"}
                  onRetry={retryPhotos} locale={loc} headingLevel={2} className={STATE_TIGHT} testId="gallery-error" />
    ) : (
      <EmptyState icon={PhotoIcon} title={en ? "No photos yet" : "まだ写真がありません"} headingLevel={2}
                  message={en ? "Photos will appear here once they're posted.\nYou can look for photo spots right now." : "写真が投稿されると、ここに並びます。\n観光スポットは、今すぐ探せます。"}
                  action={{ label: en ? "Find photo spots" : "観光スポットを探す", href: ROUTES.SPOTS }} className={STATE_TIGHT} testId="gallery-empty" />
    )
  ) : hasQuery ? (
    // 語で0件（iOS の探すの0件）: 次の一手は地図。打った語は地図の検索欄へ渡す
    <div className="text-center">
      <EmptyState icon={MagnifyingGlassIcon} title={en ? "No results" : "見つかりませんでした"} headingLevel={2}
                  message={en ? "Try other words, or look on the map." : "ほかの言葉で探すか、地図から探せます。"}
                  action={{ label: en ? "Explore shooting places on the map" : "地図で撮影地を探す", href: ROUTES.MAP, onClick: handQueryToMap }}
                  className={STATE_TIGHT} testId="gallery-no-match" />
      <div className="mt-2 flex flex-col items-center">
        <button type="button" onClick={narrowedBeyondQuery ? clearAll : clearQuery} className={STATE_RETRY_CLASS} style={{ touchAction: "manipulation" }}>
          {narrowedBeyondQuery ? (en ? "Clear search and filters" : "言葉と絞り込みを外す") : (en ? "Clear search" : "検索を消す")}
        </button>
        {narrowedBeyondQuery && (
          <button type="button" onClick={clearNarrowing} className={TEXT_ACTION} style={TEXT_ACTION_STYLE}>{en ? "Clear filters" : "絞り込みを外す"}</button>
        )}
      </div>
    </div>
  ) : (
    <EmptyState icon={MagnifyingGlassIcon} title={en ? "No matching photos" : "条件に合う写真がありません"} headingLevel={2}
                message={en ? "Try clearing the filters." : "絞り込みを外すと、見つかることがあります。"}
                action={{ label: en ? "Clear filters" : "絞り込みを外す", onClick: clearNarrowing }}
                className={STATE_TIGHT} testId="gallery-no-match" />
  );

  /**
   * **幅は 1184（中 1120）**（2026-12-26 の板）。観光スポットの頁と同じ箱（`PAGE_BOX`）なので、頁を移っても左端がずれない。
   * ログインの前のホームは、大きな写真を画面の上端から始めるので上の余白を持たない
   */
  return (
    <main className={`${PAGE_BOX} min-h-screen text-white bg-bg ${surface === "home" ? "" : "pt-6 lg:pt-12 pb-10 lg:pb-16"}`}>
      {/* **ホーム**（2026-12-02 札 journey.photo-ios#796・owner「ホームの案いいね！」）。ログインの前とあとで役目を分ける:
          前は写真と「場所から探す」を最初の画面に（`GuestHome`）、あとはフォロー中の新着と投稿・メッセージ・行きたい場所を近くに（`MemberHome`）。
          `?photo=` の扱い（下）と写真の一覧・絞り込みの状態はどちらも同じものを見る */}
      {surface === "home" && !member ? (
        <>
        {/* ログインを確かめている間（静的な HTML も同じ）: ログインしていそうな端末ではログインの前のホームを隠し、
            ログインのあとの形の骨組みを出す（どちらのホームも一瞬出さない・`lib/utils/signedInHint.ts`）。
            ログインの前のホームは HTML に残る（検索の入口: h1・写真・地図のリンク） */}
        {authLoading && <div {...{ [SHOW_WHEN_SIGNED_IN_ATTR]: "" }} data-testid="home-auth-pending"><MemberHomeSkeleton locale={loc} /></div>}
        <div {...(authLoading ? { [HIDE_WHEN_SIGNED_IN_ATTR]: "" } : {})}>
        <GuestHome locale={loc} heading={hero ? heroHeading : headingBlock} hero={hero} heroSetting={heroSetting} stats={stats} builtAt={builtAt} firstSeats={firstSeats} photos={filteredPhotos} loaded={photosLoaded} failed={photosFailed} onRetry={retryPhotos}
                   placeCards={placeCards} seasonal={seasonalSpots} map={entryMap} firstPostIds={firstPostIds} offlineBand={offlineBand}
                   discover={discoverRail} />
        </div>
        </>
      ) : surface === "home" ? (
        <>
          {headingBlock}
          <MemberHome locale={loc} userId={userId!} scope={filters.scope ?? "all"} onScope={onHomeScope}
                      recommended={filteredPhotos} allPhotos={PHOTOS} firstSeats={firstSeats} loaded={photosLoaded} failed={photosFailed} onRetry={retryPhotos}
                      placeCards={placeCards} seasonal={seasonalSpots} map={entryMap} firstPostIds={firstPostIds} offlineBand={offlineBand}
                      featured={hasFeatured && !narrowedNow && filters.scope === "featured" ? (
                        <FeaturedSections photos={PHOTOS} categoryNames={labels.category?.names ?? {}} locale={locale} />
                      ) : null} />
        </>
      ) : (
      /**
       * **「探す」**（2026-12-26 の板 Search）。
       *
       *     見出し → 検索欄 → 対象のチップ（すべて、写真、人、タグ、撮影地）
       *     ［探している間］カテゴリとタグの段 → 観光スポットの結果
       *     ［何も探していない間］今日の一問、撮影地、季節、色、機材
       *     写真（眉、見出し、枚数、右に並べ替え）→ 札
       *
       * PC は見出しの右に検索欄とチップを置く。言葉を打つ前と後で、対象のチップの場所は変わらない
       */
      <div data-testid="search-surface">
      {offlineBand}
      <div data-search-panel="" className="flex flex-col gap-4 lg:grid lg:grid-cols-[288px_minmax(0,1fr)] lg:gap-12 lg:items-start">
      {headingBlock}
      <FilterBar
        categories={categories}
        tags={tags}
        values={filters}
        onChange={onFilterChange}
        locale={locale}
        categoryDisplayMap={categoryDisplayMap}
        tagCounts={tagCounts}
        // カテゴリは対象が何でも出す（「タグ」「撮影地」で消すと、選んだカテゴリが見えないまま効く）
        // 候補を出している間と0件のときは、選んでいる段だけ残す
        showCategories={!searchDiscovering && (!(suggesting || zeroNow) || (filters.category ?? "all") !== "all")}
        categoryCovers={categoryCovers}
        onOpenSearch={openSuggestions}
        onSubmitSearch={submitSearch}
        onCancelSearch={suggesting ? () => { setSuggesting(false); clearQuery(); } : undefined}
        // タグは「撮影地」では出さない。撮影地へ切り替えるときに選んだタグを外す（下の onClick）
        showTags={!searchDiscovering && searchScope !== "places" && (!(suggesting || zeroNow) || (filters.selectedTags?.length ?? 0) > 0)}
        // 対象は、検索欄を押したあとと、探している間だけ（何も探していない頭には、段へ飛ぶチップが並ぶ・iOS と同じ）
        scopeRow={(suggesting || !searchDiscovering) &&
          // 「人」は人を探す頁へ（別の頁へ移ると分かるように「›」を付ける）
          <ChipRow id="search-row-scope" label={loc === "en" ? "Search in" : "対象"} labelOnlyWide testId="search-scope">
            {SEARCH_SCOPES.map((sc) => {
              const label = locale === "en" ? sc.en : sc.ja;
              const cls = `${CHIP_HIT} inline-flex items-center justify-center rounded-full text-[13px] transition-colors flex-shrink-0`;
              if (sc.key === "people") {
                // 打った語を人を探す頁へ運ぶ（あちらが `q` を読んで初めから探す）
                const q = filters.query.trim();
                return (
                  <Link key={sc.key} href={q ? `${ROUTES.USER_SEARCH}?q=${encodeURIComponent(q)}` : ROUTES.USER_SEARCH} prefetch={false}
                        className={`${cls} gap-1.5 ${CHIP_OFF}`} style={{ ...CHIP_SIZE, touchAction: "manipulation" }} data-scope="people">
                    {label}
                    <ChevronRightIcon aria-hidden="true" style={{ width: 14, height: 14 }} />
                  </Link>
                );
              }
              const on = searchScope === sc.key;
              return (
                <button key={sc.key} type="button" aria-pressed={on} onClick={() => {
                          const next = sc.key as SearchScopeKey;
                          // タグの段が消える対象へ移るとき、選んだタグを残さない（見えないまま絞り込みが効かないように）
                          if (next === "places" && (filters.selectedTags?.length ?? 0) > 0) setFilters({ selectedTags: [] });
                          setSearchScope(next);
                          if (suggesting) { setSuggesting(false); landFocus(); }
                        }} data-scope={sc.key}
                        className={`${cls} gap-1.5 ${on ? CHIP_ON : CHIP_OFF}`} style={{ ...CHIP_SIZE, touchAction: "manipulation" }}>
                  {on && <ChipCheck />}
                  {label}
                </button>
              );
            })}
          </ChipRow>
        }
      />
      </div>
      {suggesting && (
        <div data-search-panel="">
          <SearchSuggestions query={filters.query} en={en} userId={authLoading ? undefined : userId ?? null} data={search?.suggest ?? null} index={spotIndex} tag={typedTag}
                             onWord={pickWord} onSubmit={() => submitFromPanel(filters.query)} onClose={closeSuggestions}
                             onTag={(t) => { setSuggesting(false); setSearchScope("all"); setFilters({ query: "", selectedTags: [t] }); landFocus(); }} />
        </div>
      )}
      <div ref={underRef} hidden={underHidden} data-discovering={searchDiscovering ? "" : undefined} data-testid="search-under">
      {!searchDiscovering && <div aria-hidden="true" className="max-lg:hidden mt-6 border-b border-line" />}

      {!suggesting && (searchScope === "all" || searchScope === "places") && (
        <SpotSearchResults query={filters.query} locale={locale} index={spotIndex} hasPhotos={scopedPhotos.length > 0} />
      )}

      {/* 何も探していない間だけ。**絞り込みに連動させない**（「いま何があるか」を出す面） */}
      {searchDiscovering && (
        <DiscoverSections photos={PHOTOS} locale={locale} categoryDisplayMap={categoryDisplayMap} onOpenPhoto={openById}
                          quiz={<QuizCard locale={loc} />} places={search?.places} seasons={search?.seasons} composition={search?.composition} />
      )}

      {photosEmptyNow ? emptyPhotos : (
        <section aria-labelledby="search-photos" className={searchDiscovering ? "mt-10 lg:mt-16" : spotsShown ? `${spotHitCount > 0 && scopedPhotos.length > 0 ? "mt-10" : "mt-6"} lg:mt-16` : "mt-5 lg:mt-12"}>
          {/* 0枚のときは数と並べ替えを出さない。並べ替えの置き場は残す（`FilterBar` が `#search-sort-slot` へ描く） */}
          <SectionHead id="search-photos" testId="search-results-head" className="mb-3" eyebrow={loc === "en" ? "Photos" : "写真"} title={loc === "en" ? "Everyone's photos" : "みんなの写真"}
                       count={scopedPhotos.length === 0 ? undefined : loc === "en" ? `${scopedPhotos.length} photo${scopedPhotos.length === 1 ? "" : "s"}` : `${scopedPhotos.length}枚`}
                       action={<div id="search-sort-slot" className={`relative flex-none items-center min-h-[44px] ${scopedPhotos.length === 0 ? "hidden" : "flex"}`} />} />
          {scopedPhotos.length > 0 ? (
            <GalleryGrid
              rows={SEARCH_ROWS}
              captions={false}
              photos={scopedPhotos}
              locale={locale}
              categoryDisplayMap={categoryDisplayMap}
              onOpenPhoto={openById}
              // 何も探していない間は写真がずっと下なので、先に読まない
              priorityCount={searchDiscovering ? 0 : 4}
            />
          ) : !spotIndex.pending && (
            // 写真は0枚で、観光スポットは当たったか、読めなかった。大きな空の札は出さず、文と次の一手を1つだけ。語は消さない
            <div className="pt-2" data-testid="gallery-no-photo-spot-hit">
              <p className="m-0" style={{ fontSize: "15px", lineHeight: "22px" }}>
                {loc === "en" ? `No photos of "${filters.query.trim()}" yet.` : `「${filters.query.trim()}」の写真は、まだ投稿がありません。`}
              </p>
              {spotHitCount > 0 && (
                <p className="m-0 mt-1 text-text-2" style={{ fontSize: "13px", lineHeight: "18px" }}>
                  {loc === "en" ? "The spot pages above have photos and the best seasons." : "上の観光スポットのページで、写真と見頃を見られます。"}
                </p>
              )}
              {narrowedBeyondQuery ? (
                <button type="button" onClick={clearNarrowing} className={TEXT_ACTION} style={TEXT_ACTION_STYLE}>
                  {loc === "en" ? "Clear filters" : "絞り込みを外す"}
                </button>
              ) : spotHitCount > 0 && (
                <button type="button" onClick={showSpotResults} className={TEXT_ACTION} style={TEXT_ACTION_STYLE}>
                  {loc === "en" ? "See the photo spots above" : "上の観光スポットを見る"}
                </button>
              )}
            </div>
          )}
        </section>
      )}
      </div>
      </div>
      )}

      <SearchParamWatcher name="photo" onChange={setPhotoParam} />
      <SearchParamWatcher name="p" onChange={setShortParam} />

      {currentIndex !== null && filteredPhotos[currentIndex] && (
        <GalleryModal
          photos={filteredPhotos}
          currentIndex={currentIndex}
          onClose={handleClose}
          onNext={next}
          onPrev={prev}
          locale={locale}
          categoryDisplayMap={categoryDisplayMap}
          // **一覧で持っているぶんを渡す**（送るたびに聞きに行かせない）
          savedIds={savedIds}
          savesPending={saves.pending}
        />
      )}
    </main>
  );
}
