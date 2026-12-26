"use client";

import React from "react";
import { tagKey } from "@/lib/utils/collections";
import { categoryChipMap } from "@/lib/utils/categoryMap";
import FilterBar from "./components/FilterBar";
import DiscoverSections from "./search/DiscoverSections";
import SpotSearchResults from "./search/SpotSearchResults";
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
import { MagnifyingGlassIcon, PhotoIcon } from "@heroicons/react/24/outline";
import { EmptyState } from "./components/StateViews";
import { QuizCard } from "./components/QuizCard";
import type { HomeSeasonal } from "../lib/data/spotTopics";
import type { HomePlaceCard } from "../lib/data/homePlaceTiles";
import type { HomeHeroData, HomeStats, HomeFirstSeats } from "../lib/data/homeHero";
import type { HeroSetting } from "@/lib/utils/homeHeroPhoto";
import { useMySaves } from "../lib/hooks/useMySaves";
import GuestHome from "./components/home/GuestHome";
import MemberHome, { MemberHomeSkeleton, type HomeTabKey } from "./components/home/MemberHome";
import { HIDE_WHEN_SIGNED_IN_ATTR, SHOW_WHEN_SIGNED_IN_ATTR, clearSignedInHint, markSignedInHintReady } from "../lib/utils/signedInHint";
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
   * 「銀山温泉」のように写真の無い語では、観光スポットが見つかっても下に大きな「条件に一致する写真がありません」と
   * 「フィルターをリセット」が出ていた。リセットは語も消すので、押すと見つかった観光スポットまで消えた。
   * 読み込みの間に「一致する写真がありません」だけが見え、あとから上に節が差し込まれて画面が跳ねてもいた。
   * 索引は節（`SpotSearchResults`）と同じ控え（`loadSpotSearchIndex`）を使う＝取りに行くのは1回
   */
  const spotQuery = surface !== "home" && (searchScope === "all" || searchScope === "places") ? filters.query.trim() : "";
  const { rows: spotRows, pending: spotsPending } = useSpotSearchIndex(spotQuery);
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
    if (photoParam === dismissedRef.current) return;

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
    if (openById(photoParam)) { dismissedRef.current = null; return; }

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
          : "絞り込みを解除して、この写真を開きました。", "info");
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
   * **同じものを二度作らない**——「さがす」の発見の節（`DiscoverSections`）を柱の形で出すだけ。
   * 2026-12-02（札 journey.photo-ios#796）: 案の柱には無いが残した。**トップから集約ページ（`/tag/*`・索引の頁）へ渡す
   * リンクはここだけ**（`lib/server/sitemap.ts`・`collectionIndexPath` の注記）で、ホームのリンクの数を減らさない（検索の入口）。
   * **架空の数字は出さない**（owner の指示書）。出るのはカテゴリ・撮影地・機材と、その実際の枚数だけ
   */
  const discoverRail = (
    <nav aria-label={locale === "en" ? "Browse photos" : "写真を探す"}>
      <DiscoverRail photos={PHOTOS} locale={locale} categoryDisplayMap={categoryDisplayMap} />
    </nav>
  );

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

  /**
   * **PC は両方 6xl に広げる**（指示書 4・11・17「スマホ画面をそのまま横に
   * 引き伸ばさない」／owner 2026-09-22「1280px 幅で左右に大きな余白が
   * 残る問題を解消する。ただし無理に画面幅いっぱいへ引き伸ばさない」）。
   *
   * **上限は 6xl**——写真ページ（`lg:max-w-6xl`）・集約ページと同じ箱。
   * 7xl にするとヘッダー（`max-w-5xl`）とロゴの左端が片側128px ずれる。
   * 狭い画面（< 1024px）は今までどおり `max-w-5xl`。
   */
  const loc = locale === "en" ? "en" : "ja";
  /** ホームをログインしている人の形で描くか（確かめ中と静的 HTML はログインの前の形＝検索から来た人に出す形） */
  const member = surface === "home" && !authLoading && isAuthenticated && !!userId;
  /**
   * 見出し（h1）と一言。**見出しは HTML に1つだけ**（検索から見える数は変えない）。
   * ログインの前は最上部に見せる（明朝 26・一言は副文の text-2）。ログインのあとは読み上げだけ
   * （上のバーとストーリーの輪が頭。案の模型どおり）。文言は変えない（一言だけ 2026-12-02 に「何ができるか」へ）
   */
  const headingBlock = (
    <div className={member ? "sr-only" : isSearch ? "sm:mb-4" : ""}>
      {/* 探すは明朝 32（アプリ v2 の探すの題・板 Search の h1）。トップは 26（画面の題・Title 1）、パソコンは 30 */}
      <h1 id="site-title" className={isSearch
          ? "font-serif font-bold m-0 mb-3 sm:mb-0 text-[32px] leading-[1.25]" /* 束 1: iOS の探すの題（`JPFont.photoTitle` 32） */
          : "font-serif font-bold m-0 text-[26px] leading-[1.25] sm:text-3xl"}>
        {heading}
      </h1>
      {!isSearch && renderSubtitle(labels.site?.subtitle)}
    </div>
  );
  /**
   * **ログインの前のホームに季節の写真があるとき**の見出し（写真の上に重ねる・デザインの板 頁27 の 27b）。
   * h1 の文は同じ（サイト名と h1 は owner が決める）で、小さく眉の位置に置く。大きく見せるのは一言（`site.tagline`・`<p>`）
   */
  const tagline = labels.site?.tagline ?? [];
  const subtitleText = Array.isArray(labels.site?.subtitle) ? labels.site!.subtitle.join(" ") : (labels.site?.subtitle ?? "");
  const heroHeading = (
    <div data-testid="home-hero-heading">
      <h1 id="site-title" className="font-serif font-bold m-0 text-white/85 text-[13px] leading-[1.4] tracking-[0.1em]">
        {heading}
      </h1>
      {tagline.length > 0 && (
        <p className="font-serif font-bold m-0 mt-2 text-white text-[30px] leading-[1.3] sm:text-[40px] lg:text-[46px]" data-testid="home-tagline">
          {tagline.map((line, i) => <React.Fragment key={i}>{i > 0 && <br />}{line}</React.Fragment>)}
        </p>
      )}
      {subtitleText && (
        <p id="site-subtitle" className="m-0 mt-2 text-white/85 text-sm leading-normal [word-break:auto-phrase]">{subtitleText}</p>
      )}
    </div>
  );
  /** 一覧が取れなかったときの帯（下には前に見た写真をそのまま出す・空のときは各面の「もう一度」） */
  const offlineBand = photosFailed && !photosLoaded && PHOTOS.length > 0
    ? <OfflineBand testId="home-offline" className="mb-4" what={loc === "en" ? "photos" : "写真を"} locale={loc} onRetry={retryPhotos} />
    : null;

  /**
   * **PC は 6xl に広げる**（指示書 4・11・17「スマホ画面をそのまま横に引き伸ばさない」／owner 2026-09-22
   * 「1280px 幅で左右に大きな余白が残る問題を解消する。ただし無理に画面幅いっぱいへ引き伸ばさない」）。
   * **上限は 6xl**——写真ページ（`lg:max-w-6xl`）・集約ページと同じ箱。狭い画面（< 1024px）は `max-w-5xl`。
   */
  return (
    <main className="p-4 sm:p-6 md:p-8 min-h-screen text-white bg-bg mx-auto w-full max-w-5xl lg:max-w-6xl">
      {surface !== "home" ? headingBlock : null}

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
                   discover={discoverRail} checking={authLoading} />
        </div>
        </>
      ) : surface === "home" ? (
        <>
          {headingBlock}
          <MemberHome locale={loc} userId={userId!} scope={filters.scope ?? "all"} onScope={onHomeScope}
                      recommended={filteredPhotos} allPhotos={PHOTOS} firstSeats={firstSeats} loaded={photosLoaded} failed={photosFailed} onRetry={retryPhotos}
                      placeCards={placeCards} seasonal={seasonalSpots} map={entryMap} firstPostIds={firstPostIds} offlineBand={offlineBand}
                      featured={hasFeatured && !narrowedNow && filters.scope === "featured" ? (
                        <FeaturedSections photos={PHOTOS} categoryNames={labels.category?.names ?? {}} locale={locale}
                                          categoryDisplayMap={categoryDisplayMap} onOpenPhoto={openById} />
                      ) : null} />
        </>
      ) : (
      /**
       * **「さがす」は電話と同じ 1 列の順**（2026-10-31 束 1 S1・S2・S9・W7・iOS の `SearchView`）:
       *
       *     検索欄 → 対象のチップ（すべて・写真・人・タグ・撮影地）
       *     ［何も探していない間］発見の面（撮影地・おすすめ・色・機材）
       *     ［探している間］カテゴリ・タグのチップ → 撮影スポットの結果
       *     結果の見出し（件数・右に並べ替え）→ 写真の札（縦 3:4・2 列〜）
       *
       * 以前は ≥1024px で左に絞り込みの柱を置いた 2 カラムで、カテゴリのチップが検索欄より上、
       * タグのチップがいつも出ていた。PC も同じ順を中央に（容器 72rem）——節の中の札が横に増えるだけ
       */
      <div data-testid="search-surface">
      <FilterBar
        categories={categories}
        tags={tags}
        values={filters}
        onChange={setFilters}
        className="mb-6"
        locale={locale}
        categoryDisplayMap={categoryDisplayMap}
        tagCounts={tagCounts}
        layout="search"
        // カテゴリは「人」以外で出す（iOS の `SearchView`: `showsPhotos`）。「人」は頁へのリンクなので選ばれた状態にならない。
        // 2026-10-31 束 1 の確かめの直し: 以前は「タグ」「撮影地」でカテゴリのチップを消し、選んだカテゴリが
        // 見えないまま効いていた（外す手立てが無かった）
        showCategories={!searchDiscovering}
        // タグは「撮影地」では出さない（iOS の `showsTagChips`）。撮影地へ切り替えるときに選んだタグを外す（下の onClick）
        showTags={!searchDiscovering && searchScope !== "places"}
        scopeRow={
          // 対象のチップ（iOS の `SearchScope`・C5 の形）。「人」は人を探す頁へ（Web は別の頁で同じことができる）
          <div role="group" aria-label={locale === "en" ? "Search in" : "探す対象"}
               className="flex gap-1.5 -mx-1 px-1 py-[5px] -my-[5px] overflow-x-auto no-scrollbar" data-testid="search-scope">
            {SEARCH_SCOPES.map((sc) => {
              const label = locale === "en" ? sc.en : sc.ja;
              const cls = `${CHIP_HIT} inline-flex items-center justify-center rounded-full text-[13px] transition-colors flex-shrink-0`;
              if (sc.key === "people") {
                // 打った語を人を探す頁へ運ぶ（あちらが `q` を読んで初めから探す）
                const q = filters.query.trim();
                return (
                  <Link key={sc.key} href={q ? `${ROUTES.USER_SEARCH}?q=${encodeURIComponent(q)}` : ROUTES.USER_SEARCH} prefetch={false}
                        className={`${cls} ${CHIP_OFF}`} style={{ ...CHIP_SIZE, touchAction: "manipulation" }} data-scope="people">
                    {label}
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
          </div>
        }
      />

      {/* **撮影スポットの結果**（語を打ったときだけ・当たりが無ければ何も出さない・対象が「すべて」「撮影地」のとき）。
          写真の結果とは別の節で、件数も混ぜない。写真が0枚でも撮影地ガイドへ案内する（2026-09-30 のレビュー） */}
      {(searchScope === "all" || searchScope === "places") && <SpotSearchResults query={filters.query} locale={locale} />}

      {/* 発見の面（何も探していない間だけ・iOS の `isDiscovering`）。**絞り込みに連動させない**——「いま何があるか」を出す面 */}
      {/* 今日の一問（2026-11-12・デザインの案 第10章: ホームの上の札は最大3枚・一問は「さがす」の先頭へ。iOS と同じ）。
          何も探していない間だけ（発見の面と同じ） */}
      {searchDiscovering && (
        <div className="mb-4" data-testid="search-quiz-row">
          <QuizCard locale={locale === "en" ? "en" : "ja"} />
        </div>
      )}
      {searchDiscovering && (
        <DiscoverSections photos={PHOTOS} locale={locale} categoryDisplayMap={categoryDisplayMap} onOpenPhoto={openById} />
      )}

      <>
        {/* 結果の見出し: 件数（13・text-2・等幅の数字）と、右に並べ替え（`FilterBar` が `#search-sort-slot` へ描く） */}
        <div className="flex items-center justify-between gap-3 mb-2" data-testid="search-results-head">
          <p className="m-0 text-text-2 tabular-nums" style={{ fontSize: "13px", lineHeight: "18px" }}>
            {/* 語で探しているときは「写真」と名乗る——上に撮影スポットの節が出るので、「結果: 0件」だとスポットまで0件に読める */}
            {filters.query.trim()
              ? (locale === "en" ? `Photos: ${scopedPhotos.length}` : `写真: ${scopedPhotos.length} 件`)
              : locale === "en"
                ? `${labels.gallery?.resultsCount ?? "Results"}: ${scopedPhotos.length}`
                : `${labels.gallery?.resultsCount ?? "結果"}: ${scopedPhotos.length} 件`}
          </p>
          <div id="search-sort-slot" className="relative min-h-[44px] flex items-center" />
        </div>

        {scopedPhotos.length === 0 && PHOTOS.length === 0 ? (
          // **絞り込んでいないのに「該当」と言わない。**（写真が1枚も無い環境）
          <EmptyState icon={PhotoIcon} title={locale === "en" ? "No photos yet" : "まだ写真がありません"}
                      message={locale === "en" ? "Photos will appear here once they're posted.\nYou can look for photo spots right now." : "写真が投稿されると、ここに並びます。\n観光スポットは、今すぐ探せます。"}
                      action={{ label: locale === "en" ? "Find photo spots" : "観光スポットを探す", href: ROUTES.SPOTS }} testId="gallery-empty" />
        ) : scopedPhotos.length === 0 && PHOTOS.length > 0 && spotQuery && spotsPending ? (
          // 観光スポットの索引を読んでいる間は「0件」と言わない（あとから上に節が出て跳ねない）
          null
        ) : scopedPhotos.length === 0 && PHOTOS.length > 0 && spotHitCount > 0 ? (
          // 観光スポットは見つかった: 大きな空の札は出さず、1行で次の一手を言う。語は消さない
          <div className="py-4" data-testid="gallery-no-photo-spot-hit">
            <p className="m-0 text-text-2" style={{ fontSize: "14px", lineHeight: "22px" }}>
              {locale === "en"
                ? `No photos of "${filters.query.trim()}" yet. The spot pages above have sample shots and the best seasons.`
                : `「${filters.query.trim()}」の写真は、まだ投稿がありません。上の観光スポットの頁で、写真と見頃を見られます。`}
            </p>
            {narrowedBeyondQuery && (
              <button type="button"
                      onClick={() => { setSearchScope("all"); setFilters({ category: "all", selectedTags: [], scope: "all" }); }}
                      className="mt-2 rounded-full px-4 text-white/80 ring-1 ring-line hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                      style={{ minHeight: "44px", fontSize: "13px", touchAction: "manipulation" }}>
                {locale === "en" ? "Clear filters" : "絞り込みを外す"}
              </button>
            )}
          </div>
        ) : scopedPhotos.length === 0 && PHOTOS.length > 0 ? (
          <EmptyState
            icon={MagnifyingGlassIcon}
            title={locale === "en" ? "No matching photos" : "条件に合う写真がありません"}
            message={locale === "en" ? "Try removing some filters." : "条件を減らすと、見つかりやすくなります。"}
            // `scope` も戻す。「さがす」にはタブが無いので、URL から来た `?scope=following`（一覧が空になる）をここでしか外せない
            action={{
              label: locale === "en" ? "Clear all filters" : "条件をすべて外す",
              onClick: () => { setSearchScope("all"); setFilters({ category: "all", selectedTags: [], query: "", sort: "new", scope: "all" }); },
            }}
            testId="gallery-no-match"
          />
        ) : (
          <GalleryGrid
            sizes={GRID_SIZES_SEARCH}
            columnsClassName={GRID_COLUMNS_SEARCH}
            photos={scopedPhotos}
            locale={locale}
            categoryDisplayMap={categoryDisplayMap}
            onOpenPhoto={openById}
            searchTiles
          />
        )}
      </>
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
