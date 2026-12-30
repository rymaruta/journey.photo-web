import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { Photo } from "../data/photos";
import { getLocalized, getLocalizedParagraphs } from "../data/photos";
import type { GalleryFilters } from "../types/gallery";
import { slugify, normalizeForSearch, tagKey, categoryDisplayName } from "../utils/collections";
import { dedupeCameraName } from "../utils/cameraName";
import { compareNewest, compareOldest, comparePosted } from "../utils/photoOrder";
// **履歴の作法は共通部品**（`__NA` を持ち越さないと戻るたびに再読み込みになる）。
// 撮影スポット詳細のビューアも同じものが要るので、ここから出した
import { withNextHistoryState } from "../utils/historyState";
import { recommendedOrder } from "../utils/homeFeed";
import { runPhotoZoom } from "../utils/photoZoom";
// URL のクエリを読む部品（`subscribeToUrl` の注記はあちらにある）
import { subscribeToUrl, readSearch, readSearchOnServer } from "./useUrlSearch";

/** カテゴリの正規化。**表記ゆれや表示名を増やすときは `CATEGORY_ALIASES` に足すこと**（`slugify` が解決する） */
const normalizeKey = (s?: string) => slugify((s ?? "").toString(), "category");

/** 「いまサーバー（＝静的HTML を焼いている側）か、水和が済んだクライアントか」を見分けるための空の購読 */
const subscribeNoop = () => () => {};


/** クエリ文字列から絞り込みを読む。**読む文字列は呼ぶ側が渡す**（`useSyncExternalStore` で撮った断面とずらさない） */
function readFiltersFromUrl(search: string): Partial<GalleryFilters> {
    const params = new URLSearchParams(search);
    const out: Partial<GalleryFilters> = {};
    const cat = params.get("category");
    // **URL の値も同じ正規化を通す**（写真側は正規化した姿で持っている）。
    // 正規化で空になる値（`?category=-`）はフィルタ無しに倒す——`""` だと理由の見えない部分集合になる
    if (cat) {
        const key = normalizeKey(cat);
        if (key) out.category = key;
    }
    const q = params.get("q");
    if (q) out.query = q;
    const sort = params.get("sort");
    if (sort === "new" || sort === "old" || sort === "popular") out.sort = sort;
    const tags = params.get("tags");
    // 同じタグが2つ来ると、チップの key が衝突して描画が崩れる
    if (tags) out.selectedTags = Array.from(new Set(tags.split(",").filter(Boolean)));
    // 知らない値は既定のまま
    const scope = params.get("scope");
    if (scope === "featured" || scope === "following") out.scope = scope;
    return out;
}

/**
 * @param ownUserId ログイン中の本人の id。`scope: "following"` の判定に使う。
 *   **「自分の写真」タブは無くなった**（owner の新デザイン。自分の写真は
 *   マイページの「投稿」タブが持つ）
 */
