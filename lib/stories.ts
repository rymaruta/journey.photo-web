// インスタ風ストーリーのフロントエンド用ヘルパー

import type { StoryText, StoryVoteState } from "./utils/storyText";

/**
 * 🔴 **ストーリーに公開範囲は無い。フォロワーだけが見る**
 * （2026-09-22・owner の判断。経緯は `api-user/src/storyVisibility.ts`）。
 *
 * 以前は「全員に公開」と「フォロワーのみ」の2択を持っていたが、ここでの
 * 「全員」は**ログインした全員**の意味で、フォローしていない会員にも
 * 配っていた。**選択そのものを無くした**ので、この画面が送る値も無い。
 *
 * 「親しい友達」を足すときは、この2択を戻すのではなく、人を選ぶ一覧を
 * 作ってそのときの仕様で組み直すこと。
 */

export type Story = {
    id: string;
    src: string;
    userId: string;
    displayName?: string;
    mediaType?: "image" | "video";
    caption?: string;
    /**
     * 写真に焼き込んだ文字（アプリの「文字」）。**画面には描かない**——写真の中に
     * 在るので2度出る。読み上げ（画像の `alt`）と、残したときの題に使う
     */
    photoText?: string;
    /**
     * 撮影地。**残したときにそのまま写真の撮影地になる**（`storyKeep.ts`）
     * ＝地図と `/location/<スラッグ>` に載る。ここが空だと、残しても本人が
     * 編集画面で打つまで何にも繋がらない。
     */
    location?: string;
    /** ストーリーBGM（30秒プレビュー）。付いていると視聴中に再生できる */
    /** startSec = 30秒プレビュー内の再生開始位置（投稿者が「好きな部分」を指定できる） */
    song?: { title: string; artist?: string; artwork?: string; previewUrl: string; trackUrl?: string; startSec?: number };
    /**
     * 曲の札を写真に焼き込んだ印（アプリの作る画面が立てる）。立っていれば
     * 曲の帯に**曲名を出さない**——写真の上の札と2度出る（2026-09-30・owner）。
     * 帯そのもの（音を出す／止めるボタン）は残す
     */
    songOnPhoto?: boolean;
    /**
     * 撮影地の札を写真に焼き込んだ印（アプリの場所ツールが立てる）。立っていれば
     * 固定の撮影地の札を**出さない**——写真の上の札と2度出る。`location` は残る
     */
    locationOnPhoto?: boolean;
    /**
     * **紹介した写真の id**（2026-11-11・journey.photo-ios#541 の ①）。アプリの「共有 → ストーリーに載せる」で
     * 写真を札にした1枚に付く。紹介できるのは**自分の写真だけ**（2026-11-12 owner・人の写真は 403）。
     * 見る画面は「写真を見る」でその写真へ送る。写真がもう見られない（非公開・範囲を絞った・消した・
     * 退会・ブロック）とき、または持ち主でない人が紹介した行（止める前の版）は、サーバーは本人以外にその行ごと返さず、
     * 本人にはこの欄を落として返す（`api-user/src/storyPhotoShare.ts`）
     */
    sharedPhotoId?: string;
    /** 画像ストーリーの表示秒数（投稿者が指定）。未指定なら既定の5秒 */
    durationSec?: number;
    /**
     * 写真の上に置いた文字（何枚でも・それぞれ位置と見せ方を持つ）。
     * **並びが重なり順**——後ろほど手前。
     *
     * `caption` は**これを繋いだもの**をサーバーが書く（文言を2か所で
     * 持たない）。無ければ従来どおり `caption` を下の帯に出す。
     */
    texts?: StoryText[];
    /**
     * 届いたリアクションと返信の数。**投稿者にしか入っていない**
     * （`getStories` が所有者以外から落とす）。見た人に「このストーリーに
     * 何件届いたか」を知らせないため——誰が反応したかは閲覧者と同じく
     * 本人だけのもの。
     *
     * ⚠️ **名前に反して「返信だけ」の数ではない。** サーバーは絵文字の
     * 反応（`emoji`）と文字の返信（`text`）を同じ配列に入れ、この数も
     * 両方を数える（`api-user/src/storyReplies.ts` の `postStoryReply`）。
     * だから画面がこの数を出すときは**「リアクションと返信」**と呼ぶ——「返信 N件」と
     * 出すと、♡ だけの N 件を「返信」と言うことになる。
     * 種類ごとの数は、下の2つ。
     */
    replyCount?: number;
    /**
     * 反応した**人**の数（同じ人は1つ）。1件以上届いた自分のストーリーにだけサーバーが付ける。
     * **無いことがある**（古い応答・返信の文書を読めなかった回）。そのときは合計の `replyCount` で出す
     */
    reactionCount?: number;
    /** 文字の返信の件数。`reactionCount` と一緒に付く */
    textReplyCount?: number;
    /**
     * 投票スタンプの票の状態。**投票スタンプを持つ行にだけ**サーバーが付ける。
     * `counts` は投稿者と票を入れた人にだけ入る（`api-user/src/storyVotes.ts`）。
     */
    vote?: StoryVoteState;
    /**
     * 返信を受けるか。**無い＝受ける**（返信が生まれたときからの姿）。
     * `false` のとき `StoryViewer` は返信の帯ごと出さない——押せない欄を
     * 置かないため。断るのはサーバー側（`postStoryReply` が 403）で、
     * ここは「押せない入口を出さない」だけ。
     */
    allowReplies?: boolean;
    /**
     * 「アーカイブに自動保存」。立っていると24時間後に消えず、本人だけが
     * `/user/archive` で見られる。**本人にしか入っていない**（`getStories` が
     * 他人から落とす）。画面はこれで「残す」を出さない——残した写真と実体を
     * 共有するので、写真を消すとアーカイブごと消える（サーバーも 409 で断る）
     */
    archive?: boolean;
    /**
     * 棚へ移った時刻（＝期限の時刻）。`GET /stories/archive` の応答だけが
     * 持つ。掃除が来る前の行にもサーバーが期限の時刻を埋めるので、
     * 画面は無い場合を考えなくてよい
     */
    archivedAt?: string;
    /**
     * ギャラリーに残したときの写真ID（`POST /stories/{id}/keep`）。
     * 立っていると、期限切れでも**S3 の実体は消えない**（持ち主が写真に
     * 移っている）。画面はこれで「残した」を出し分ける。
     */
    keptAs?: string;
    createdAt: string;
    expiresAt: string;
};

