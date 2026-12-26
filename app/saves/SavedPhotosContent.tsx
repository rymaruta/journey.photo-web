"use client";

import React from "react";
import Link from "next/link";
import { useAuth } from "../auth/context";
import { useMySaves } from "../../lib/hooks/useMySaves";
import { useImagePreloader } from "../../lib/hooks/useImagePreloader";
import { usePhotos } from "../../lib/hooks/usePhotos";
import GalleryGrid from "../components/GalleryGrid";
import { EDITORIAL_HERO_SIZES, EDITORIAL_PAIR_SIZES } from "../components/gridSizes";
import ListPageHeader from "../components/ListPageHeader";
import { BookmarkIcon } from "@heroicons/react/24/outline";
import OfflineBand from "../components/OfflineBand";
import { EmptyState, ErrorState, LoadingState } from "../components/StateViews";
import { useLocale } from "../i18n/context";
import { photoCategoryMap } from "../../lib/utils/categoryMap";
import { ROUTES } from "../../lib/routes";
import { signInAskActions } from "../../lib/auth/signupBenefits";

/**
 * 保存した写真（/saves）。**`/favorites`（いいねした写真）とは別のページ。**
 *
 * 見分けが付くように、3つとも違えてある:
 *   - 題: 「保存した写真」／あちらは「いいねした写真」
 *   - 印: しおり（青）／あちらはハート（赤）
 *   - 説明: 「自分用の棚。投稿者には伝わりません」の1行を出す
 *
 * **端末の控え（localStorage）は混ぜない。** いいねは未ログインでも押せる
 * ので `useFavorites` との和を出しているが、保存はログインした人だけの
 * 機能で、真値はサーバーの `saves#<uid>` 1つ。
 */