export default function useGallery(
    raw: Photo[],
    ownUserId?: string | null,
    /**
     * `recommendOnFeatured` … `scope=featured` のとき「おすすめ」の並びにするか。**ホームだけ**が使う
     * （「さがす」では並べ替えが効かなくなる）
     */
    /**
     * `postedOrderOnNew` … 「新着」タブを**投稿日の新しい順**で並べるか。**ホームだけ**が使う（iOS の新着と同じ。
     * 撮影日順だと、古い写真を今日投稿しても沈む）。「さがす」・集約ページ・前後送りは撮影日順のまま
     */
    { recommendOnFeatured = true, postedOrderOnNew = false }: { recommendOnFeatured?: boolean; postedOrderOnNew?: boolean } = {},
) {
    // ISO日付を正規化ステップで一度だけ計算（ソート時の繰り返しパースを回避）
    const PHOTOS = useMemo(
        () =>
            raw.map((p) => {
                const category = normalizeKey(p.category);
                const tags = (p.tags ?? []).map((t) => (t ?? "").toString().trim()).filter(Boolean);
                // 並びの比較キーは lib/utils/photoOrder.ts が写真から作る（`new Date()` を通すと、並びが閲覧者のゾーンで変わる）
                const date = p.date || p.createdAt || "";

                return { ...p, category, tags, date };
            }),
        [raw]
    );

    /**
     * 🔴 **描画の最中に URL を読まない。** 静的な HTML は必ず「絞り込み無し」で焼かれるので、最初の描画で URL を読むと
     * 水和に失敗し（`#418`）、React が全部描き直す（例外は握られて画面に出ない）。水和が終わるまでサーバーと同じ姿で描く
     */
    const clientRender = useSyncExternalStore(subscribeNoop, () => true, () => false);
    /** いまのクエリ文字列（クライアント遷移のあとも読み直す・`subscribeToUrl`） */
    const urlSearch = useSyncExternalStore(subscribeToUrl, readSearch, readSearchOnServer);
    /**
     * URL から来る絞り込み。**水和が済むまでは空**で、URL が変わったら読み直す。
     * ⚠️ 人が触ったぶん（`ownFilters`）が勝つ。同じルートへクエリだけ変えて飛ぶリンクを足すなら、ここを見直すこと
     */
    const urlFilters = useMemo<Partial<GalleryFilters>>(
        () => (clientRender ? readFiltersFromUrl(urlSearch) : {}),
        [clientRender, urlSearch],
    );
    /** 人が触ったぶん。URL より強い（外した絞り込みが URL から生き返らない） */
    const [ownFilters, setOwnFilters] = useState<Partial<GalleryFilters>>({});
    const filters = useMemo<GalleryFilters>(() => ({
        category: "all",
        selectedTags: [],
        query: "",
        sort: "new",
        scope: "all",
        ...urlFilters,
        ...ownFilters,
    }), [urlFilters, ownFilters]);

    /**
     * 開いている写真。**番号ではなく id で持つ**——一覧は後から届いて入れ替わる（ビルド時の控え → API の一覧）ので、
     * 番号で持つと、新しい写真が頭に入った瞬間に開いている写真が1枚ずれる
     */
    const [currentId, setCurrentId] = useState<string | null>(null);

    const filteredPhotos = useMemo(() => {
        let arr = PHOTOS.slice();

        // **おすすめ**（トップのタブ）は絞らず、並びだけ変える（下の末尾・iOS の `HomeFeed` と同じ）。
        // 「フォロー中」は `TimelineFeed` が描くので、この一覧は**空にする**——空にしないと `?photo=` が来たとき
        // フィードの上にモーダルが重なる
        if (filters.scope === "following" && ownUserId) arr = [];

        if (filters.category !== "all") arr = arr.filter((p) => p.category === filters.category);
        if (filters.selectedTags.length) {
            // タグは slug に正規化してから比べる（404 の救済が `?tags=mount-fuji` の形で来る）
            const wanted = filters.selectedTags.map((t) => tagKey(t));
            arr = arr.filter((p) => {
                const have = new Set((p.tags || []).map((t) => tagKey(t)));
                return wanted.every((t) => have.has(t));
            });
        }
        if (filters.query.trim()) {
            const q = filters.query.toLowerCase();
            arr = arr.filter((p) => {
                // カメラ名も入れる（`/camera/<スラッグ>` の 404 の救済が `/?q=` に振り替える）。振り替えた値は
                // `dedupeCameraName` を通した名前なので、生の値と両方入れる
                const camera = p.exif?.camera ?? "";
                // タグとカテゴリも入れる（ホームのタグチップは上位だけなので、残りは打つしかない）
                // カテゴリはスラッグに畳まれているので、日本語の表示名も足す。
                // ⚠️ 当たるのは代表の日本語名1つだけ（「建物」では当たらない。別名表に載っていないからではない）
                const haystack = [
                    getLocalized(p.title, "ja"), getLocalized(p.title, "en"),
                    ...getLocalizedParagraphs(p.description, "ja"), ...getLocalizedParagraphs(p.description, "en"),
                    p.location,
                    camera, dedupeCameraName(camera),
                    ...p.tags,
                    p.category, categoryDisplayName(p.category),
                ].filter(Boolean).join(" ").toLowerCase();
                // **スラッグ経由の検索も通す**（404 の救済は空白をハイフンに潰した値で来る）。両側に同じ正規化をかけて比べる。
                // **空に落ちる検索語（`-` `#`）はスラッグ比較に使わない**——`includes("")` は常に真で、全件が一致する。
                // **`slugify` は使わない**——200 バイトで切るので、つないだ文の後ろ（撮影地）が落ちる
                const qSlug = normalizeForSearch(q);
                if (haystack.includes(q)) return true;
                return qSlug ? normalizeForSearch(haystack).includes(qSlug) : false;
            });
        }

        // 並べ替えは共通の比較関数（集約ページ・写真ページの前後と同じ規則）
        if (filters.sort === "new") {
            // ホームの「新着」タブだけは投稿日の新しい順（上の `postedOrderOnNew` の注記）
            arr.sort(postedOrderOnNew && filters.scope === "all" ? comparePosted : compareNewest);
        } else if (filters.sort === "old") {
            arr.sort(compareOldest);
        } else if (filters.sort === "popular") {
            arr.sort((a, b) => (b.likes ?? 0) - (a.likes ?? 0));
        }
        // 「おすすめ」のタブは並びを決める（ホームには並べ替えの欄が無い）。
        // モーダルの前後もこの並びで回るので、画面と食い違わない
        if (filters.scope === "featured" && recommendOnFeatured) arr = recommendedOrder(arr);

        return arr;
    }, [filters, PHOTOS, ownUserId, recommendOnFeatured, postedOrderOnNew]);

    // filteredPhotos を ref で追跡 → コールバックを安定させる
    const filteredPhotosRef = useRef(filteredPhotos);
    useEffect(() => {
        filteredPhotosRef.current = filteredPhotos;
    }, [filteredPhotos]);

    const openIndex = currentId === null ? -1 : filteredPhotos.findIndex((p) => p.id === currentId);
    const currentIndex = openIndex === -1 ? null : openIndex;
    /** モーダルで開いている写真のID（閉じているときは undefined） */
    const openPhotoId = currentIndex === null ? undefined : filteredPhotos[currentIndex].id;

    // フィルターが変わるたびに URL を更新する（履歴は積まない）。開いている写真も URL に残す
    /**
     * **まだ開けていない `?photo=`。** 新着写真は API の一覧が届くまで、絞り込みで外れた写真は絞りを外すまで見つからない。
     * 待てば開けるので、開けるか「無い」と分かるまで id を持っておく（同期が URL から落とさないように）
     */
    const pendingPhotoRef = useRef<string | null>(
        typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("photo"),
    );
    /**
     * 待ち id を立てる／捨てる。**立てる方も要る**——通知の `<Link>` は同じルートへの遷移で、画面は再マウントされない。
     * 捨てるときは **URL からもその場で外す**（残すと、再読込のたびに同じ「見つかりません」が出る）
     */
    const setPendingPhoto = useCallback((id: string | null) => {
        pendingPhotoRef.current = id;
        // 立てるときは URL を触らない（そこから来た値なので既に載っている）
        if (id !== null) return;
        if (typeof window === "undefined") return;
        const params = new URLSearchParams(window.location.search);
        if (!params.has("photo")) return;
        params.delete("photo");
        const search = params.toString();
        window.history.replaceState(withNextHistoryState({}), "", (search ? `?${search}` : window.location.pathname) + window.location.hash);
    }, []);

    /**
     * モーダルのために自分で履歴を1件積んだか（HIST-1）。積まないと、戻るで閉じずにページごと戻る。
     * 積むのは**開いた1回だけ**（送るたびに積むと、閉じるのに送った回数ぶん戻るを押すことになる）
     */
    const modalEntryRef = useRef<"ours" | "url" | null>(null);
    /** 同期が最後に読んだ URL（外から URL が変わった直後かを見分ける） */
    const seenSearchRef = useRef<string | null>(null);

    useEffect(() => {
        if (typeof window === "undefined") return;
        // **URL を読み終えるまで書かない。** 水和中に走ると、まだ読んでいない
        // 空の絞り込みで `?category=` を消してしまう（上の注記）
        if (!clientRender) return;
        // 🔴 **読んだ URL が古いなら、今回は書かない。** `<Link>` の遷移は行き先を描いたあとに `pushState` するので、
        // この描画が見ているのは前のページの URL。そのまま書くと行き先のクエリを消す。
        // 帰っても `subscribeToUrl` の知らせで描き直しが必ず来る
        if (window.location.search !== urlSearch) return;
        const arrived = urlSearch !== seenSearchRef.current;
        seenSearchRef.current = urlSearch;
        const params = new URLSearchParams();
        if (filters.category && filters.category !== "all") params.set("category", filters.category);
        if (filters.query) params.set("q", filters.query);
        if (filters.sort && filters.sort !== "new") params.set("sort", filters.sort);
        if (filters.selectedTags.length) params.set("tags", filters.selectedTags.join(","));
        // タブも URL に載せる（開いて戻ったとき・再読込で「自分」が「すべて」に戻らない）
        if (filters.scope !== "all") params.set("scope", filters.scope);
        if (openPhotoId) {
            params.set("photo", openPhotoId);
            pendingPhotoRef.current = null;   // 開けたのでもう待つ必要は無い
        } else if (pendingPhotoRef.current) {
            params.set("photo", pendingPhotoRef.current);
        } else if (arrived && modalEntryRef.current === null) {
            // 🔴 **外から届いたばかりの `?photo=` は、まだ誰も読んでいない。** この同期が読み取り（`setPendingPhoto`）より
            // 先に走ることがあり、そのまま書くと通知で名指しした写真が開かない。届いた直後の1回だけは残して、読む側に決めさせる。
            //
            // ⚠️ **分かっていて残している形**: 閉じた写真へ「進む」で戻ると、開かないのに `?photo=` が URL に残る。
            // 「片付いた写真を覚えて落とす」見張りは、後から届いた通知を読む前に消す穴を作ったので足さない
            const incoming = new URLSearchParams(urlSearch).get("photo");
            if (incoming) params.set("photo", incoming);
        }
        const search = params.toString();
        // 🔴 **ハッシュは持ち越す**（2026-11-09）。ホームの地図は `#pref=<県>` に選択県を持つ。以前はここで
        // `?…` か パス だけに書き換えていたので、**県の頁から戻ってマウントした直後にハッシュが消え**、
        // 開いていた一覧が閉じた（実測: 戻った 100ms 後は `/#pref=kanagawa`・600ms 後は `/`）
        const url = (search ? `?${search}` : window.location.pathname) + window.location.hash;

        if (openPhotoId) {
            // **「モーダルの履歴エントリ」は開いている間ずっと1つ。** `"ours"`（自分で積んだ）と `"url"`（共有リンク・通知で来た）で
            // 閉じ方が変わる。「いまの URL に id が載っているか」だけで決めない——次へ送った瞬間に積んでしまい、
            // 閉じると1枚目が開き直る
            if (modalEntryRef.current === null) {
                const alreadyInUrl = new URLSearchParams(window.location.search).get("photo") === openPhotoId;
                if (alreadyInUrl) {
                    // 共有リンク・通知。ここで積むと、閉じたときの戻り先が
                    // `?photo=` 付きになり、画面と アドレスバーが食い違う
                    modalEntryRef.current = "url";
                } else {
                    modalEntryRef.current = "ours";
                    window.history.pushState(withNextHistoryState({ photoModal: openPhotoId }), "", url);
                    return;
                }
            }
            // 送るたびには積まない（積むと閉じるのに送った回数ぶん戻ることになる）
            window.history.replaceState(withNextHistoryState({ photoModal: openPhotoId }), "", url);
            return;
        }

        // 閉じた。自分が積んだ1件がまだ現在地なら**戻して消す**。
        // `replaceState` で消すと「?photo= の無い同じページ」が2件並び、
        // 閉じたあとの戻るが**空振り**になる。戻る操作で閉じた場合は
        // popstate が既に1件戻しているので、印を見て二重に戻さない。
        const entry = modalEntryRef.current;
        modalEntryRef.current = null;
        if (entry === "ours" && (window.history.state as { photoModal?: string } | null)?.photoModal) {
            window.history.back();
            return;
        }
        window.history.replaceState(withNextHistoryState({}), "", url);
    }, [filters, openPhotoId, clientRender, urlSearch]);

    /** 開いている写真の id（閉じるときに、どの札へ縮めるかを決める。コールバックを安定させるため ref） */
    const openPhotoIdRef = useRef(openPhotoId);
    useEffect(() => {
        openPhotoIdRef.current = openPhotoId;
    }, [openPhotoId]);

    // 依存配列なし → 参照が変わらない安定したコールバック。
    // 開く・閉じるは `runPhotoZoom` で包む（2026-12-02 owner「写真を開く動きも推奨で」）。格子で押した写真は
    // その場所から広がって開き、閉じると元の札へ縮む。動かすときは状態が1コマ遅れて替わるので、
    // 戻り値は状態ではなく一覧から決める
    const open = useCallback((i: number) => {
        const photo = filteredPhotosRef.current[i];
        if (!photo) { setCurrentId(null); return; }
        runPhotoZoom(photo.id, "open", () => setCurrentId(photo.id));
    }, []);

    /** 写真IDでモーダルを開く（見つからなければ何もしない）。格子の札と URL の ?photo= から */
    const openById = useCallback((id: string) => {
        const found = filteredPhotosRef.current.some((p) => p.id === id);
        if (found) runPhotoZoom(id, "open", () => setCurrentId(id));
        return found;
    }, []);

    const close = useCallback(() => {
        const id = openPhotoIdRef.current;
        if (!id) { setCurrentId(null); return; }
        runPhotoZoom(id, "close", () => setCurrentId(null));
    }, []);

    /** いま開いている写真から `step` 枚先の id（端は反対の端へつながる） */
    const step = useCallback((by: 1 | -1) => setCurrentId((id) => {
        const list = filteredPhotosRef.current;
        const i = list.findIndex((p) => p.id === id);
        return i === -1 ? null : list[(i + by + list.length) % list.length].id;
    }), []);
    const next = useCallback(() => step(1), [step]);
    const prev = useCallback(() => step(-1), [step]);

    const updateFilters = useCallback((next: Partial<GalleryFilters>) => {
        setOwnFilters((s) => ({ ...s, ...next }));
    }, []);

    return {
        PHOTOS,
        filters,
        setFilters: updateFilters,
        filteredPhotos,
        currentIndex,
        openPhotoId,
        open,
        openById,
        setPendingPhoto,
        close,
        next,
        prev,
    } as const;
}