/**
 * ストーリーへのクイックリアクション。**サーバーの一覧と対**
 * （`api-user/src/storyReplies.ts` の `REACTIONS`）。ずれると、画面に出ている
 * 絵文字を押しても本文として保存される——`scripts/__tests__/storyReactionsParity.test.ts`
 * が突き合わせる。
 */
export const STORY_REACTIONS = ["❤️", "😍", "😂", "😮", "😢", "👏"] as const;

/**
 * 届いたリアクション・返信の1件（投稿者だけが読める）。
 * **`emoji` の行と `text` の行が同じ配列に混ざる**（どちらか一方が入る）。
 */
export type StoryReply = {
    id: string;
    uid: string;
    name: string;
    emoji?: string;
    text?: string;
    t: string;
    /** 返信した人が退会している（サーバーが名前を伏せたときに立つ） */
    deleted?: boolean;
};

/**
 * 届いた一覧を、反応と文字の返信に分ける（サーバーの `storyReplyCounts` と同じ分け方・数え方）。
 * 反応は**1人1行**——♡ を何度押しても1つ。並びは新しい順なので、残るのはその人の最後の反応
 */
export function splitStoryReplies(rows: readonly StoryReply[]): { reactions: StoryReply[]; texts: StoryReply[] } {
    const seen = new Set<string>();
    const reactions: StoryReply[] = [];
    const texts: StoryReply[] = [];
    for (const r of rows) {
        if (!r.emoji) texts.push(r);
        else if (!seen.has(r.uid)) { seen.add(r.uid); reactions.push(r); }
    }
    return { reactions, texts };
}

export type StoryViewer = {
    userId: string;
    displayName?: string;
    /**
     * 退会した人。名前を伏せる（返信一覧・コメント欄と同じ）。
     *
     * 一度「プロフィールへは飛ばさない」と書いたが、**閲覧者の行は
     * `<div>` でリンクだったことが一度も無い**（`StoryViewer`）。
     * 実際に変わるのは名前と、アバターを出さないことだけ。
     */
    deleted?: boolean;
    at?: string;
};

export type StoryGroup = {
    userId: string;
    displayName: string;
    items: Story[];
};

