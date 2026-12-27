"use client";

import React from "react";
import Link from "next/link";
import { CheckIcon, PhotoIcon, UsersIcon } from "@heroicons/react/24/outline";
import { useAuth } from "../auth/context";
import { usePhotos } from "../../lib/hooks/usePhotos";
import { fetchFollowingSet, subscribeFollowingSet } from "../../lib/hooks/useFollow";
import { useMyServerLikes } from "../../lib/hooks/useMyServerLikes";
import { useSavedSpots, type SavedSpots } from "../../lib/hooks/useSavedSpots";
import { timelinePhotos } from "../../lib/utils/timeline";
import { firstPostPhotoIds, recommendedOrder, suggestedPeople } from "../../lib/utils/homeFeed";
import { ROUTES } from "../../lib/routes";
import HomeMosaic from "./HomeMosaic";
import FeedPost from "./home/FeedPost";
import FeedSkeleton from "./home/FeedSkeleton";
import SavedSpotsShelf, { useSavedSpotCards } from "./home/SavedSpotsShelf";
import SectionHead from "./SectionHead";
import { FollowAction } from "./FollowButton";
import { EmptyState, ErrorState } from "./StateViews";
import type { Photo } from "@/lib/data/photos";

type Props = {
    locale: string;
    /** 行きたい場所（並べる側が1回だけ引いたもの・`MemberHome` が PC の柱と分け合う）。無ければここで引く */
    spots?: SavedSpots;
};

/** 一度に描く投稿の数（それより多ければ「さらに表示」） */
export const FEED_PAGE = 20;
/** フォロー中の写真がこれより少なければ「ここまで」のあとに、おすすめの写真を続ける */
export const FEED_FEW = 5;
/** 「さらに表示」で広げた数の覚え（タブを閉じれば消える） */
export const FEED_SHOWN_KEY = "jp-home-following-shown";
function readShown(): number {
    try {
        const v = Number(window.sessionStorage.getItem(FEED_SHOWN_KEY));
        return Number.isFinite(v) && v > FEED_PAGE ? Math.floor(v) : FEED_PAGE;
    } catch { return FEED_PAGE; }
}
function writeShown(n: number): void {
    try { window.sessionStorage.setItem(FEED_SHOWN_KEY, String(n)); } catch { /* 書けなければ覚えない */ }
}
/** 「ここまで」のあとに続けるおすすめの写真の数 */
const FEED_MORE_RECOMMENDED = 3;

/**
 * **フォロー中**（ログインしている人のホームの既定のタブ・インスタのホームに当たる）。
 *
 * 2026-12-02（札 journey.photo-ios#796・owner「ホームの案いいね！」）: 写真を1枚ずつ大きく並べ、
 * **写真を開かずに**いいね、コメント、送る（リンク）、行きたい（真鍮の旗）を押せる形にした（`FeedPost`）。
 * 以前は新着と同じ写真の並び（`HomeMosaic`）で、返事をするには写真を開く必要があった（押す回数 3 → 1）。
 *
 * - **ログインしている人だけが見る**（`MemberHome`）。前はログインしていない人にも「ログインすると見られます」の案内と
 *   その数え方（`login_prompt` の `following_tab`）を持っていたが、ログインの前のホームにタブが無くなったので消した
 * - 中身の決め方は前と同じ（`lib/utils/timeline.ts`・フォローの一覧は `fetchFollowingSet`）
 * - **いいね済みかは `GET /user/likes` を1回だけ**（`useMyServerLikes`）。写真ごとに聞きに行かない
 * - 行きたい場所も1回だけ引いて（`useSavedSpots`）、旗と棚に配る。**1枚目の写真の下に行きたい場所の棚**（0件なら出さない）
 *
 * 状態（案の「困ったときの形」）:
 *   読み込み中 … 投稿の形の骨組み（撮った人の行・写真 4:3・2行）。高さを先に取り、中身が来ても位置が飛ばない
 *   失敗       … 三角・一文・「もう一度」
 *   フォローが0人 … 「まだ誰もフォローしていません」とおすすめの人（フォロー）、その下におすすめの写真（空にしない）
 *   新着が少ない … 「フォロー中の新しい写真は、ここまでです」と伝え、おすすめの写真へ続ける
 */
