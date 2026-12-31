"use client";

import React from "react";
import { BookmarkIcon, HeartIcon } from "@heroicons/react/24/outline";
import { useFavorites } from "../../lib/hooks/useFavorites";
import { useAuth } from "../auth/context";
import { useMyServerLikes } from "../../lib/hooks/useMyServerLikes";
import { usePhotos } from "../../lib/hooks/usePhotos";
import { useLoosePhotos } from "../../lib/hooks/useLoosePhotos";
import { comparePosted } from "../../lib/utils/photoOrder";
import PhotoShelf from "../components/PhotoShelf";
import { EmptyState } from "../components/StateViews";
import { ROUTES } from "../../lib/routes";
import { signInAskActions } from "../../lib/auth/signupBenefits";
import { useLocale } from "../i18n/context";

/** いいねした写真（/favorites）。並びと形は保存した写真（`/saves`）と同じ部品（`PhotoShelf`） */
export default function FavoritesPage() {
    const { locale } = useLocale();
    const { favorites } = useFavorites();
    // 写真の一覧の状態も見る。いいねの一覧が持っているのは ID だけなので、写真が届いていないと
    // いいねが10件あっても0件に見える（`SavedPhotosContent` と同じ）
    const { photos: allPhotos, loaded: photosLoaded, failed: photosFailed, retry: retryPhotos } = usePhotos();
    const { isAuthenticated, loading: authLoading } = useAuth();
    // **サーバーにも聞く。** 端末の控え（localStorage）だけを見ていたので、
    // スマホで押したいいねを PC で開くと0件だった（同じ写真のページは
    // マーカーを見るので「いいね済み」と出る＝同じアカウントで食い違う）
    const serverLikes = useMyServerLikes(isAuthenticated, authLoading);
    /** まだ答えが出そろっていない（いいねの一覧、写真の一覧のどちらか待ち） */
    const pending = serverLikes.pending || (!photosLoaded && !photosFailed);
    /** 聞きに行って失敗した。**0件と混ぜない** */
    const failed = serverLikes.failed || photosFailed;
    /** 「もう一度」。読めなかった方を読み直す */
    const retry = () => {
        if (serverLikes.failed) serverLikes.retry();
        if (photosFailed) retryPhotos();
    };

    // いいねした写真。**サーバーと端末の和**——サーバーは別の端末のぶんを、
    // 端末は一覧の書き込みが落ちた回（ログイン中に押したが一覧に入らなかった分）を拾う。
    // 2026-11-09: **端末の控えを足すのはログイン済みだけ。** 未ログインのいいねは端末に溜めなくなった
    // （サーバーに届かない・件数にも通知にも入らない）ので、以前に端末へ残った分を「いいねした写真」と
    // 出さない（`useLocalFavoritesShown` と同じ判断。判定中も出さない）
    const showLocal = !authLoading && isAuthenticated;
    const likedIds = React.useMemo(
        () => new Set<string>([...(showLocal ? favorites : []), ...serverLikes.photoIds]), [favorites, showLocal, serverLikes.photoIds]);
    // いいねした日常の写真は一覧に無いので、1枚ずつ読む
    const loose = useLoosePhotos(React.useMemo(() => {
        if (!photosLoaded || serverLikes.pending) return null;
        const listed = new Set(allPhotos.map((p) => p.id));
        return serverLikes.photoIds.filter((id) => !listed.has(id));
    }, [photosLoaded, serverLikes.pending, serverLikes.photoIds, allPhotos]));
    const favoritePhotos = React.useMemo(() => {
        const listed = allPhotos.filter((p) => likedIds.has(p.id));
        return loose.found.size === 0 ? listed : [...listed, ...loose.found.values()].sort(comparePosted);
    }, [likedIds, allPhotos, loose.found]);

    const en = locale === "en";
    return (
        <PhotoShelf
            testId="favorites"
            photos={favoritePhotos} pending={authLoading || pending || loose.pending} failed={failed} retry={retry}
            signedOut={!authLoading && !isAuthenticated}
            locale={locale}
            title={en ? "Liked Photos" : "いいねした写真"}
            listLabel={en ? "Your liked photos" : "いいねした写真の一覧"}
            description={en
                ? "Photos you liked. The photographer is told about your like."
                : <><span className="inline-block">写真を開いて「いいねする」を押した写真です。</span><br className="lg:hidden" /><span className="inline-block">いいねは、撮った人に届きます。</span></>}
            other={{ href: ROUTES.SAVES, label: en ? "See saved photos" : "保存した写真を見る", icon: BookmarkIcon }}
            guest={
                <EmptyState
                    className="px-2!"
                    testId="favorites-guest"
                    icon={HeartIcon}
                    title={en ? "Sign up to see the photos you like" : "登録すると、\nいいねした写真が並びます"}
                    message={en
                        ? "Open a photo and tap Like to keep it here.\nThe photographer is told about your like.\nYou'll come back here after signing up or logging in."
                        : "写真を開いて「いいねする」を押すと、\nここに並びます。\nいいねは、撮った人に届きます。\n登録やログインの後は、この画面に戻ります。"}
                    {...signInAskActions(locale, ROUTES.FAVORITES, "like")}
                />
            }
            empty={
                <EmptyState
                    className="px-2!"
                    icon={HeartIcon}
                    title={en ? "No liked photos yet" : "まだいいねした写真がありません"}
                    message={en
                        ? "Open a photo and tap Like to keep it here.\nThe photographer is told about your like."
                        : "写真を開いて「いいねする」を押すと、\nここに並びます。\nいいねは、撮った人に届きます。"}
                    action={{ label: en ? "Browse photos" : "写真を見に行く", href: ROUTES.HOME }}
                />
            }
            error={{
                title: en ? "Couldn't load your liked photos" : "いいねした写真を\n読み込めませんでした",
                safe: en ? "Your likes haven't been removed." : "いいねした写真が消えたわけではありません。",
            }}
        />
    );
}