// API のレスポンスからユーザーごとのストーリーグループを作る。
// - 形が壊れたレコードは除外
// - 各グループ内は投稿順（古い→新しい）
// - グループの並び: 自分が先頭、それ以外は最新投稿が新しい順
//
// **期限は端末の時計で判定しない。** サーバーが自分の時計で
// `expiresAt > :now` を絞ってから返す（`api-user/src/stories.ts` の
// GSI・Scan の両経路）。ここで重ねて判定すると、**端末の時計が進んでいる人
// だけストーリーが消える**——実測: サーバーが生きていると返した3件が、
// 端末 +1.5h で2件、+12h で1件、+23.5h で0件になった。しかも
// `StoriesBar` は取得に成功しているので**エラーも出ず**、「誰も投稿して
// いない」と同じ絵になる（自分で投稿した直後にも起きる）。
// 時計は端末ごとにずれるが、サーバーの時計は1つ。**サーバーを信じる。**
export function groupStories(stories: Story[], ownUserId?: string | null): StoryGroup[] {
    const valid = stories.filter((s) =>
        s && typeof s.src === "string" && s.src &&
        typeof s.userId === "string" && s.userId &&
        // **`createdAt` もここで見る。** 下の並べ替えが
        // `a.createdAt.localeCompare(...)` を無防備に呼ぶので、1件でも
        // 欠けていると**全員ぶんのストーリーが消える**（バーが
        // 「読み込めませんでした」だけになる）。サーバー側の同じ並べ替え
        // （`api-user/src/stories.ts`）は `String(a.createdAt ?? "")` で
        // 守っており、クライアントだけ素のままだった（対の乖離）
        typeof s.createdAt === "string" && s.createdAt &&
        // 形だけ見る（読めない `expiresAt` は壊れたレコード）。
        // 大小の比較はしない——上の但し書きを参照
        typeof s.expiresAt === "string" && Number.isFinite(Date.parse(s.expiresAt)),
    );

    const byUser = new Map<string, Story[]>();
    for (const s of valid) {
        const list = byUser.get(s.userId) ?? [];
        list.push(s);
        byUser.set(s.userId, list);
    }

    const groups: StoryGroup[] = [];
    for (const [userId, items] of byUser) {
        items.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
        groups.push({
            userId,
            displayName: items.find((i) => i.displayName)?.displayName ?? "ユーザー",
            items,
        });
    }

    groups.sort((a, b) => {
        if (ownUserId) {
            if (a.userId === ownUserId && b.userId !== ownUserId) return -1;
            if (b.userId === ownUserId && a.userId !== ownUserId) return 1;
        }
        const aLatest = a.items[a.items.length - 1]?.createdAt ?? "";
        const bLatest = b.items[b.items.length - 1]?.createdAt ?? "";
        return bLatest.localeCompare(aLatest);
    });

    return groups;
}

/**
 * 投稿した日（見ている人の時計）。アーカイブのタイルとハイライトの作成画面が
 * 同じ文字を出す。**期限の時刻ではない**——ビューアの見出し（`timeSince`）と同じ元
 */
export function storyDayLabel(createdAt: string, locale: "ja" | "en"): string {
    const d = new Date(createdAt);
    const year = d.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" as const };
    return d.toLocaleDateString(locale === "ja" ? "ja-JP" : "en-US", { ...year, month: locale === "ja" ? "long" : "short", day: "numeric" });
}

// 既読管理（localStorage）。期限切れ分は掃除する。
//
// **利用者ごとに分ける。** 共有キー1本だった頃は、同じ端末で
// 別の人がログインすると前の人の既読リングが付いて見えたので、
// ログアウトのたびに**全部消していた**。その結果、
// **同じ人がログインし直すと、一度見たストーリーが新着に戻る**
// （owner の報告）。鍵を分ければ、消さずに両方満たせる
// ——`useFavorites` が同じ理由で先に同じ形にしてある。
const SEEN_KEY = "jp_seen_stories";

let activeUserId: string | null = null;
const keyFor = (uid: string | null) => (uid ? `${SEEN_KEY}:${uid}` : SEEN_KEY);
const currentKey = () => keyFor(activeUserId);

/**
 * いまのアカウントを教える。`auth/context` が checkAuth / ログイン成功 /
 * ログアウト / 退会で呼ぶ（`setFavoritesUser` と同じ場所）。
 *
 * ⚠️ **`setAuthState` より先に呼ぶこと。** 後だと、`StoriesBar` が
 * ログイン確定で走らせる読み直しが**前の鍵**を読む。
 */
export function setSeenStoriesUser(userId: string | null): void {
    activeUserId = userId;
}

/**
 * 退会した人の既読記録を端末から消す。同じ userId では二度と
 * ログインできないので、読めない鍵付きデータを残さない
 * （`removeFavoritesUserData` と同じ判断）。
 */
export function removeSeenStoriesUserData(userId: string): void {
    try {
        localStorage.removeItem(keyFor(userId));
    } catch { /* ignore */ }
}

/** 別タブの変更が既読記録のものか（`storage` イベントの判定） */
export function isSeenStoriesKey(key: string | null): boolean {
    // `key === null` は「まとめて消した」。どの鍵か分からないので読み直す
    return key === null || key === currentKey();
}

