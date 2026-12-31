"use client";

import React from "react";
import { BookmarkIcon, HeartIcon } from "@heroicons/react/24/outline";
import { useAuth } from "../auth/context";
import { useMySaves } from "../../lib/hooks/useMySaves";
import { usePhotos } from "../../lib/hooks/usePhotos";
import { useLoosePhotos } from "../../lib/hooks/useLoosePhotos";
import PhotoShelf from "../components/PhotoShelf";
import SavedTabs from "../components/SavedTabs";
import { EmptyState } from "../components/StateViews";
import { useLocale } from "../i18n/context";
import { ROUTES } from "../../lib/routes";
import { signInAskActions } from "../../lib/auth/signupBenefits";

/**
 * 保存した写真（/saves）。**`/favorites`（いいねした写真）とは別のページ。**
 *
 * 並びと形は同じ部品（`PhotoShelf`）。見分けは、題（こちらは「保存」）と印（しおり／ハート）と、撮った人に知らされるかの一文で付ける。
 *
 * **端末の控え（localStorage）は混ぜない。** いいねは未ログインでも押せる
 * ので `useFavorites` との和を出しているが、保存はログインした人だけの
 * 機能で、真値はサーバーの `saves#<uid>` 1つ。
 */
export default function SavedPhotosContent() {
    const { locale } = useLocale();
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
    const listed = React.useMemo(() => new Map(allPhotos.map((p) => [p.id, p])), [allPhotos]);
    // 保存した日常の写真は一覧に無いので、1枚ずつ読む
    const loose = useLoosePhotos(React.useMemo(
        () => (photosLoaded ? saves.photoIds.filter((id) => !listed.has(id)) : null), [photosLoaded, saves.photoIds, listed]));
    const pending = saves.pending || (!photosLoaded && !photosFailed) || loose.pending;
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
    const savedPhotos = React.useMemo(() => saves.photoIds
        .map((id) => listed.get(id) ?? loose.found.get(id))
        .filter((p): p is NonNullable<typeof p> => !!p), [saves.photoIds, listed, loose.found]);

    return (
        <PhotoShelf
            testId="saves"
            photos={savedPhotos} pending={pending} failed={failed} retry={retry}
            // **未ログインには「まだありません」と言わない。** 0件なのではなく「まだ使えない」
            signedOut={!authLoading && !isAuthenticated}
            locale={locale}
            title={en ? "Saved" : "保存"} tabs={<SavedTabs current="photos" locale={locale} />}
            listLabel={en ? "Your saved photos" : "保存した写真の一覧"}
            description={en
                ? "Photos you saved, newest first. Only you can see them, and the photographer isn't notified."
                : <>
                    <span className="inline-block">写真を開いて「保存する」を押した写真が、</span><span className="inline-block">新しく保存した順に並びます。</span><br />
                    <span className="inline-block">あなただけに見え、</span><span className="inline-block">撮った人には知らされません。</span>
                </>}
            other={{ href: ROUTES.FAVORITES, label: en ? "See liked photos" : "いいねした写真を見る", icon: HeartIcon }}
            guest={
                <EmptyState
                    className="px-2!"
                    icon={BookmarkIcon}
                    title={en ? "Sign up to save photos" : "登録すると、写真を保存できます"}
                    message={en
                        ? "Open a photo and tap Save to keep it here.\nOnly you can see them.\nYou'll come back here after signing up or logging in."
                        : "写真を開いて「保存する」を押すと、ここに並びます。\n見られるのはあなただけです。\n登録やログインの後は、この画面に戻ります。"}
                    // **戻り先を持たせる。** 素の `/login` だと、見に来た棚に戻れない
                    {...signInAskActions(locale, ROUTES.SAVES)}
                />
            }
            empty={
                <EmptyState
                    className="px-2!"
                    icon={BookmarkIcon}
                    title={en ? "No saved photos yet" : "まだ保存した写真がありません"}
                    message={en
                        ? "Open a photo and tap Save to keep it here.\nOnly you can see them."
                        : "写真を開いて「保存する」を押すと、ここに並びます。\n見られるのはあなただけです。"}
                    action={{ label: en ? "Browse photos" : "写真を見に行く", href: ROUTES.HOME }}
                />
            }
            error={{
                title: en ? "Couldn't load your saved photos" : "保存した写真を\n読み込めませんでした",
                safe: en ? "Your saved photos haven't been removed." : "保存した写真が消えたわけではありません。",
            }}
        />
    );
}
