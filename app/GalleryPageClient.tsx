"use client";

import React from "react";
import { tagKey } from "@/lib/utils/collections";
import { categoryChipMap } from "@/lib/utils/categoryMap";
import FilterBar from "./components/FilterBar";
import ChipRow from "./components/ChipRow";
import DiscoverSections from "./search/DiscoverSections";
import SpotSearchResults, { SPOT_RESULTS_ID } from "./search/SpotSearchResults";
import { useSpotSearchIndex } from "../lib/hooks/useSpotSearchIndex";
import { searchSpotRows } from "../lib/utils/spots";
import FeaturedSections from "./components/FeaturedSections";
import DiscoverRail from "./components/DiscoverRail";
import { useLocale } from "./i18n/context";
import useGallery from "../lib/hooks/useGallery";
import { useSearchTracking } from "../lib/hooks/useSearchTracking";
import GalleryGrid from "./components/GalleryGrid";
import { GRID_SIZES_SEARCH, GRID_COLUMNS_SEARCH } from "./components/gridSizes";
import GalleryModal from "./components/GalleryModal";
import SearchParamWatcher from "./components/SearchParamWatcher";
import { resolveShortPhotoId } from "@/lib/utils/shortPhotoLink";
import { firstPostPhotoIds } from "@/lib/utils/homeFeed";
import { usePhotos } from "../lib/hooks/usePhotos";
import { useToast } from "../lib/hooks/useToast";
import { useAuth } from "./auth/context";
import { ChevronRightIcon, MagnifyingGlassIcon, PhotoIcon } from "@heroicons/react/24/outline";
import { EmptyState, ErrorState } from "./components/StateViews";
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

// フィルタバーに出すタグ数の上限（枚数の多い順）。残りは検索で辿る
const POPULAR_TAG_LIMIT = 10;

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
   * どの面として描くか。
   *
   * **1つの部品のまま出し分ける。** 2つに割ると `?photo=` の扱い（消された
   * 写真・届く前・絞り込みの解除・トースト。この画面でいちばん手を入れた
   * 100行）を複製することになる。違うのは見せ方だけで、写真の一覧・
   * 絞り込みの状態・集約の数え上げは同じものを見ている。
   *   `home`   … ログインの前は `GuestHome`、あとは `MemberHome`（タブ「フォロー中」「おすすめ」・2026-12-02 札 journey.photo-ios#796）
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
};

/** 文の下の字のボタン（板 `.txt`） */
const TEXT_ACTION = "mt-1 inline-flex items-center min-h-[44px] min-w-[44px] font-semibold rounded text-accent hover:text-accent-strong transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent";
const TEXT_ACTION_STYLE = { fontSize: "13px", lineHeight: "18px", touchAction: "manipulation" } as const;

const NO_CARDS: readonly HomePlaceCard[] = [];