export default function TimelineFeed({ locale, spots: spotsProp }: Props) {
    const { isAuthenticated, userId, loading: authLoading } = useAuth();
    const { photos, loaded: photosLoaded, failed: photosFailed, retry: retryPhotos } = usePhotos();
    const firstPostIds = React.useMemo(() => firstPostPhotoIds(photos), [photos]);
    // `null` ＝ まだ分からない。**「0人」と混ぜない**（取得中に「まだ誰もフォローしていません」を出すと、フォローが効いていないように見える）
    const [following, setFollowing] = React.useState<Set<string> | null>(null);
    const [followingError, setFollowingError] = React.useState(false);
    const [reloadKey, setReloadKey] = React.useState(0);
    // 「さらに表示」で広げた数は、写真を開いて戻ったとき・頁を移って戻ったときにも残す（このタブの間だけ・`sessionStorage`）
    const [shown, setShownState] = React.useState(readShown);
    const setShown = React.useCallback((next: (n: number) => number) => {
        setShownState((n) => { const v = next(n); writeShown(v); return v; });
    }, []);
    const likes = useMyServerLikes(isAuthenticated, authLoading);
    // 渡されたときは自分では引かない（未ログインとして呼ぶと、聞きに行かずに空を返す）
    const ownSpots = useSavedSpots(isAuthenticated && !spotsProp, authLoading);
    const spots = spotsProp ?? ownSpots;

    React.useEffect(() => {
        if (authLoading) return;
        if (!isAuthenticated) {
            // ログアウトしたら前の人の集合を持ち越さない
            setFollowing(null);
            setFollowingError(false);
            return;
        }
        let aborted = false;
        setFollowingError(false);
        setFollowing(null);
        fetchFollowingSet()
            .then((set) => { if (!aborted) setFollowing(new Set(set)); })
            .catch(() => { if (!aborted) setFollowingError(true); });
        return () => { aborted = true; };
    }, [authLoading, isAuthenticated, reloadKey]);

    // フォロー・解除・ブロックで共有の一覧が変わったら取り直す（結果をコピーして持つので、購読しないと伝わらない）
    React.useEffect(() => subscribeFollowingSet(() => setReloadKey((k) => k + 1)), []);

    const items = React.useMemo(() => (following ? timelinePhotos(photos, following) : []), [photos, following]);
    /** 自分とフォロー中の人を除いた人たち（おすすめの写真と、おすすめの人の母集団） */
    const notFollowed = React.useMemo(() => new Set([...(following ?? []), ...(userId ? [userId] : [])]), [following, userId]);
    const recommended = React.useMemo(
        () => (following ? recommendedOrder(photos.filter((p) => p.published !== false && !(p.userId && notFollowed.has(p.userId)))) : []),
        [photos, following, notFollowed],
    );
    const likedSet = React.useMemo(() => (likes.pending || likes.failed ? null : new Set(likes.photoIds)), [likes.pending, likes.failed, likes.photoIds]);
    const shelfCards = useSavedSpotCards(spots.pending || spots.failed ? EMPTY : spots.slugs, photos, locale === "en" ? "en" : "ja");

    const isJa = locale !== "en";
    const loc = isJa ? "ja" : "en";
    const post = (p: Photo, i: number) => (
        <FeedPost key={p.id} photo={p} locale={loc} likedKnown={likedSet ? likedSet.has(p.id) : null} spots={spots} priority={i === 0} />
    );

    if (authLoading) return <FeedSkeleton locale={loc} />;
    // ログインしていない人のホームにこのタブは無い（`GuestHome`）。ログアウトした瞬間は何も描かない
    if (!isAuthenticated) return null;
    if (followingError) {
        return (
            <ErrorState locale={loc}
                title={isJa ? "フォロー中の人を\n読み込めませんでした" : "Couldn't load the people you follow"}
                safe={isJa ? "「おすすめ」の写真は、そのまま見られます。" : "Photos under For you are still there."}
                onRetry={() => setReloadKey((k) => k + 1)} />
        );
    }
    if (following === null) return <FeedSkeleton locale={loc} />;

    // **0人の答えは確定しているので、写真を待たない**（待つと0人の人にだけ骨組みが出続ける）
    if (following.size === 0) {
        return (
            <div data-testid="following-zero">
                <div className="flex flex-col items-center text-center gap-2 px-6 pt-8 pb-7">
                    <UsersIcon aria-hidden="true" className="text-text-2" style={{ width: 32, height: 32, strokeWidth: 1.5 }} />
                    <h2 className="m-0 font-serif font-bold text-white" style={{ fontSize: "20px", lineHeight: "26px" }}>
                        {isJa ? "まだ誰もフォローしていません" : "You're not following anyone yet"}
                    </h2>
                    <p className="m-0 text-text-2" style={{ fontSize: "13px", lineHeight: "20px" }}>
                        {isJa ? <>フォローした人の新しい写真が、ここに届きます。<br />気になる人を、1人フォローしてみましょう。</>
                            : <>New photos from people you follow will show up here.<br />Try following someone you like.</>}
                    </p>
                </div>
                <SuggestedPeople photos={photos} exclude={notFollowed} locale={loc} />
                {recommended.length > 0 && (
                    <section aria-labelledby="following-zero-recommended" className="mt-10">
                        <div className="px-4 sm:px-0"><SectionHead className="mb-4" id="following-zero-recommended" eyebrow={isJa ? "おすすめ" : "For you"} title={isJa ? "おすすめの写真" : "Photos for you"} /></div>
                        <div className="mx-4 sm:mx-0"><HomeMosaic layout="column" photos={recommended.slice(0, 5)} locale={loc} priorityCount={0} firstPostIds={firstPostIds} /></div>
                    </section>
                )}
            </div>
        );
    }
    if (items.length === 0) {
        // 一覧が届く前は「まだありません」と言い切らない（`photos` の初期値はビルド時のスナップショット）
        if (!photosLoaded && !photosFailed) return <FeedSkeleton locale={loc} />;
        if (!photosLoaded && photosFailed) {
            return <ErrorState locale={loc}
                title={isJa ? "フォロー中の人の写真を\n読み込めませんでした" : "Couldn't load photos from people you follow"}
                safe={isJa ? "「おすすめ」の写真は、そのまま見られます。" : "Photos under For you are still there."}
                onRetry={retryPhotos} />;
        }
        return (
            <EmptyState icon={PhotoIcon} testId="following-empty"
                title={isJa ? "フォロー中の人の写真は\nまだありません" : "No photos from people you follow yet"}
                message={isJa ? "フォロー中の人が写真を投稿すると、ここに並びます。\nほかの人の写真も探してみましょう。" : "New photos from people you follow will appear here.\nIn the meantime, look for more photos."}
                action={{ label: isJa ? "写真や人を探す" : "Find photos and people", href: ROUTES.SEARCH }} />
        );
    }

    const visible = items.slice(0, shown);
    const few = items.length < FEED_FEW;
    return (
        <div className="flex flex-col gap-3" data-testid="following-feed">
            {visible.map((p, i) => (
                <React.Fragment key={p.id}>
                    {post(p, i)}
                    {/* 1枚目の写真の下に、行きたい場所の棚（0件なら出さない） */}
                    {i === 0 && <SavedSpotsShelf cards={shelfCards} locale={loc} />}
                </React.Fragment>
            ))}
            {items.length > shown && (
                <div className="flex justify-center py-4">
                    <button type="button" onClick={() => setShown((n) => n + FEED_PAGE)} data-testid="feed-more"
                            className="inline-flex items-center justify-center rounded-full border border-line-strong text-white px-5 font-semibold focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
                            style={{ minHeight: 44, fontSize: "15px", touchAction: "manipulation" }}>
                        {isJa ? "さらに表示" : "Show more"}
                    </button>
                </div>
            )}
            {few && (
                <>
                    <div className="flex flex-col items-center text-center gap-1 px-4 pt-8 pb-2" data-testid="feed-end">
                        <CheckIcon aria-hidden="true" className="text-accent" style={{ width: 24, height: 24 }} />
                        <p className="m-0 mt-1 font-semibold text-white" style={{ fontSize: "15px", lineHeight: "22px" }}>
                            {isJa ? "フォロー中の新しい写真は、ここまでです" : "You're all caught up"}
                        </p>
                        <p className="m-0 text-text-2" style={{ fontSize: "13px", lineHeight: "18px" }}>
                            {isJa ? "この先は、おすすめの写真です" : "Here are photos picked for you"}
                        </p>
                    </div>
                    {recommended.length > 0 && (
                        <section aria-labelledby="feed-more-recommended" className="mt-6 flex flex-col gap-3" data-testid="feed-recommended">
                            <div className="px-4 sm:px-0"><SectionHead className="-mb-2" id="feed-more-recommended" eyebrow={isJa ? "おすすめ" : "For you"} title={isJa ? "おすすめの写真" : "Photos for you"} /></div>
                            {recommended.slice(0, FEED_MORE_RECOMMENDED).map((p, i) => post(p, i + 1))}
                        </section>
                    )}
                </>
            )}
        </div>
    );
}