export function loadSeenStoryIds(): Set<string> {
    try {
        const raw = localStorage.getItem(currentKey());
        if (!raw) return new Set();
        const parsed: unknown = JSON.parse(raw);
        if (!parsed || typeof parsed !== "object") return new Set();
        const now = Date.now();
        const entries = Object.entries(parsed as Record<string, number>)
            .filter(([, t]) => typeof t === "number" && now - t < 25 * 60 * 60 * 1000);
        return new Set(entries.map(([id]) => id));
    } catch {
        return new Set();
    }
}

export function markStorySeen(id: string): void {
    try {
        const raw = localStorage.getItem(currentKey());
        const parsed = raw ? (JSON.parse(raw) as Record<string, number>) : {};
        const now = Date.now();
        // 25時間より古い既読記録は掃除（ストーリー自体が24時間で消えるため）
        for (const [k, t] of Object.entries(parsed)) {
            if (typeof t !== "number" || now - t > 25 * 60 * 60 * 1000) delete parsed[k];
        }
        parsed[id] = now;
        localStorage.setItem(currentKey(), JSON.stringify(parsed));
    } catch {
        /* ignore */
    }
}

/**
 * 未ログインで付いた既読記録（共有キー）を消す。
 *
 * **ログイン中のぶんは消さない。** 鍵が利用者ごとに分かれたので、
 * 前の人の既読が次の人に見えることはもう無い——消していたせいで
 * **同じ人がログインし直すと一度見たストーリーが新着に戻っていた**。
 *
 * 共有キーの方は残す理由が無いので掃除する（いまは `StoriesBar` が
 * 未ログインでは何も描かないので普通は空だが、鍵を分ける前の記録が
 * 残っている端末がある）。
 */
export function clearSeenStories(): void {
    try {
        localStorage.removeItem(SEEN_KEY);
    } catch { /* ignore */ }
}

export function hasUnseen(group: StoryGroup, seen: Set<string>): boolean {
    return group.items.some((s) => !seen.has(s.id));
}

/**
 * ストーリーを消すときに叩く口（順に・2026-11-11 判断）。「写真も一緒に消す」は**写真の口**に
 * `withStory=1` で頼む（写真を消すには再ビルドの依頼まで要り、その鍵は写真の口にしか無い・
 * `api-user/src/storyKeptDelete.ts`）。**続けてストーリーの口も叩く**——写真がもう無い（404）と
 * 写真の口はストーリーに触らないので、404 を「ストーリーも消えた」と扱うとストーリーが残る。
 * 一緒に消えていればストーリーの口は 404（＝消せた）。呼ぶ側は 404 を成功として扱う
 */
export function storyDeletePaths(storyId: string, withPhotoId?: string): string[] {
    const story = `/stories/${encodeURIComponent(storyId)}`;
    return withPhotoId ? [`/photos/${encodeURIComponent(withPhotoId)}?withStory=1`, story] : [story];
}

/**
 * 写真の元のストーリーの id（2026-11-11）。`keptFrom`＝画像を共有して残した／`fromStory`＝写して残した。
 * どちらも本人の写真の一覧（`GET /user/photos`）にだけ入る（公開の一覧は落とす）
 */
export function sourceStoryIdOf(photo: unknown): string | null {
    const p = (photo ?? {}) as { keptFrom?: unknown; fromStory?: unknown };
    if (typeof p.keptFrom === "string" && p.keptFrom) return p.keptFrom;
    if (typeof p.fromStory === "string" && p.fromStory) return p.fromStory;
    return null;
}

/**
 * 本人のストーリーを id で探す（いま出ているもの → 自分用に残した棚の順）。無ければ null。
 * ストーリーを1件だけ引く口は無いので、一覧から探す。読めなければ null（札は文字だけになる）
 */
export async function findOwnStory(storyId: string): Promise<Story | null> {
    const { userFetch } = await import("./utils/api");
    for (const path of ["/stories", "/stories/archive"]) {
        try {
            const res = await userFetch(path);
            if (!res.ok) continue;
            const rows = await res.json() as unknown;
            if (!Array.isArray(rows)) continue;
            const found = (rows as Story[]).find((s) => s && s.id === storyId);
            if (found) return found;
        } catch { /* 次を見る */ }
    }
    return null;
}

/**
 * 期限が切れた1本か（棚へ移った・ハイライトから開いた）。サーバーは期限切れを写真にできない
 * （`api-user/src/storyKeep.ts` の `isStoryExpired`）ので、「残す」を出さない判定に使う。
 * `archivedAt` は棚の一覧だけが持つ。無ければ期限の時刻で見る（同時刻は切れている・サーバーと同じ）
 */
export function isStoryShelved(story: { archivedAt?: string; expiresAt?: string }, now: number = Date.now()): boolean {
    if (story.archivedAt) return true;
    const t = story.expiresAt ? Date.parse(story.expiresAt) : NaN;
    return Number.isFinite(t) && t <= now;
}