export default function GalleryPageClient({ surface = "home", seasonalSpots = null, entryMap = null, placeCards = NO_CARDS, hero = null, heroSetting, stats = null, builtAt = 0, firstSeats = null }: Props) {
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
  const searchDiscovering = filters.query.trim() === "" && (filters.category ?? "all") === "all"
    && (filters.selectedTags?.length ?? 0) === 0 && searchScope === "all";
  const scopedPhotos = React.useMemo(() => {
    if (searchScope === "tags") return filteredPhotos.filter((p) => (p.tags ?? []).length > 0);
    if (searchScope === "places") return filteredPhotos.filter((p) => typeof p.location === "string" && p.location.trim() !== "");
    return filteredPhotos;
  }, [filteredPhotos, searchScope]);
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

  /**
   * いま絞り込んでいるか（タブ以外の条件）。
   *
   * **絞り込み中は「おすすめ」の段を出さない。** 絞った結果と関係ない写真が
   * 並ぶと何を見ているか分からなくなる。ホームに絞り込みの欄は無いが、
   * `?q=` `?tags=` `?category=` は URL から来うる（古いリンク）。
   */
  const narrowedNow = filters.category !== "all" || filters.selectedTags.length > 0
    || filters.query.trim() !== "";

  /**
   * **ログインしている人のホームは「フォロー中」で開く**（2026-12-02 札 journey.photo-ios#796・owner「ホームの案いいね！」。
   * インスタの Web と同じく、開いたらフォロー中の新着）。
   *
   * 静的 HTML と未ログインは「すべて」（新しい順・検索の着地点はみんなの写真）。ログイン中と分かった時点で、
   * **URL がタブを指定していなければ**一度だけ「フォロー中」へ倒す。指定があればそれを尊重（開いて戻った）。
   * **`?photo=` で来た人も倒さない**——写真を名指しした共有リンク・通知で、その1枚がフォロー中に無ければ
   * 絞りを外す往復（トースト付き）になる。**URL はその時点で読む**（ハイドレーション直後に写真を開いたあとで認証が
   * 確定すると、`?photo=` はマウント後に付いている。倒すと開いている写真の下で一覧が入れ替わる）。
   * 「さがす」では倒さない（タブはホームにしか無く、戻す手段の無い絞り込みになる）。
   *
   * **ログインしていない人のホームにタブは無い**（`GuestHome`）。古い共有リンクの `?scope=following`・`?scope=featured` で来たら
   * 「すべて」（新しい順）へ戻す（フォロー中は本人がいないと空になる。おすすめの順だと「新着」の見出しとずれる）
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

  // URLパラメータ(?photo=)で写真モーダルを開く。
  // 一覧タップは個別ページへ直接遷移するが、ビルド前の新着写真は
  // 静的ページが無いため、この経路（モーダル）だけが閲覧手段になる。
  //
  // 以前は初回レンダー時に一度だけ読んでいた。ホームに居るときの
  // /?photo=<id> への遷移は「同じルート」なのでこの画面は再マウントされず、
  // 読み終わった ref のままで何も起きなかった——つまり新着写真は
  // タップしても開けず、通知からも開けなかった（唯一の閲覧手段なのに）。
  // useSearchParams は遷移のたびに更新されるので、そちらを見る。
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
      // **URL から ?photo= が消えたら閉じる。**
      //
      // 通知から `/?photo=<id>` を開いた場合だけは本物の履歴が積まれる
      // （同じルートなので `<Link>` が push する）。そこで戻るを押すと
      // URL は `/` に戻るのに、ここが**何もしていなかった**のでモーダルは
      // 開いたまま——画面とアドレスバーが食い違い、利用者には
      // 「戻るを押したのに何も起きなかった」と見える。もう一度押すと
      // モーダルを開いたままページを離れる。
      //
      // **自分で消した場合と区別しなくてよいのは、下で待ち id を立てて
      // いるから。** 開けなかった `?photo=` は必ず `setPendingPhoto` に
      // 預けるので、同期がそれを落とすことは無い。ここに null が来るのは
      // 「開いていない」か「外から消された」ときだけ。
      //
      // 🔴 **閉じるのは、値から null に変わったときだけ**（2026-12-02 判断）。この効果は一覧・絞り込み・
      // 読み込みの状態が変わるたびにも走る。格子からその場で開いた直後は ?photo= の値がまだ届いていない
      // （`SearchParamWatcher` は描いたあとに知らせる）ので、そのあいだに走ると開いたばかりの窓を閉じていた
      // （静的な頁の無い写真を開くと窓がすぐ閉じる。本番でも再現）
      if (prevPhotoParam) close();
      return;
    }
    if (photoParam === dismissedRef.current || photoParam === openedRef.current) return;

    // **預けるのは「開けなかった」と決まってから。**
    // 試す前に預けると、開いたあとで同じ効果がもう一度走ったときに
    // （`photoParam` はまだ古い値のまま）**閉じた直後に預け直して**しまい、
    // 同期が `?photo=` を書き戻す＝閉じてもURLに残る。
    /**
     * **取りに行って駄目で、しかも開けないときだけ伝える。**
     *
     * 一覧が取れなくても、手元のスナップショット（`app/data/photos.json`）に
     * ある写真は開ける——本番の30枚、つまり共有リンクの大多数がそれ。
     * 判定を `openById` より前に置いたら、**開いている写真の上に
     * 「読み込めませんでした」を出し、`?photo=` を URL から消して**いた
     * （レビューが実測。しかも `notFoundRef` に書くので、そのセッションの
     * 以後の `?photo=` 遷移が全部拒否される）。開けるかどうかを先に見る。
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

    // **開けなかったことを伝える。**
    //
    // 消された写真の共有リンクを踏むと、404 → `/?photo=<id>` に振り替わり、
    // ここで `openById` が false を返す。今までは**何もしなかった**ので、
    // `?photo=` だけが静かに外れて普通のギャラリーが出る——踏んだ人には
    // 「リンクが壊れている」ではなく「トップに飛ばされた」と見える。
    //
    // **一覧に無い＝存在しない、ではない**ので、そこは分けて見る。
    // `openById` が探すのは**絞り込んだあと**の一覧なので、フィルターで
    // 外れているだけの写真まで「見つかりません」と言ってはいけない。
    //
    // **ただし黙って何もしないのもやめる。** 以前はここで「絞り込みを
    // 勝手に外す方が驚く」として黙っていたが、実際に起きていたのは
    // **通知をタップしても本当に何も起きない**（モーダルも出ず、理由も
    // 出ず、押し直しても同じ）だった。`?photo=<id>` は写真を名指しして
    // いる——通知・共有リンク・戻るでしか来ない——ので、その1枚を開く
    // 方に倒す。ビルド後の新着写真はこのモーダルが唯一の閲覧手段。
    //
    // 外すのは**絞り込みだけ**（並び順は触らない）。外したことはトースト
    // で伝える——画面の見え方が変わる理由が見えないと、次に困る。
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
    setPendingPhoto(null);   // 無いと分かったので、死んだ ?photo= を URL に残さない
    showToast(locale === "en" ? "That photo is no longer available." : "その写真は見つかりませんでした。", "error");
  }, [photoParam, filteredPhotos, openById, PHOTOS, photosLoaded, photosFailed, showToast, locale, close, setPendingPhoto, setFilters, filters]);

  // **短縮リンクを `?photo=` に置き換える。** 一覧（ビルド時の控え → API の一覧）に
  // 1枚だけ当たればその写真へ。まだ一覧が届いていなければ待つ（ビルド後の新着写真は
  // API の一覧にしか無い）。届いても当たらない・2枚当たるときは、8文字のまま `?photo=` に
  // 渡して上の経路に「見つかりません」を言わせる（黙ってトップを出さない）。形の違う値は触らない
  //
  // - **値は ref に覚える。** 待っている間に `useGallery` が絞り込みから URL を書き戻すと
  //   `p` が落ちる（あちらは Next に知らせない書き方なので今は届かないが、それに頼らない）
  // - **取れなかったときは書かない。** 8文字を `?photo=` に固めると、回線が戻って一覧が
  //   届いても完全な id に一致せず、二度と開けなかった。一度だけ知らせて待ち、取り直しを待つ
  // - **`history.replaceState` の state は null で渡す。** Next はこの差し替えを、state に
  //   `__NA` も `_N` も無いときだけ拾って `useSearchParams` を更新する
  //   （`next/dist/client/components/app-router.js`）。このリポジトリの他の書き戻しの作法
  //   （`withNextHistoryState`）に揃えると Next に届かず、`?photo=` の監視が動かない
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

  // タグの**字面と並び**は全写真で決める（絞り込みでは動かさない）。
  //
  // 代表表記は「いちばん多く使われている表記、同数なら文字列の小さい方」。
  // これを絞り込み後の集合で決めると、**検索1文字ごとにチップの字面が
  // 入れ替わる**（`Fuji` ⇄ `fuji`）。`e731478` で「写真が1枚増えるだけで
  // 入れ替わる」を潰したのと同じ性質なので、母集団は全体に固定する。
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

  // 件数バッジは**いま出ている結果の中**で数える。
  //
  // 全写真で数えていた頃は、カテゴリや検索語、「フォロー中」で絞っている
  // 最中でも全体の枚数を出していた——チップが「fuji 3」なのに押すと
  // 「結果: 1 件」。バッジは「そのタグを足したらこうなる」を出すのが素直。
  // 結果に無いタグはそもそも載らない（押しても0件のチップを並べない）。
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
    // 結果に無いタグは `tagCounts` に載らない（結果の中だけを数えるので、
    // 載っているものは必ず1枚以上）。押しても0件のチップは並ばない。
    //
    // **並び順は全体の枚数で決める。** 絞り込み後の数で並べ替えると、
    // 検索1文字ごとにチップが入れ替わって**押そうとした位置がずれる**。
    // 顔ぶれは結果に応じて減るが、残ったものの前後関係は変わらない。
    const totalOf = (label: string) => {
      const g = tagLabels.get(tagKey(label));
      return g ? g.total : (tagCounts[label] ?? 0);
    };
    const popular = Object.keys(tagCounts)
      .sort((a, b) => (totalOf(b) - totalOf(a)) || a.localeCompare(b))
      .slice(0, POPULAR_TAG_LIMIT);
    // 選択中のタグは上位に無くても必ず出す（消えると解除できなくなるため）。
    //
    // **突き合わせはスラッグで。** 完全一致で見ていた頃は、`?tags=<スラッグ>`
    // で来たとき（集約ページの404救済）に**同じタグのチップが2つ**並んで
    // いた——生のタグ（未選択・件数つき）と、スラッグ（選択済み・件数0）。
    // 大文字違い（`Fuji` と `fuji`）でも同じことが起きる。
    const popularKeys = new Set(popular.map(tagKey));
    const extra = filters.selectedTags.filter((t) => !popularKeys.has(tagKey(t)));
    return [...popular, ...extra];
  }, [tagCounts, tagLabels, filters.selectedTags]);

  // **写真から作り直さない。** `categories` は `PHOTOS` の全カテゴリを
  // 重複除去したものなので、そこを埋めれば足りる（写真からもう一周する
  // ループを置いていたが、**1件も足せない死にコード**だった——中身を
  // `throw` に変えても GalleryPageClient 系9ファイル62件が全部緑）。
  // 名前の決め方は `categoryLabel` 1つ（`/favorites` と同じ）。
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

  /**
   * 見出しは面ごとに別の文。
   *
   * **以前はどちらも `site.title`（「みんなの旅の写真」）だった。**
   * `/search` は `noindex` なので検索への影響は無いが、別の画面が
   * 同じ見出しを名乗ると、見出しで行き来する人には区別が付かない。
   * 一言（`subtitle`）はサイトの看板なのでトップにだけ置く。
   */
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
    ? <OfflineBand testId={isSearch ? "search-offline" : "home-offline"} className={isSearch ? "-mt-3 mb-4 lg:-mt-8 lg:mb-8" : "mt-4 mb-4 lg:mb-0"} what={loc === "en" ? "photos" : "写真を"} locale={loc} onRetry={retryPhotos} />
    : null;

  /** 語は残し、対象、カテゴリ、タグだけを戻す。`scope` も戻す（URL から来た `?scope=following` を、探すではここでしか外せない） */
  const clearNarrowing = () => { setSearchScope("all"); setFilters({ category: "all", selectedTags: [], scope: "all" }); };
  const clearAll = () => { setSearchScope("all"); setFilters({ category: "all", selectedTags: [], query: "", sort: "new", scope: "all" }); };
  /** 上の観光スポットの区画へ送り、見出しへ焦点を渡す（読み上げとキーボードもそこから続く） */
  const showSpotResults = () => {
    const h = document.getElementById(SPOT_RESULTS_ID);
    if (!h) return;
    h.tabIndex = -1;
    h.focus({ preventScroll: true });
    h.scrollIntoView({ block: "center", behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  };
  const hasQuery = filters.query.trim() !== "";
  const spotsShown = !!spotQuery && (spotHitCount > 0 || spotIndex.failed || spotIndex.pending);
  /** 写真の区画ごと、空か失敗の形に替えるか（観光スポットの側に何か出ているときは、区画を残して文で言う） */
  const photosEmptyNow = isSearch && scopedPhotos.length === 0 && (PHOTOS.length === 0 || !spotsShown);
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
  ) : (
    // 押すと何が外れるかを、ボタンの字で言い分ける
    <EmptyState icon={MagnifyingGlassIcon} title={en ? "No matching photos" : "条件に合う写真がありません"} headingLevel={2}
                message={hasQuery && narrowedBeyondQuery ? (en ? "Try a shorter word or clear some filters." : "言葉を短くするか、絞り込みを外すと、\n見つかることがあります。")
                  : hasQuery ? (en ? "Try a shorter word." : "言葉を短くすると、見つかることがあります。")
                  : (en ? "Try clearing the filters." : "絞り込みを外すと、見つかることがあります。")}
                action={hasQuery && narrowedBeyondQuery ? { label: en ? "Clear search and filters" : "言葉と絞り込みを外す", onClick: clearAll }
                  : hasQuery ? { label: en ? "Clear search" : "検索を消す", onClick: () => setFilters({ query: "" }) }
                  : { label: en ? "Clear filters" : "絞り込みを外す", onClick: clearNarrowing }}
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
      <div className="flex flex-col gap-4 lg:grid lg:grid-cols-[288px_minmax(0,1fr)] lg:gap-12 lg:items-start">
      {headingBlock}
      <FilterBar
        categories={categories}
        tags={tags}
        values={filters}
        onChange={setFilters}
        locale={locale}
        categoryDisplayMap={categoryDisplayMap}
        tagCounts={tagCounts}
        // カテゴリは対象が何でも出す（「タグ」「撮影地」で消すと、選んだカテゴリが見えないまま効く）
        showCategories={!searchDiscovering}
        // タグは「撮影地」では出さない。撮影地へ切り替えるときに選んだタグを外す（下の onClick）
        showTags={!searchDiscovering && searchScope !== "places"}
        scopeRow={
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
                        }} data-scope={sc.key}
                        className={`${cls} ${on ? CHIP_ON : CHIP_OFF}`} style={{ ...CHIP_SIZE, touchAction: "manipulation" }}>
                  {label}
                </button>
              );
            })}
          </ChipRow>
        }
      />
      </div>
      {!searchDiscovering && <div aria-hidden="true" className="max-lg:hidden mt-6 border-b border-line" />}

      {(searchScope === "all" || searchScope === "places") && (
        <SpotSearchResults query={filters.query} locale={locale} index={spotIndex} hasPhotos={scopedPhotos.length > 0} />
      )}

      {/* 何も探していない間だけ。**絞り込みに連動させない**（「いま何があるか」を出す面） */}
      {searchDiscovering && (
        <DiscoverSections photos={PHOTOS} locale={locale} categoryDisplayMap={categoryDisplayMap} onOpenPhoto={openById}
                          quiz={<QuizCard locale={loc} />} />
      )}

      {photosEmptyNow ? emptyPhotos : (
        <section aria-labelledby="search-photos" className={searchDiscovering ? "mt-10 lg:mt-16" : spotsShown ? `${spotHitCount > 0 && scopedPhotos.length > 0 ? "mt-10" : "mt-6"} lg:mt-16` : "mt-5 lg:mt-12"}>
          {/* 0枚のときは数と並べ替えを出さない。並べ替えの置き場は残す（`FilterBar` が `#search-sort-slot` へ描く） */}
          <SectionHead id="search-photos" testId="search-results-head" className="mb-3" eyebrow={loc === "en" ? "Photos" : "写真"} title={loc === "en" ? "Everyone's photos" : "みんなの写真"}
                       count={scopedPhotos.length === 0 ? undefined : loc === "en" ? `${scopedPhotos.length} photo${scopedPhotos.length === 1 ? "" : "s"}` : `${scopedPhotos.length}枚`}
                       action={<div id="search-sort-slot" className={`relative flex-none items-center min-h-[44px] ${scopedPhotos.length === 0 ? "hidden" : "flex"}`} />} />
          {scopedPhotos.length > 0 ? (
            <GalleryGrid
              sizes={GRID_SIZES_SEARCH}
              columnsClassName={GRID_COLUMNS_SEARCH}
              photos={scopedPhotos}
              locale={locale}
              categoryDisplayMap={categoryDisplayMap}
              onOpenPhoto={openById}
              // 何も探していない間は写真がずっと下なので、先に読まない
              priorityCount={searchDiscovering ? 0 : 4}
              searchTiles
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