export default function SavedPhotosContent({ embedded = false }: { embedded?: boolean } = {}) {
    const { locale, labels } = useLocale();
    const { preloadMultiple } = useImagePreloader();
    // **写真の一覧の状態も見る。** 棚が持っているのは ID だけで、中身は
    // こちらから引く——届いていなければ、保存が10件あっても0件に見える
    // （手元の断面はビルド時のもので、そのあと保存した写真は API の一覧に
    // しか無い）。`loaded` / `failed` を捨てると、それが「まだありません」に
    // 化ける
    const { photos: allPhotos, loaded: photosLoaded, failed: photosFailed, retry: retryPhotos } = usePhotos();
    const { isAuthenticated, loading: authLoading } = useAuth();
    const saves = useMySaves(isAuthenticated, authLoading);
    const en = locale === "en";

    /** まだ答えが出そろっていない（棚の一覧・写真の一覧のどちらか待ち） */
    const pending = saves.pending || (!photosLoaded && !photosFailed);
    /** 聞きに行って失敗した。**0件と混ぜない** */
    const failed = saves.failed || photosFailed;
    /** 「もう一度」。**読めなかった方を読み直す**（棚だけ読み直すと、写真の一覧の失敗は押しても直らない） */
    const retry = () => {
        if (saves.failed) saves.retry();
        if (photosFailed) retryPhotos();
    };

    // 保存した写真。**新しい順はサーバーの一覧が持っている**ので、
    // `allPhotos` の並びではなくそちらに合わせて並べ直す
    // （`filter` だけだと、棚の順番がギャラリーの並びに化ける）。
    const savedPhotos = React.useMemo(() => {
        const byId = new Map(allPhotos.map((p) => [p.id, p]));
        return saves.photoIds
            .map((id) => byId.get(id))
            .filter((p): p is NonNullable<typeof p> => !!p);
    }, [saves.photoIds, allPhotos]);

    React.useEffect(() => {
        if (savedPhotos.length > 0) {
            preloadMultiple(savedPhotos.slice(0, 10).map((p) => p.thumbSrc ?? p.src));
        }
    }, [savedPhotos, preloadMultiple]);

    // **鍵は写真が持っている値そのもの**（読む側 `GalleryGrid` が生の値で
    // 引き、落とし先を持たない）。理由は `lib/utils/categoryMap.ts` に
    const categoryDisplayMap = React.useMemo(
        () => photoCategoryMap(savedPhotos, labels.category.names ?? {}),
        [labels, savedPhotos],
    );

    const Root = embedded ? "section" : "main";
    const n = savedPhotos.length;
    /** iOS `MyPageView.savedArea` の一文（保存の札の下）。いいねとの違いをここで言う */
    const note = (
        <>
            {en
                ? "Photos you bookmarked. Only you can see them, and the photographer isn't notified (liked photos are "
                : "しおりで保存した写真。あなただけに見え、作者には届きません（いいねした写真は"}
            <Link
                href={ROUTES.FAVORITES}
                prefetch={false}
                className="underline underline-offset-4 hover:text-white/80 inline-flex items-center"
                style={{ minHeight: 44 }}
            >
                {en ? "under Liked Photos" : "メニューの「いいねした写真」"}
            </Link>
            {en ? ")." : "）"}
        </>
    );
    const loadingEl = <LoadingState kind="photos" locale={en ? "en" : "ja"} testId="saves-loading" />;
    return (
        <Root className={embedded ? "w-full text-white" : "p-4 sm:p-6 md:p-8 min-h-screen text-white bg-bg max-w-5xl mx-auto w-full"}>
            {/* 見出しの型は iOS の一覧の頁と同じ（眉 → 明朝の題 → 一行）。
                **マイページの札の中（embedded）では出さない**——札の名前「保存」がそのまま題で、
                同じ語の見出しが中にもう一度出ていた（2026-11-04 判断・棚卸し 11）。
                眉の件数は聞けたときだけ（「まだ」と「0件」を混ぜない） */}
            {!embedded && (
                <ListPageHeader
                    titleId="site-title"
                    eyebrow={pending || failed || n === 0 ? (en ? "SAVED" : "保存") : en ? `SAVED ${n}` : `保存 ${n}枚`}
                    title={en ? "Saved Photos" : "保存した写真"}
                    description={note}
                />
            )}

            {/* 取りに行って失敗した回は、黙って短い一覧を出さない */}
            {failed && n > 0 && (
                <OfflineBand className="mb-4" locale={en ? "en" : "ja"} what={en ? "all of your saved photos" : "保存した写真を"}
                             note={en ? "Some photos may be missing" : "出ていない写真があるかもしれません"} onRetry={retry} />
            )}

            {pending && n === 0 ? (
                loadingEl
            ) : failed && n === 0 ? (
                // **失敗を「まだありません」と言い換えない。** 失敗の形（何が起きたか → もう一度）だけを出す。
                // 控えを持たない設計なので、ここが普通の経路（`/favorites` は端末の控えがある）
                <div role="alert">
                    <ErrorState
                        title={en ? "Couldn't load your saved photos" : "保存した写真を\n読み込めませんでした"}
                        message={en
                            ? "Your saved photos haven't been removed.\nCheck your connection and try again."
                            : "保存した写真が消えたわけではありません。\n通信を確かめて、もう一度お試しください。"}
                        safe={en ? "Your saved photos haven't been removed." : "保存した写真が消えたわけではありません。"}
                        onRetry={retry}
                        locale={en ? "en" : "ja"}
                        testId="saves-error"
                    />
                </div>
            ) : n === 0 ? (
                // **未ログインには「まだありません」と言わない。** 保存はログインした人の機能なので、
                // 0件なのではなく「まだ使えない」
                !authLoading && !isAuthenticated ? (
                    <EmptyState
                        icon={BookmarkIcon}
                        title={en ? "Sign up to save photos" : "登録すると、写真を保存できます"}
                        message={en
                            ? "Open a photo and tap Save to keep it here.\nOnly you can see them.\nYou'll come back here after signing up or logging in."
                            : "写真を開いて「保存」を押すと、ここに並びます。\n見られるのはあなただけです。\n登録かログインが済むと、この画面に戻ってきます。"}
                        // **戻り先を持たせる。** 素の `/login` だと、見に来た棚に戻れない
                        // 新規登録も並べる（札 journey.photo-ios#630、2026-11-15 判断で新規登録が主）
                        {...signInAskActions(locale, ROUTES.SAVES)}
                    />
                ) : (
                    <EmptyState
                        icon={BookmarkIcon}
                        title={en ? "No saved photos yet" : "まだ保存した写真がありません"}
                        message={en
                            ? "Open a photo and tap the bookmark to keep it here.\nOnly you can see them."
                            : "写真を開いて、しおりの印を押すと、ここに並びます。\n見られるのはあなただけです。"}
                        action={{ label: en ? "Browse photos" : "写真を見に行く", href: ROUTES.HOME }}
                    />
                )
            ) : (
                // 先頭を大きな1枚に（他の一覧と同じ `editorial`）。埋め込みのときも同じ並び
                <GalleryGrid
                    sizes={EDITORIAL_PAIR_SIZES}
                    heroSizes={EDITORIAL_HERO_SIZES}
                    layout="editorial"
                    priorityCount={3}
                    photos={savedPhotos}
                    locale={locale}
                    categoryDisplayMap={categoryDisplayMap}
                />
            )}

            {/* 札の中は一文を格子の下に（iOS `savedArea` と同じ位置）。0件・読み込み中は出さない */}
            {embedded && n > 0 && (
                <p className="m-0 mt-3 text-text-3" style={{ fontSize: "12px", lineHeight: 1.6 }}>{note}</p>
            )}
        </Root>
    );
}