const EMPTY: readonly string[] = [];

/** フォローが0人のときの「おすすめの人」（公開の写真の多い人・端末で数える・`suggestedPeople`） */
function SuggestedPeople({ photos, exclude, locale }: { photos: readonly Photo[]; exclude: ReadonlySet<string>; locale: "ja" | "en" }) {
    const people = React.useMemo(() => suggestedPeople(photos, exclude), [photos, exclude]);
    if (people.length === 0) return null;
    const isJa = locale !== "en";
    return (
        <section className="px-4 sm:px-0" aria-labelledby="suggested-people-h">
            <h2 id="suggested-people-h" className="m-0 mb-2 font-serif font-bold text-white" style={{ fontSize: "17px", lineHeight: "24px" }}>
                {isJa ? "おすすめの人" : "People to follow"}
            </h2>
            <ul className="m-0 p-0 border-y border-line divide-y divide-line" style={{ listStyle: "none" }} data-testid="suggested-people">
                {people.map((u) => (
                    <li key={u.userId} className="flex items-center gap-3" style={{ minHeight: 64 }}>
                        <span aria-hidden="true" className="flex-shrink-0 inline-flex items-center justify-center rounded-full bg-surface-3 text-white font-serif font-bold"
                              style={{ width: 40, height: 40, fontSize: "15px" }}>{Array.from(u.name)[0]}</span>
                        <Link href={ROUTES.USER_PROFILE(u.userId)} prefetch={false} className="flex-1 min-w-0 flex flex-col justify-center no-underline rounded focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent" style={{ minHeight: 44 }}>
                            <span className="font-semibold text-white truncate" style={{ fontSize: "15px", lineHeight: "22px" }}>{u.name}</span>
                            <span className="flex min-w-0 gap-2 text-text-3 tabular-nums" style={{ fontSize: "12px", lineHeight: "16px" }}>
                                {/* 同じ表示名の人が並んでも見分けられるよう @ の名前を添える（中黒で区切らず、空きで分ける） */}
                                {u.handle && <span className="truncate min-w-0">@{u.handle}</span>}
                                <span className="flex-shrink-0">{isJa ? `写真 ${u.count}枚` : `${u.count} ${u.count === 1 ? "photo" : "photos"}`}</span>
                            </span>
                        </Link>
                        <FollowAction targetUserId={u.userId} isOwner={false} isAuthenticated locale={locale} variant="outline"
                                      ariaLabel={isJa ? `${u.name}をフォローする` : `Follow ${u.name}`} targetName={u.name} />
                    </li>
                ))}
            </ul>
        </section>
    );
}
