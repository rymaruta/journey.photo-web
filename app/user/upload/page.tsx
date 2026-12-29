"use client";

import AudiencePicker from "../../components/AudiencePicker";
import { audienceForSave, audienceRank, readAudience, type Audience } from "../../../lib/utils/audience";
import React, { useState, useCallback, useEffect, useRef, Suspense } from "react";
import { useIsWide } from "../../../lib/hooks/useIsWide";
import CropFramePicker from "../../components/CropFramePicker";
import { useRouter, useSearchParams } from "next/navigation";
import { CalendarIcon, CheckIcon, ExclamationTriangleIcon, InformationCircleIcon, MapPinIcon, PhotoIcon, XMarkIcon } from "@heroicons/react/24/outline";
import { useToast } from "../../../lib/hooks/useToast";
import { useAuth } from "../../auth/context";
import AddToHomeScreenHint from "../../components/AddToHomeScreenHint";
import { useLocale } from "../../i18n/context";
import { log } from "../../../lib/utils/log";
import { track, uploadErrorReason, type UploadErrorReason } from "../../../lib/utils/analytics";
import { createThumbnail, toUploadSafeFile, UnstrippableFileError, extractDominantColor, createBlurPlaceholder } from "../../../lib/utils/image";
import { extractExifFromFile, extractCameraExif, reverseGeocode } from "../../../lib/utils/exif";
import { readSharedResult, clearSharedPayload } from "../../../lib/utils/shareStore";
import { saveUploadDraft, readUploadDraft, clearUploadDraft, allowUploadDraft, draftSlot, type DraftDest } from "../../../lib/utils/uploadDraft";
import { ROUTES } from "../../../lib/routes";
import { formatStoredDateTime } from "../../../lib/utils/photoDate";
import { useMemberGate } from "../../../lib/hooks/useMemberGate";
import { useUnsavedWork } from "../../../lib/utils/unsavedWork";
import { userFacingUploadError, UPLOAD_FAILED_MESSAGE } from "./errorText";
import { CANCEL_DISCARD_WAIT_MS } from "./cancelWait";
import { unstrippableMessage, gifRejectedLabel } from "../../../lib/utils/uploadRejection";
import { usablePhotoRows } from "../../../lib/utils/apiRows";
import type { Photo } from "../../../lib/data/photos";
import MemberOnlyNotice from "../../components/MemberOnlyNotice";
import { readThemeTag } from "../../../lib/utils/weeklyTheme";
import { collectOwnValues, toggleTag, hasTag, uniqueTags, type OwnValues } from "../../../lib/utils/ownValues";
import { presignAndPut } from "../../../lib/utils/uploadToS3";
import { readSpotParam, spotBodyUrl, parseSpotBody, coversSpot, spotIdToSend, type SpotUploadTarget } from "../../../lib/utils/spotUpload";
import { SPOT_MATCH_URL, parseSpotMatchIndex, uploadSpotIndex, autoUploadSpot, uploadSpotFields, autoOffFor, type UploadSpotIndex, type BannerDismissal } from "../../../lib/utils/spotUploadAuto";
import { normalizeInspiredId, inspiredPickFrom, inspiredWasDropped, InspiredCarrier, type InspiredPick } from "../../../lib/utils/inspired";
import { getLocalized } from "../../../lib/data/photos";
import { publicImageUrl } from "../../../lib/utils/seo";
// 上限は lib/utils/uploadLimits.ts に置く（api-user 側と対。理由はあちらに書いた）
import { PHOTO_LIMIT_PER_USER, PHOTO_IMAGES_MAX } from "../../../lib/utils/uploadLimits";
import SpacedParts from "@/app/components/SpacedParts";
import SectionHead from "../../components/SectionHead";
import SendError from "../../components/SendError";
import LeaveUnsavedSheet from "../../components/LeaveUnsavedSheet";
import { BACK_BTN, CARD, FOCUS_RING, PHOTO_SIDE, POST_GRID, POST_H1, STICKY_ROW, WHITE_BTN, WHITE_BTN_WIDE } from "../../components/postShape";
import { PAGE_BOX } from "../../components/spotListShape";
import { BTN_LINE } from "../../components/buttonStyles";
import { FIELD_LABEL_CLASS } from "../../components/accountFormStyles";
import { CategoryField, ClearButton, PostField, POST_AREA_CLASS, POST_FIELD_CLASS, POST_FIELD_STYLE, SwitchRow, TagField } from "../../components/PostFields";
import { isOffline, saveFailure, SaveUnclearError, sendFailureText, sentText } from "./sendText";
import {
    AddPhotosTile, ArrivalBand, CameraButton, OriginCard, PickCard, SaveInDoubtBand, SignedOutBand, UploadBones, UploadGuest,
    UPLOAD_TITLE, WhatComesNext, type Arrival,
} from "./parts";

type Status = "pending" | "uploading" | "done" | "error";

type Item = {
    id: string;
    file: File;
    preview: string;
    /**
     * 一覧（正方形）で写真のどこを中心に置くか（0〜1）。**中央が既定**。
     * `undefined` のまま送らなければ、サーバーは属性を書かない
     * ＝今までの写真と同じ見え方になる
     */
    focalPoint?: { x: number; y: number };
    title: string;
    description: string;
    location: string;
    dateTimeOriginal?: string;
    latitude?: number;
    longitude?: number;
    status: Status;
    progress: number;
    error?: string;
    // S3 へ上げ終わったが保存に失敗したときの置き場所。
    // 捨てて presign を取り直すと、再試行のたびに参照されない
    // オブジェクトが増える（どの削除経路も DynamoDB の項目からキーを
    // 引くので、項目の無いオブジェクトには永久に手が届かない）。
    uploaded?: { key: string; publicUrl: string; thumbUrl?: string };
    /**
     * EXIF（撮影日・位置）を読み終えたか。**読む前の写真は位置が「無い」のではなく
     * 「まだ分からない」**——撮影スポットの判定（近くで撮ったか）はこれが立ってから
     */
    metaRead?: boolean;
};

/** 前回のサムネを使い回すときにアップロード処理を飛ばすための合図 */
class SkipThumb extends Error {}

function makeId() {
    return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}


// **サーバーの上限と同じ数字。** 入れないと、超えた分は保存時に黙って
// 切られる（保存は成功したように見えて、あとで開くと末尾が無い）。
// 説明とタグに入れていない理由は /user/edit と同じ——説明はサーバーが
// **段落ごと**に切り、タグはカンマ区切りの1入力で上限が**タグ1つあたり**
// なので、欄全体に上限を入れると「サーバーは受け付けるのに入力できない」に
// なる。
// **黙って切られる上限のうち、画面に出す先が無いもの。**
//
// **この画面は説明を必ず文字列で送る**（`description: item.description`）。
// `sanitizeDescription` は文字列を**全体2000字で切るだけ**で、段落数は
// 一切見ない——50段落の上限は `{ja:[],en:[]}` の形にしか効かない。
// 一度ここを取り違えて「50段落まで」と警告を出したが、この画面では
// **必ず誤報**だった（しかも本物の上限は野放しのままだった）。
//
// 入力は塞がない（塞ぐと「サーバーは受け付けるのに入力できない」に倒れる）。
// 値は `api-user/src/sanitize.ts` と対で、
// `scripts/__tests__/limitParity.test.ts` がずれを止める。
const TAGS_MAX = 30;
const TAG_LEN_MAX = 50;
const DESC_STRING_MAX = 2000;
const TITLE_MAX = 200;
const LOCATION_MAX = 200;
const CATEGORY_MAX = 100;


/** `p` を待つ。ただし `ms` を過ぎたら待つのをやめる（`p` は走ったまま） */
async function waitAtMost(p: Promise<unknown>, ms: number): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
        await Promise.race([p, new Promise<void>((resolve) => { timer = setTimeout(resolve, ms); })]);
    } finally {
        clearTimeout(timer);
    }
}

function UploadPageInner() {
    const { isAuthenticated, isAdminUser, loading, userId } = useAuth();
    const router = useRouter();
    const searchParams = useSearchParams();
    const { locale } = useLocale();
    const { showToast } = useToast();

    const fromShare = searchParams?.get("from") === "share";
    /**
     * 共同アルバムに入れる場合の行き先（案C）。招待ページの
     * 「写真を追加する」が `?album=<id>` を付けて送ってくる。
     *
     * **付いていても、メンバーでなければサーバーが断る**（404）。ここは
     * 「どこに入れるつもりか」を運ぶだけで、権限の判断はしていない。
     */
    const albumId = searchParams?.get("album") || "";
    /**
     * **撮影スポットの画面から来た**（`?spot=<slug>`）。名前・ID・座標は本文 JSON から
     * 読む（`lib/utils/spotUpload.ts`）。どの写真に付けるかは保存の瞬間に写真ごとに決める。
     * 「外す」で `null` に戻す（URL からも消す——再読込で戻ってこないように）
     */
    const spotSlug = readSpotParam(searchParams?.get("spot"));
    const [spot, setSpot] = useState<SpotUploadTarget | null>(null);
    /** 本文 JSON を読めなかった（黙って紐付けずに上げると、並ばない理由が分からない） */
    const [spotFailed, setSpotFailed] = useState(false);
    /** 取り込み（`addFiles`）はマウント時の閉包を掴む経路があるので、ref からも読む */
    const spotRef = useRef<SpotUploadTarget | null>(null);
    spotRef.current = spot;
    useEffect(() => {
        if (!spotSlug) return;
        let alive = true;
        void (async () => {
            try {
                const res = await fetch(spotBodyUrl(spotSlug));
                const target = res.ok ? parseSpotBody(await res.json(), spotSlug) : null;
                if (!alive) return;
                if (target) setSpot(target); else setSpotFailed(true);
            } catch {
                // 読めなければ紐付けない（投稿自体はできる）。そのことは帯で言う
                if (alive) setSpotFailed(true);
            }
        })();
        return () => { alive = false; };
    }, [spotSlug]);
    /**
     * **この画面で選んだ写真のうち、まだスポットの判定をしていないもの**（ID）。
     *
     * スポットの本文は非同期で届くので、写真を先に選ぶことがある。届いた時点で
     * その写真にもスポット名を入れたいが、条件が2つある:
     *   - **EXIF を読み終えてから**（`metaRead`）。読む前は位置が分からないだけで、
     *     「位置が無い＝近い」とみなすと、離れた写真の撮影地がスポット名になる
     *   - **下書きから戻した写真は入れない**。別の日に選んだ写真で、このスポットから
     *     来たとは限らない（撮影地に名前を自分で書いてあれば、保存の判定で紐付く）
     * 判定は1枚1回だけ。あとで利用者が撮影地を消しても、入れ直さない
     */
    const spotPendingRef = useRef(new Set<string>());
    /**
     * スポットに紐付けて**全体に公開できた**投稿があったか。押し直しをまたいで数える
     * ——1回目で紐付いた写真が上がり、2回目は残りだけ、でもスポットの画面へ戻す
     */
    const spotPostedRef = useRef(false);
    /**
     * **撮影スポットを自動で選ぶ**（2026-10-31 判断・journey.photo-ios#425・`lib/utils/spotUploadAuto.ts`）。
     * 索引は撮影地・題・説明のどれかが入ってから1回だけ読む（約 270KB。入れない投稿では読まない）。
     * `autoChoice` は本人が切り替えた写真（ID → 入り／切り）。自動の候補は `spotId` に書かない（静的な生成が結ぶ）。
     * 書くのは本人が切ったときの `spotAuto: "off"` だけ
     */
    const [autoIndex, setAutoIndex] = useState<UploadSpotIndex | null>(null);
    const autoIndexAskedRef = useRef(false);
    const [autoChoice, setAutoChoice] = useState<ReadonlyMap<string, boolean>>(() => new Map());
    /** 帯の「外す」を押したとき見ていた1枚と撮影スポット（`autoOffFor`）。見ている写真は描画のたびに覚える */
    const [dismissal, setDismissal] = useState<BannerDismissal>(null);
    const editingIdRef = useRef<string | null>(null);
    const removeSpot = useCallback(() => {
        const s = spotRef.current;
        const seen = editingIdRef.current;
        if (s && seen) setDismissal({ spotId: s.spotId, itemId: seen });
        setSpot(null);
        setSpotFailed(false);
        spotPendingRef.current.clear();
        spotPostedRef.current = false;
        try {
            const url = new URL(window.location.href);
            url.searchParams.delete("spot");
            window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
        } catch { /* ignore */ }
    }, []);

    /**
     * **「この写真を見て撮りに行く」から来た**（`?inspiredBy=<写真ID>`・写真の詳細の NEXT TRIP）。
     *
     * 元の写真は未認証の公開の口 `GET /photos/{id}` で読む（非公開・絞った写真・ストーリーは 404）。
     * **読めない・公開で全員に見せていない・自分の写真なら欄を出さず、付けない**
     * （`inspiredPickFrom`・アプリの `InspiredBy.canAttach`）。サーバーも見られない元の写真は黙って
     * 付けないが、付かないものを「付けます」と見せない。
     * 載せるのは投稿のうち1枚だけ（`InspiredCarrier`——付いた1枚ごとに元の作者へ通知が届く）。
     * 「外す」で `null` に戻し、URL からも消す（再読込で戻ってこないように）
     */
    const inspiredParam = normalizeInspiredId(searchParams?.get("inspiredBy"));
    const [inspired, setInspired] = useState<InspiredPick | null>(null);
    const inspiredCarrierRef = useRef(new InspiredCarrier());
    /** 外した ID（URL を消す前に読み直しが走っても戻さない） */
    const inspiredRemovedRef = useRef<string | null>(null);
    useEffect(() => {
        // 自分の写真かどうかは人で決まるので、ログインの判定を待つ
        if (!inspiredParam || loading || inspiredRemovedRef.current === inspiredParam) return;
        let alive = true;
        void (async () => {
            try {
                const { publicFetch } = await import("../../../lib/utils/api");
                const res = await publicFetch(`/photos/${encodeURIComponent(inspiredParam)}`);
                const pick = res.ok ? inspiredPickFrom(await res.json(), inspiredParam, userId) : null;
                if (!alive || inspiredRemovedRef.current === inspiredParam) return;
                setInspired(pick);
            } catch {
                // 読めなければ付けない（投稿自体はできる）
                if (alive) setInspired(null);
            }
        })();
        return () => { alive = false; };
    }, [inspiredParam, loading, userId]);
    const removeInspired = useCallback(() => {
        inspiredRemovedRef.current = inspiredParam;
        setInspired(null);
        inspiredCarrierRef.current = new InspiredCarrier();
        try {
            const url = new URL(window.location.href);
            url.searchParams.delete("inspiredBy");
            window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
        } catch { /* ignore */ }
    }, [inspiredParam]);

    const [items, setItems] = useState<Item[]>([]);
    /**
     * 認証ゲート。**取り込んだ写真があるときは送り返させない**——
     * `router.replace` は画面を作り直すので、選んだ写真も打った題名・説明も
     * 消える（取り込みには1枚 1.1秒かかっているし、共有シートから来た人は
     * 元のアプリへ戻って選び直すことになる）。
     * ログインが切れた側はどのみち上げられないが、**捨ててよい理由には
     * ならない**。送り返さない代わりに、下で伝える。
     */
    // **守る価値があるのは、まだ上げていないぶんだけ。** `items` は
    // 上げ終わっても `done` として残るので（1件でも失敗すると遷移しない）、
    // 件数で見ると「もう上がっている写真」について「まだ上げられません」と
    // 嘘をつくことになる
    const pendingWork = items.some((i) => i.status !== "done");
    const gate = useMemberGate(pendingWork, false);
    /** 送り返さずに留めている状態（未ログインだが、まだ上げていない写真がある） */
    const holdingWork = gate === "anonymous" && pendingWork;
    const [category, setCategory] = useState("");
    /** 公開範囲。**既定は全体に公開**（絞るとウェブサイトに載らず、検索から見つからない） */
    const [audience, setAudience] = useState<Audience>("everyone");
    const [tags, setTags] = useState("");
    /**
     * **ホームの「今週のお題」から来た**（`?tag=夜`・前は今日のテーマ）。そのタグを入れておく（iOS の
     * `MissionRouter.join` と同じ）。お題のタグ以外は `readThemeTag` が捨てる。
     * 入っていれば何もしない（押し直しで外さない）。外すのは人がチップで
     */
    const themeTag = readThemeTag(searchParams?.get("tag"));
    useEffect(() => {
        if (!themeTag) return;
        setTags((cur) => (hasTag(cur, themeTag) ? cur : toggleTag(cur, themeTag)));
    }, [themeTag]);
    const [uploading, setUploading] = useState(false);
    // 下のタブの「投稿」からストーリーを選ぶと画面が移るので、書きかけがあることを知らせる
    useUnsavedWork(uploading ? "uploading" : pendingWork ? "post" : null);
    /** 自動で選ぶための索引を読む（撮影地・題・説明のどれかが入ったら1回だけ。読めなければ選ばない） */
    const wantsAutoIndex = items.some((it) => !!(it.location || it.title || it.description));
    useEffect(() => {
        if (!wantsAutoIndex || autoIndexAskedRef.current) return;
        autoIndexAskedRef.current = true;
        void (async () => {
            try {
                const res = await fetch(SPOT_MATCH_URL);
                const index = res.ok ? parseSpotMatchIndex(await res.json()) : null;
                if (index) setAutoIndex(uploadSpotIndex(index));
            } catch {
                // 読めなければ自動では選ばない（投稿はできる・あとで静的な生成が同じ決まりで結ぶ）
            }
        })();
    }, [wantsAutoIndex]);
    /** スポットが届いたとき・EXIF を読み終えたときに、未判定の写真へスポット名を入れる（`spotPendingRef` の注記） */
    useEffect(() => {
        // **上げている間は判定を保留する**（印も消さない）。保存は押した時点の中身で送るので、
        // 途中で埋めると画面だけスポット名に変わって保存に入らない。終わったら続きをやる
        // ——失敗した写真（error）は押し直しの対象なので、そこで埋めた名前は保存に入る
        if (!spot || uploading) return;
        const ready = items.filter((it) => it.metaRead && spotPendingRef.current.has(it.id)
            && (it.status === "pending" || it.status === "error"));
        if (ready.length === 0) return;
        for (const it of ready) spotPendingRef.current.delete(it.id);
        const fill = new Set(ready.filter((it) => !it.location && coversSpot(spot, it)).map((it) => it.id));
        if (fill.size === 0) return;
        setItems((prev) => prev.map((it) => (fill.has(it.id) && !it.location ? { ...it, location: spot.name } : it)));
    }, [spot, items, uploading]);
    /**
     * アップロード中の要求。「やめる」を押したら中断する。
     *
     * **止める手段が無かった。** 押している間は公開も下書き保存も
     * `disabled={uploading}` で、しかも **S3 への PUT は素の `fetch`**
     * （`userFetch` の20秒の打ち切りは経路外）。応答が返らない回線では
     * リロード以外に出る手段が無く、リロードすると S3 に孤児が残る。
     * ストーリーの投稿（`StoriesBar`）が同じ理由で先に直してある形を借りる
     */
    const uploadAbortRef = useRef<AbortController | null>(null);
    /**
     * 「やめる」を押してから止まるまで。**ボタンを消さずに名前を変える**
     * ——押した瞬間に消すと、そこに居たフォーカスが `<body>` へ落ちる
     * （キーボード・読み上げの人は位置を失う）。手本の `StoriesBar` も
     * 同じボタンを残して名前だけ変えている
     */
    const [stopping, setStopping] = useState(false);
    // EXIF の読み取りと撮影地の逆引きが終わるまで公開させない。
    // これらは写真を選んだ後に非同期で入るので、すぐ「公開」を押すと
    // 撮影日・撮影地・座標が入る前の状態で保存されていた
    // （日付が無いと投稿日が使われ、年表の並びが狂う）。
    // 走っている EXIF/位置情報の解析の本数。真偽値だと、1回目の解析中に
    // 2回目の追加をしたとき、短い方の finally が先に false を書いてしまい、
    // まだ場所を引けていない写真のまま「公開」が押せた。
    const [metaJobs, setMetaJobs] = useState(0);
    const metaLoading = metaJobs > 0;
    const [fileError, setFileError] = useState<string | null>(null);
    /** 写真がどう入ったか（書きかけ、共有）。題の下の帯で言う */
    const [arrival, setArrival] = useState<Arrival | null>(null);
    /** 送れなかったときの「何が起きたか」と「次にする事」。押したボタンのすぐ下に残す */
    const [report, setReport] = useState<{ message: string; note: string } | null>(null);
    /** 保存の途中でやめた。同じ投稿が2つできないよう、押し直す前に確かめてもらう */
    const [saveInDoubt, setSaveInDoubt] = useState(false);
    /**
     * 送れなかった知らせが見える所まで戻す。「投稿する」の行は貼り付いているので、下の欄を書いたまま押せる。
     * 知らせは頁の頭に出るため、動かさないと「押したのに何も起きない」に見える。見えているときは動かさない
     */
    const noticesRef = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (report || saveInDoubt) noticesRef.current?.scrollIntoView?.({ block: "nearest" });
    }, [report, saveInDoubt]);
    /** いま送っている回の写真の ID（上の行の「1/3枚」） */
    const [round, setRound] = useState<readonly string[]>([]);
    const redirectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    // GPS からの撮影地自動入力（プライバシー配慮でオフにできる。設定は保持）
    //
    // **現在値は ref からも読めるようにしておく。** 取り込み処理（addFiles）が
    // state を直接見ていた頃、iOS の共有シート経由だけ設定が効かなかった:
    // 共有の effect は deps を絞ってあるので、**マウント時の addFiles を
    // 掴んだまま**呼ぶ。localStorage からの復元は effect なのでその後に走り、
    // 掴まれた addFiles の中では gpsAutofill が恒久的に true のままになる。
    // 漏れるのは逆ジオコーディングで得た地名だけだが、それは公開される。
    //
    // state を同期的に初期化する手もあるが、静的書き出し（SSR）では
    // localStorage が無く、サーバーとクライアントで初期値が食い違って
    // チェックボックスがハイドレーション不一致になる。ref なら描画に
    // 関わらないので、その副作用が無い。
    const [gpsAutofill, setGpsAutofill] = useState(true);
    const [gpsSaveFailed, setGpsSaveFailed] = useState(false);
    const gpsAutofillRef = useRef(true);
    const applyGpsAutofill = useCallback((next: boolean) => {
        gpsAutofillRef.current = next;
        setGpsAutofill(next);
    }, []);
    useEffect(() => {
        const read = () => {
            try { applyGpsAutofill(localStorage.getItem("jp_gps_autofill") !== "0"); } catch { /* ignore */ }
        };
        read();
        // **別タブで切ったら、こちらでも切る。** 読むのがマウント時1回だけだと、
        // 「タブBで切ったのにタブAでは効かない」——タブAで写真を足すと
        // 逆ジオコーディングが走り、地名が入って公開される。トグルの見た目も
        // オンのままなので、切ったつもりの人には気づけない。
        const onStorage = (e: StorageEvent) => {
            if (e.key === null || e.key === "jp_gps_autofill") read();
        };
        window.addEventListener("storage", onStorage);
        return () => window.removeEventListener("storage", onStorage);
    }, [applyGpsAutofill]);
    const toggleGpsAutofill = useCallback(() => {
        const next = !gpsAutofillRef.current;
        let saved = true;
        try { localStorage.setItem("jp_gps_autofill", next ? "1" : "0"); } catch { saved = false; }
        // **この画面では効かせる**（切ったのに埋まる方が悪い）。ただし
        // 切る向きのときは、保存できていないことを言う——黙っていると、
        // 次に開いたときに戻ってしまい、**切ったつもりの人の写真から
        // 撮影地が入って公開される**（容量不足・プライベートモードで起きる）。
        //
        // **入れ直す向きは黙る。** 理由は「既定がオンだから」ではない
        // ——保存済みが `"0"` なら次回もオフのままで、既定は関係ない
        // （レビューの指摘で気づいた）。黙るのは**戻らなかったときに
        // 倒れる先が安全側**（地名が入らない）だから。
        applyGpsAutofill(next);
        setGpsSaveFailed(false);
        if (!saved && !next) {
            setGpsSaveFailed(true);
        }
    }, [applyGpsAutofill]);

    // アンマウント時の Object URL 解放用に最新の items を ref で保持
    // （useEffect([]) のクロージャは初期の空配列しか見えないため）
    const itemsRef = useRef<Item[]>([]);
    itemsRef.current = items;

    /**
     * この画面を離れたか。**取り込みのループを止めるため**に要る。
     *
     * GPS→地名は Nominatim の 1req/s に合わせて1件ずつ 1.1 秒空けて回す。
     * 画面を離れても誰も止めないので、30枚なら**離れたあと約35秒**、
     * 見てもいない画面のために問い合わせ続けていた（書き込み先の `setItems`
     * はもう無いので、戻ってきても撮影地は空のまま＝全部無駄）。
     * 相手は 1req/s で運用されている公共のサービスなので、無駄な連投は
     * こちらの都合だけの話ではない。
     */
    const leftPageRef = useRef(false);

    useEffect(() => {
        // **入るたびに下ろす。** 立てるだけだと、効果が付け直される場面
        // （StrictMode の「setup → cleanup → setup」、Fast Refresh）で
        // **立ちっぱなし**になる。ref はインスタンスに残るので、以後の
        // 取り込みは初回からループ先頭で break——`npm run dev` では
        // 撮影地の自動入力が丸ごと死ぬ（本番ビルドでは二重実行は
        // 起きないが、開発で機能が死ぬと次の回帰が見えなくなる）。
        leftPageRef.current = false;
        return () => {
            leftPageRef.current = true;
            if (redirectTimerRef.current) clearTimeout(redirectTimerRef.current);
            itemsRef.current.forEach((it) => { try { URL.revokeObjectURL(it.preview); } catch { /* ignore */ } });
        };
    }, []);

    /**
     * 残りアップロード可能枚数。**上限に当たるまで見えなかった。**
     * 枚数の上限（api-user/src/photoLimit.ts の PHOTO_LIMIT_PER_USER）は
     * 押して初めて 403 で伝わり、しかも数え上げ失敗の 503 と文言が違うだけで、
     * 利用者には「上限なのか障害なのか」も分からなかった。
     *
     * 数え方はサーバーと同じ（/user/photos は listMyPhotos ＝ 下書きを含み
     * ストーリーを除く）。取れなければ**何も出さない**——推測した数字を
     * 見せる方が悪い。
     */
    const [usedSlots, setUsedSlots] = useState<number | null>(null);
    /**
     * 自分がこれまでに使った撮影地・カテゴリ・タグ。
     * **候補が出ないせいで、同じ場所が別々の名前に散っていた**
     * （「パリ」「パリ, フランス」「オペラ・ガルニエ（パリ）」…）。
     * datalist で「前に何と書いたか」を出す。選ばずに自由入力もできる。
     */
    const [ownValues, setOwnValues] = useState<OwnValues>({ locations: [], categories: [] });

    useEffect(() => {
        if (loading || !isAuthenticated) return;
        let aborted = false;
        void (async () => {
            try {
                const { userFetch } = await import("../../../lib/utils/api");
                const res = await userFetch("/user/photos");
                if (!res.ok) return;
                // 読めない行は落とす。`collectOwnValues` は `for...of` で回すので
                // 1件の `null` で投げ、`catch {}` が握って**入力候補が出なく
                // なる**（残り枚数は `setUsedSlots` が先にあるので出る。
                // 一度「残り枚数ごと消える」と書いたが誤りだった）
                const raw = await res.json();
                const all = usablePhotoRows<Photo>(raw, "GET /user/photos");
                if (aborted || !all) return;
                // **枠はサーバーの数え方に合わせる。** `countUserPhotos` は
                // `Select: "COUNT"` で、`id` の無い行も**上限に数える**。
                // ふるいを通したあとの件数で表示すると、「あと3枚」と出て
                // いるのに 403 になる（同じ上限を片方だけ守る、の型）。
                // 表示から落とすのと、枠を数えるのは別。
                // `Array.isArray(raw)` はここだけの門。`usablePhotoRows` が
                // 配列以外に null を返さなくなったときに `.length` が
                // undefined になり「あと NaN 枚」と出るのを止める
                // （壊れるなら出ない方へ倒す）。
                // **守れるのは数字だけ**——そのとき `collectOwnValues` は
                // `for...of` で投げ、下の `catch {}` が握るので候補は
                // どのみち出ない（反復できる非配列を返すようになった場合
                // だけ、候補も生き残る）。それでも門をこちらに寄せるのは、
                // 「あと NaN 枚」を出さない責任がこの行にしか無いから
                if (Array.isArray(raw)) setUsedSlots(raw.length);
                // 同じ取得から入力候補も作る（追加の往復はしない）
                setOwnValues(collectOwnValues(all));
            } catch { /* 出さないだけ。アップロード自体は止めない */ }
        })();
        return () => { aborted = true; };
    }, [isAuthenticated, loading]);
    // 管理者は上限の対象外（サーバーも isAdmin を見て免除している）
    /**
     * **選んだ写真を1件の投稿にまとめるか**（owner のモックの「1/10」）。
     *
     * 既定は off ＝ **今までどおり「N枚選ぶ → N件の投稿」**。owner は
     * まとめて上げる使い方をしているので、既定を変えると黙って挙動が変わる。
     *
     * on のとき: 1枚目が表紙（`src`）、残りが `extraImages`。題・説明・
     * 撮影地は**1枚目のもの**を使う（投稿が1件なので1組しか持てない）。
     */
    const [asOnePost, setAsOnePost] = useState(false);

    /**
     * **いま編集している写真**（モックのヒーローと、サムネ帯の「1/5」）。
     *
     * 題・説明・撮影地は**写真ごと**に持つ（`Item`）。前の画面は同じ名前の欄を
     * 枚数ぶん縦に並べていたので、5枚選ぶと「タイトル（任意）」が5つ並んだ。
     * モックは1枚ぶんの欄しか持たないので、**サムネで選んだ1枚の欄だけ**を出す。
     *
     * 消えた ID・未設定のときは**先頭に落とす**（下の `selected`）。ここで
     * `null` のままにすると、削除した直後に「どれも選ばれていない空白」が残る。
     */
    const [selectedId, setSelectedId] = useState<string | null>(null);

    const remainingSlots = isAdminUser || usedSlots === null
        ? null
        : Math.max(0, PHOTO_LIMIT_PER_USER - usedSlots);

    // PWA Share Target で渡された写真の取り込み。
    // ログインのリダイレクトでは `?from=share` は保たれる（`safeNextPath` が
    // search ごと運ぶ）。それでも 1時間以内のペイロードを次回の表示で拾うのは、
    // **クエリを落としたあと**に開き直した場合の受け皿として。
    /**
     * **書きかけを端末に控える**（#8）。iOS はバックグラウンドのページを黙って
     * 捨てるので、カメラや写真の選択・別のアプリから戻ると読み込み直しになり、
     * 選んだ写真も打った題名・説明も消えていた。画面が隠れる瞬間に、まだ
     * 上げていない写真と入力を控え、開き直したときに戻す
     * （`lib/utils/uploadDraft.ts`）。上げ始めたら消し、上げ終わったら残り
     * （失敗した写真）で書き直す。上げている最中に画面を離れたら消す
     * （上げる処理は画面が閉じても続くので、残すと二重に上がる）。
     */
    const draftSourceRef = useRef({ items: [] as Item[], category: "", tags: "", asOnePost: false, audience: "everyone" as Audience, uploading: false, userId: null as string | null, albumId: "", inspiredBy: "" });
    // **最後に分かっていた持ち主を覚えておく。** セッションが切れると userId は
    // null になるが、画面は写真を守ったまま「別のタブでログインし直して」と
    // 案内する（holdingWork）。その案内どおりに離れた瞬間に控えを消すと、
    // iOS がページを捨てたときに全部失う。明示的なログアウトは
    // forgetUploadDraftOnSignOut が書き込みを止める
    const lastUserIdRef = useRef<string | null>(null);
    /** 持ち主が入れ替わるたびに進む番号。待っている間に入れ替わった処理の結果を捨てる */
    const ownerGenRef = useRef(0);
    /**
     * **このタブが控えを書いた・読んだ持ち主。** 控えを消してよいのは、その人の
     * 控えだと分かっているときだけ。置き場は行き先ごとに1つで、入れ替わったあと（凍っていた
     * タブが戻ってきた場合など）は別の人の控えが入っていることがある——写真0枚で
     * 隠れた・上げ始めた、のたびに無条件に消すと、それを消してしまう
     */
    const draftOwnedByRef = useRef<string | null>(null);
    /**
     * このタブの控えが入っている置き場（行き先ごとに分かれている・`draftSlot`）。消すのは
     * この置き場だけ——別の行き先の控えは触らない。「この写真を見て撮影」を外すなど、
     * 画面の途中で行き先が変わっても、前に書いた置き場を消せるように覚えておく
     */
    const draftOwnedDestRef = useRef<DraftDest>({});
    const clearOwnDraft = useCallback(() => {
        const owner = draftSourceRef.current.userId;
        if (!owner || draftOwnedByRef.current !== owner) return;
        draftOwnedByRef.current = null;
        void clearUploadDraft(draftOwnedDestRef.current);
    }, []);
    /** 入れ替わりで上げるのを止めた（新しい人に「やめました」を出さない） */
    const abortedBySwitchRef = useRef(false);
    // **別の人に入れ替わったら、前の人の写真を捨てる。** 投稿画面を開いたまま
    // 別のタブで A がログアウトし B がログインすると、このタブの userId は
    // A → null → B と変わる。前の人の写真（原本）を B の控えとして書いたり、
    // B がそのまま投稿したりしないよう、画面からも控えからも消す。
    // 持ち主の更新はこの effect だけで行う——描画の途中で B に変えると、
    // effect までの間に隠れたときに A の写真を B の名で控えてしまう
    useEffect(() => {
        if (!userId) return;
        const prev = lastUserIdRef.current;
        lastUserIdRef.current = userId;
        allowUploadDraft();
        if (prev && prev !== userId) {
            ownerGenRef.current++;
            // 前の人の控えを持っていた印も捨てる（A → B → A と戻ったとき、古い印で
            // 置き場の A の控え＝別のタブで書いたもの、を消さないように）
            draftOwnedByRef.current = null;
            // **上げている最中なら止める。** 止めないと、ループは前の人の写真を
            // 持ったまま進み、新しい人のログイン情報で置き場所の発行も保存も
            // 通って、前の人の写真が新しい人の名で公開される
            if (uploadAbortRef.current) {
                abortedBySwitchRef.current = true;
                uploadAbortRef.current.abort(new DOMException("owner switched", "AbortError"));
            }
            setItems((cur) => { for (const it of cur) URL.revokeObjectURL(it.preview); return []; });
            // スポットの判定待ちと「紐付けて公開した」印も前の人のもの。残すと
            // 新しい人の関係の無い投稿がスポットの画面へ送られる
            spotPendingRef.current.clear();
            spotPostedRef.current = false;
            setCategory("");
            setTags("");
            setAudience("everyone");
            // 控えは消さない: 置き場は行き先ごとに1つだけで、いま入っているのが新しい人の
            // 控えのこともある（凍っていたタブが戻ってきた場合）。前の人の控えは
            // 読むときに持ち主の違いで捨てられる（readUploadDraft）
        }
    }, [userId]);
    // 控えの持ち主: 分かっている人と同じならその人。セッションが切れた（null）
    // なら最後に分かっていた人。**別の人に変わった直後は「分からない」**
    // （書かずに消す側に倒れる）
    const draftOwner = userId
        ? (lastUserIdRef.current === null || lastUserIdRef.current === userId ? userId : null)
        : lastUserIdRef.current;
    draftSourceRef.current = { items, category, tags, asOnePost, audience, uploading, userId: draftOwner, albumId, inspiredBy: inspiredParam ?? "" };
    /**
     * 控えを戻す判断が済んだか。**済むまでは書かない・消さない**——ログインの
     * 確認中（写真0枚に見える）に画面が隠れると、戻す前の控えを消してしまう
     */
    const draftReadyRef = useRef(false);
    /** 今の状態で控えを書き直す（上げ終わったとき、成功・失敗にかかわらず呼ぶ） */
    const persistDraftRef = useRef<() => void>(() => { /* 下の effect が差し替える */ });
    // **上げ始めたら控えを消し、上げ終わったら残り（失敗した写真）で書き直す。**
    // 全部成功したときしか消していなかったので、一部だけ上がった回は古い控えが
    // 残り、次に開くと公開済みの写真が戻っていた（二重投稿）
    const wasUploadingRef = useRef(false);
    useEffect(() => {
        if (uploading && !wasUploadingRef.current) clearOwnDraft();
        if (!uploading && wasUploadingRef.current) persistDraftRef.current();
        wasUploadingRef.current = uploading;
    }, [uploading, clearOwnDraft]);
    useEffect(() => {
        const persist = () => {
            const src = draftSourceRef.current;
            if (!draftReadyRef.current) return;
            // **上げている最中も書き直す。** 飛ばすと、上げている最中に離れた・
            // 一部だけ上がった回に古い控えが残り、次に開くと公開済みの写真が
            // 戻っていた（二重投稿）。**公開まで済んだ写真（done）だけ除く。**
            // 上げている途中・保存で落ちた写真も残す——除くと、iOS がページを
            // 捨てたときにその写真だけ投稿にも控えにも残らない。S3 まで
            // 上がったものは置き場所（uploaded）ごと控え、押し直したときに使い回す
            // 持ち主が分からない（入れ替わった直後）ときは触らない——消すと、
            // 置き場に入っている新しい人の控えまで消えることがある
            if (!src.userId) return;
            const keep = src.items.filter((i) => i.status !== "done");
            if (keep.length === 0) { clearOwnDraft(); return; }
            const dest: DraftDest = { albumId: src.albumId || undefined, inspiredBy: src.inspiredBy || undefined };
            // 行き先が変わったら（「この写真を見て撮影」を外した など）、前の置き場の控えを消す。
            // 残すと、前の行き先の画面を開いたときに、もう投稿した写真が戻る
            if (draftOwnedByRef.current === src.userId && draftSlot(draftOwnedDestRef.current) !== draftSlot(dest)) {
                void clearUploadDraft(draftOwnedDestRef.current);
            }
            draftOwnedByRef.current = src.userId;
            draftOwnedDestRef.current = dest;
            void saveUploadDraft({
                t: Date.now(),
                userId: src.userId,
                category: src.category,
                tags: src.tags,
                asOnePost: src.asOnePost,
                audience: src.audience,
                // 行き先も控える（同じ行き先の画面にだけ戻す・`restoreDraft`）
                ...(src.albumId ? { albumId: src.albumId } : {}),
                ...(src.inspiredBy ? { inspiredBy: src.inspiredBy } : {}),
                items: keep.map((i) => ({
                    file: i.file, title: i.title, description: i.description, location: i.location,
                    focalPoint: i.focalPoint, dateTimeOriginal: i.dateTimeOriginal,
                    latitude: i.latitude, longitude: i.longitude,
                    uploaded: i.uploaded,
                })),
            });
        };
        persistDraftRef.current = persist;
        const onHidden = () => { if (document.visibilityState === "hidden") persist(); };
        document.addEventListener("visibilitychange", onHidden);
        window.addEventListener("pagehide", persist);
        return () => {
            document.removeEventListener("visibilitychange", onHidden);
            window.removeEventListener("pagehide", persist);
            // **画面の中の移動（タブバー・リンク）では隠れる合図が来ない。**
            // 離れるときにも今の状態で書き直す——でないと、写真を全部外して
            // 離れたのに、前に隠れたときの控えが残り、次に開くと外した写真が戻る。
            // **上げている最中に離れたら消す。** 上げる処理は画面が閉じても続くので、
            // 控えに残した写真はこのあと上がる＝次に開くと二重に投稿される
            if (draftSourceRef.current.uploading) clearOwnDraft();
            else persist();
        };
    }, [clearOwnDraft]);

    const restoreDraft = useCallback(async () => {
        const uid = draftSourceRef.current.userId;
        if (!uid) return;
        const gen = ownerGenRef.current;
        // **今の画面の行き先の置き場だけ読む**（2026-12-10 点検）。普通の画面で書いた写真を
        // 共同アルバム（`?album=`）や「この写真を見て撮影」（`?inspiredBy=`）の画面に戻すと、
        // アルバムに入って仲間に見え、元の写真の作者に通知が届いた（逆向きも同じ取り違え）
        const dest: DraftDest = {
            albumId: draftSourceRef.current.albumId || undefined,
            inspiredBy: draftSourceRef.current.inspiredBy || undefined,
        };
        const d = await readUploadDraft(uid, Date.now(), dest);
        if (!d) return;
        // 読んでいる間に別の人へ入れ替わったら、戻さない
        if (gen !== ownerGenRef.current) return;
        // 中身の行き先が今の画面と食い違う控えは戻さない（置き場で分けてあるが、念のため取り違えない側へ）
        if (draftSlot(d) !== draftSlot(dest)) return;
        // この人の控えがある（戻さなかったとしても、あとで消してよい）
        draftOwnedByRef.current = uid;
        draftOwnedDestRef.current = dest;
        // 読み込み中に選び直していたら、その写真を上書きしない（反映前の一瞬も
        // 下の関数形の setItems で守る）
        const restored: Item[] = d.items.map((it) => ({
            id: makeId(),
            file: it.file,
            preview: URL.createObjectURL(it.file),
            focalPoint: it.focalPoint,
            title: it.title,
            description: it.description,
            location: it.location,
            dateTimeOriginal: it.dateTimeOriginal,
            latitude: it.latitude,
            longitude: it.longitude,
            uploaded: it.uploaded,
            // 控えには読み終えた撮影日・座標が入っている（読み直さない）
            metaRead: true,
            status: "pending",
            progress: 0,
        }));
        // もう選び直していたら上書きしない
        if (draftSourceRef.current.items.length > 0) {
            for (const r of restored) URL.revokeObjectURL(r.preview);
            return;
        }
        setItems((prev) => (prev.length > 0 ? prev : restored));
        setCategory(d.category);
        // **お題のタグは残す**（2026-12-10 点検）。お題から開いた画面（`?tag=`）で控えを戻すと、
        // 控えのタグで丸ごと上書きしてお題のタグが消え、お題に数えられなかった
        setTags(themeTag && !hasTag(d.tags, themeTag) ? toggleTag(d.tags, themeTag) : d.tags);
        setAsOnePost(d.asOnePost);
        // 古い控え（公開範囲を持たない）は全体に公開＝控えた当時の既定と同じ。
        // **広げる方向には当てない**: 控えを読んでいる間に絞った人の選択を、
        // 控えのより広い範囲で上書きしない（どの順で起きても開く方へ倒れない）
        const fromDraft = readAudience(d.audience);
        setAudience((cur) => (audienceRank(fromDraft) < audienceRank(cur) ? cur : fromDraft));
        setArrival({ kind: "draft", count: restored.length });
    }, [themeTag]);

    const shareImportedRef = useRef(false);
    useEffect(() => {
        if (loading || !isAuthenticated || shareImportedRef.current) return;
        shareImportedRef.current = true;
        void (async () => {
            try {
                await importSharedOrDraft();
            } finally {
                // ここから先の「隠れた・離れた」で控えを書いてよい（行き先ごとの置き場へ）
                draftReadyRef.current = true;
            }
        })();
        async function importSharedOrDraft() {
            const gen = ownerGenRef.current;
            const res = await readSharedResult();
            // 読んでいる間に別の人へ入れ替わったら、取り込まない
            if (gen !== ownerGenRef.current) return;
            // **`from=share` は使い終わったら URL から落とす。**
            // 残っていると (a) 戻る・進む・リロードのたびに同じ話をする
            // (b)「受け皿が空」を失敗と呼べない——共有の直後に空なら、
            // それは **Service Worker が保存に失敗した**ということなのに、
            // 「取り込み済みの再表示」と区別が付かなかった（レビュー指摘）。
            // **`history.state` は必ず引き継ぐ**——`replaceState({})` で
            // Next の内部キーを潰し、戻るが `location.reload()` に落ちた
            // 事故がある（`aadd283`）。
            if (fromShare && typeof window !== "undefined") {
                const url = new URL(window.location.href);
                url.searchParams.delete("from");
                window.history.replaceState(window.history.state, "", url.toString());
            }
            // **黙って空の画面にしない。** 共有シートから送ると SW がここへ
            // 飛ばすので、利用者は「送ったのに写真が入っていない」画面を見る。
            // 受け皿を開けない端末（プライベートモード・ストレージ拒否）も、
            // SW が保存に失敗した場合も、見た目は同じ
            if (!res.ok || (fromShare && !res.payload)) {
                if (fromShare) {
                    setArrival({ kind: "shareFailed" });
                }
                return;
            }
            const payload = res.payload;
            if (!payload) {
                // 共有で来たのでなければ、前に控えた書きかけを戻す（#8）
                await restoreDraft();
                return;
            }
            // 空のペイロード（共有シートがファイル無しで来た）も捨てる。
            // 残すと IndexedDB に居座り続ける（他の分岐は必ず消している）。
            if (payload.files.length === 0) {
                await clearSharedPayload();
                return;
            }
            // **負の経過時間は「新しい」にしない**（`public/sw.js` の
            // `isFreshEnough` と同じ判断）。刻んだのも読むのも同じ端末の時計
            // なので、巻き戻すと差が負になって何日前の控えでも通ってしまう
            const age = Date.now() - payload.t;
            const isFresh = age >= 0 && age < 60 * 60 * 1000;
            if (!fromShare && !isFresh) {
                await clearSharedPayload();
                return;
            }
            const imported = await addFiles(payload.files, { title: payload.title, text: payload.text });
            await clearSharedPayload();
            // **受け付けた枚数で言う。** 共有された数で言うと、GIF・画像でない・50MB超を
            // 断った回に「3 枚を取り込みました」と「1件をスキップしました」が並び、
            // 画面に2枚しか無い。1枚も受け付けなかった回は、スキップの文だけにする
            if (imported > 0) setArrival({ kind: "shared", count: imported });
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [fromShare, loading, isAuthenticated]);

    // **プロフィール写真の欄はこの画面から外した**（2026-09-22・最終版モック）。
    // モックの「投稿作成画面」には無く、同じ操作が `/user/profile` に
    // 丸ごとある（アバターもカバーも・presigned URL も同じ
    // `POST /profile/avatar/presigned-url`）。投稿を作る画面に「自分の顔を
    // 変える」欄が同居していたのは、この画面が「マイページ代わり」だった
    // 名残りで、**同じものを二度持っていた**。

    const addFiles = useCallback(async (files: File[], shared?: { title?: string; text?: string }): Promise<number> => {
        setFileError(null);

        const accepted: File[] = [];
        // 弾いたファイルは黙って捨てない。
        // 以前は画像以外を無言で continue していたので、HEIC が読めない端末や
        // 動画を選んだときに「何も起きない」ように見えた（原因が分からない）。
        // 理由ごとに分けて集める。**別々に setFileError していた頃は、
        // あとから出した非画像の警告が「50MBを超える」を上書きしていた**
        // ——落ちた枚数が伝わらず、利用者は「なぜか1枚少ない」まま公開する。
        const notImage: string[] = [];
        const tooLarge: string[] = [];
        // **GIF はここで断る。** 受け口は `accept="image/*"` なので選べるが、
        // `toUploadSafeFile` は GIF を必ず `UnstrippableFileError` にする
        // （アニメーションを保つため再エンコードせず、バイト除去は JPEG だけ）。
        // これまでは**プレビューを見てタイトルまで書いたあと、公開を押して
        // 初めて必ず失敗**していた。断るなら選んだ時点で断る。
        const cannotStrip: string[] = [];
        for (const f of files) {
            if (!f.type.startsWith("image/")) {
                notImage.push(f.name);
                continue;
            }
            if (f.type === "image/gif") {
                cannotStrip.push(f.name);
                continue;
            }
            if (f.size > 50 * 1024 * 1024) {
                tooLarge.push(f.name);
                continue;
            }
            accepted.push(f);
        }
        // 1件ずつ出すと連打になるのでまとめて1つ。理由が2つあれば両方並べる。
        const names = (list: string[]) =>
            list.slice(0, 3).join(locale === "en" ? ", " : "、")
            + (list.length > 3 ? (locale === "en" ? ` and ${list.length - 3} more` : ` ほか${list.length - 3}件`) : "");
        const reasons: string[] = [];
        if (tooLarge.length > 0) {
            reasons.push(locale === "en"
                ? `Over 50MB: ${names(tooLarge)}`
                : `50MBを超えています: ${names(tooLarge)}`);
        }
        if (notImage.length > 0) {
            reasons.push(locale === "en"
                ? `Not photos: ${names(notImage)}`
                : `写真ではありません: ${names(notImage)}`);
        }
        if (cannotStrip.length > 0) {
            reasons.push(`${gifRejectedLabel(locale)}: ${names(cannotStrip)}`);
        }
        if (reasons.length > 0) {
            // **理由を足したら、ここも足す。** 数え漏らすと
            // 「0枚を選べませんでした」になる
            // ——すぐ上のコメントが書いている「落ちた枚数が伝わらない」に戻る
            const skipped = tooLarge.length + notImage.length + cannotStrip.length;
            setFileError(locale === "en"
                ? `${skipped} file(s) couldn't be added.\n${reasons.join("\n")}`
                : `${skipped}枚を選べませんでした。\n${reasons.join("\n")}`);
        }
        if (accepted.length === 0) return 0;
        // 選び直せたので「読み取れませんでした」は下げる
        setArrival((a) => (a?.kind === "shareFailed" ? null : a));

        // 共有シート経由のタイトルは単一ファイルのときのみ適用、テキストは全ファイルの説明に適用
        const sharedTitle = shared?.title?.trim() && accepted.length === 1 ? shared.title.trim() : "";
        const sharedText = shared?.text?.trim() ?? "";

        const newItems: Item[] = accepted.map((file) => ({
            id: makeId(),
            file,
            preview: URL.createObjectURL(file),
            title: sharedTitle,
            description: sharedText,
            location: "",
            status: "pending",
            progress: 0,
        }));
        // **共有シートから取り込んだ写真は判定待ちに入れない**——別のアプリで選んだ写真で、
        // このスポットの画面から来たとは限らない（下書きの復元と同じ扱い）
        if (!shared) for (const it of newItems) spotPendingRef.current.add(it.id);
        setItems((prev) => [...prev, ...newItems]);

        // EXIF を順次抽出（並列）。GPS リバースジオコードはレート制限のため直列。
        //
        // 真偽値ではなく本数で持つ。1回目の解析中に2回目の追加をすると、
        // 短い方の finally が先に false を書いて「公開」が押せるようになり、
        // まだ場所を引けていない写真が location 無しで保存されていた。
        setMetaJobs((n) => n + 1);
        try {
        const exifResults = await Promise.all(
            newItems.map(async (it) => ({ id: it.id, meta: await extractExifFromFile(it.file) }))
        );
        // **スポットから来た回は、その近くで撮った写真の撮影地をスポット名にする**
        // （逆引きより先。逆引きは空の欄にしか書かないので上書きされない）
        // 共有シートから取り込んだ写真は埋めない（判定待ちに入れないのと同じ理由）
        const spotNow = shared ? null : spotRef.current;
        const onSpot = new Set(spotNow
            ? exifResults.filter((r) => coversSpot(spotNow, { location: "", latitude: r.meta.latitude, longitude: r.meta.longitude })).map((r) => r.id)
            : []);
        setItems((prev) => prev.map((it) => {
            const found = exifResults.find((r) => r.id === it.id);
            if (!found) return it;
            return {
                ...it,
                dateTimeOriginal: found.meta.dateTimeOriginal,
                latitude: found.meta.latitude,
                longitude: found.meta.longitude,
                metaRead: true,
                ...(spotNow && onSpot.has(it.id) && !it.location ? { location: spotNow.name } : {}),
            };
        }));

        // GPS → 場所名（Nominatim 1秒/req のため直列）。トグルOFF時はスキップ。
        // state ではなく ref を読む——共有シート経由の呼び出しは
        // マウント時の addFiles を掴んでいるので、state だと復元前の
        // 初期値（true）に張り付く。
        if (gpsAutofillRef.current) {
            for (const r of exifResults) {
                if (leftPageRef.current) break;   // 画面を離れた。続きは投げない
                // **毎回トグルを見る。** 入るときに1回見るだけだと、待っている
                // 途中で切っても止まらず、公開ボタンが解放されない（実測）
                if (!gpsAutofillRef.current) break;
                // スポット名を入れた写真は引かない（Nominatim の1秒を使わない）
                if (onSpot.has(r.id)) continue;
                if (r.meta.latitude !== undefined && r.meta.longitude !== undefined) {
                    const place = await reverseGeocode(r.meta.latitude, r.meta.longitude, locale);
                    if (place) {
                        setItems((prev) => prev.map((it) => (it.id === r.id && !it.location ? { ...it, location: place } : it)));
                    }
                    await new Promise((res) => setTimeout(res, 1100));
                }
            }
        }
        } finally {
            setMetaJobs((n) => Math.max(0, n - 1));
        }
        // 受け付けた枚数（断ったファイルは数えない）。「共有された写真をN枚取り込みました」が使う
        return accepted.length;
    }, [locale]);

    const handleFileSelect = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
        const files = Array.from(e.target.files ?? []);
        if (files.length === 0) return;
        void addFiles(files);
        e.target.value = "";
    }, [addFiles]);

    const updateItem = useCallback((id: string, patch: Partial<Item>) => {
        setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));
    }, []);

    /**
     * 指定したキーの実体を消す（best effort）。
     * 「上げたが使わないもの」の後始末はここに集約する。
     *
     * 消せなくても画面は進める（次に同じ写真を選べば上書きされるし、
     * ここで止めると「消せないから閉じられない」になる）。
     * ただし**消せなかったことは記録する**——`userFetch` は非 2xx でも
     * 投げないので、`catch` に入るのは通信断だけ。403（自分の領域外）や
     * 503（使用中か確認できなかった＝安全側に倒して消さない）は
     * 何も出さずに素通りし、孤児が残ったことに誰も気づけなかった。
     */
    const discardKeys = useCallback(async (keys: string[]) => {
        if (keys.length === 0) return;
        const { userFetch } = await import("../../../lib/utils/api");
        for (const key of keys) {
            try {
                const res = await userFetch("/upload/discard", { method: "DELETE", body: JSON.stringify({ key }) });
                if (!res.ok) log.warn("discard rejected (leaving orphan):", res.status, key);
            } catch (e) {
                log.warn("discard upload failed (leaving orphan):", e);
            }
        }
    }, []);

    /**
     * S3 に上がったが保存に至らなかったキーを片付ける。
     *
     * 投稿は「S3 に上げる → DynamoDB に書く」の2段。保存に失敗した項目を
     * そのまま捨てると**実体だけが S3 に残る**。どの削除経路も DynamoDB の
     * 項目からキーを引くので、項目の無いオブジェクトには誰も手が届かない
     * ——退会しても、写真を消しても残り続ける（原本は GPS 入りのまま
     * 公開URLで取れる）。
     */
    const discardUploaded = useCallback(async (uploaded: Item["uploaded"]) => {
        if (!uploaded) return;
        const keys = [uploaded.key];
        // サムネは別キー。本体だけ消すと 512px WebP が孤児として残る。
        if (uploaded.thumbUrl) {
            try {
                const path = new URL(uploaded.thumbUrl).pathname.replace(/^\//, "");
                if (path.startsWith("uploads/")) keys.push(decodeURIComponent(path));
            } catch { /* URL でなければ諦める */ }
        }
        await discardKeys(keys);
    }, [discardKeys]);

    // 副作用（`/upload/discard` の DELETE）を setItems の updater の中で
    // 呼んでいる。React の規約としては純粋関数であるべきだが、**ここは
    // 意図的にこのまま**にしている:
    //  - React 19 + StrictMode で二重呼び出しを実際に試したが、DELETE は
    //    1回しか飛ばなかった（＝この React では観測できない）
    //  - updater の中なら `prev` が「まだ消していない一覧」なので、
    //    連打しても2回目は項目が見つからず DELETE を投げない。外に出して
    //    ref から引くと、同じ tick の2回目が**古い一覧を見て二重に投げる**
    //    ——直すつもりの症状を自分で作ることになる
    const removeItem = useCallback((id: string) => {
        setItems((prev) => {
            const it = prev.find((x) => x.id === id);
            if (it) {
                try { URL.revokeObjectURL(it.preview); } catch { /* ignore */ }
                // 保存まで通った項目のキーは写真が使っているので触らない
                if (it.status !== "done") void discardUploaded(it.uploaded);
            }
            const rest = prev.filter((x) => x.id !== id);
            // **まとめる回に表紙を外したら、書いた題と説明を次の表紙へ引き継ぐ**（2026-12-10）。
            // 欄は表紙（まだ上げていない写真の先頭）に結んであるので、引き継がないと、
            // 表紙が上げられなかったときに案内どおり「外してから投稿」すると、書いた文が
            // 黙って消えていた。次の表紙に自分の文があるときは上書きしない。
            // 撮影地は写真ごとの GPS から入るので引き継がない（別の場所の名前になりうる）。
            //
            // **引き継ぐのは、外す時点で欄が本当に表紙に結ばれていた回だけ**——画面の
            // `groupMode` と同じ条件（未投稿が2枚以上・上限以内）。`asOnePost` だけで見ると、
            // 上限超えで実際はまとめない回（1枚ずつの投稿）に、1枚目のために書いた題が
            // 2枚目の単独投稿へ黙って付いた（0d8be425 のレビューで再現）。
            // **欄ごとに見る**——共有シートから来た写真は説明（共有の文）を持つので、
            // 「両方空なら」だと書いた題が引き継がれずに消えた
            const isOpen = (x: Item) => x.status === "pending" || x.status === "error";
            const openBefore = prev.filter(isOpen).length;
            const wasGrouped = asOnePost && openBefore > 1 && openBefore <= PHOTO_IMAGES_MAX;
            if (wasGrouped && it && prev.find(isOpen)?.id === id) {
                const next = rest.find(isOpen);
                const title = next && !next.title ? it.title : "";
                const description = next && !next.description ? it.description : "";
                if (next && (title || description)) {
                    return rest.map((x) => (x.id === next.id ? {
                        ...x,
                        ...(title ? { title } : {}),
                        ...(description ? { description } : {}),
                    } : x));
                }
            }
            return rest;
        });
        // 元の写真を載せる1枚を外したなら、次の写真に引き継ぐ（届いていても `saved` 済みなら何もしない）
        inspiredCarrierRef.current.notDelivered(id);
    }, [discardUploaded, asOnePost]);

    /**
     * 元の写真を送ったのに付かなかった（元の写真が非公開・削除・ブロックになった）ことを言う。
     * 「投稿しました」のトーストの2行目に出す。投稿自体は成功している。応答に写真が無い・読めない回は分からないので黙る（`inspiredWasDropped`）
     */
    const checkInspiredDropped = useCallback(async (sent: string, res: Response): Promise<boolean> => {
        try {
            const json = await res.json() as { photo?: unknown } | null;
            return inspiredWasDropped(sent, json?.photo);
        } catch { return false; /* 読めなければ黙る */ }
    }, []);

    const handleUploadAll = useCallback(async (published: boolean) => {
        const pending = items.filter((it) => it.status === "pending" || it.status === "error");
        if (pending.length === 0) return;

        // 前の回が仕掛けた移動を止める。全部上がった直後の 1.5 秒に写真を足して
        // 押し直すと、2回目の途中で前の回のタイマーが画面を移していた
        if (redirectTimerRef.current) { clearTimeout(redirectTimerRef.current); redirectTimerRef.current = null; }
        setUploading(true);
        setRound(pending.map((it) => it.id));
        setReport(null);
        setSaveInDoubt(false);
        setArrival(null);
        setFileError(null);
        track("upload_start", { photo_count: pending.length });
        abortedBySwitchRef.current = false;
        setStopping(false);
        const controller = new AbortController();
        uploadAbortRef.current = controller;
        const { signal } = controller;
        // **押した状態から必ず抜ける。** ここから下で何が投げても `finally` が
        // `uploading` を下ろす。手本にした `StoriesBar` は最初からこの形で、
        // そこだけ借りていなかった（台帳 D-9 もこれで閉じる）
        try {
            // 管理者でもユーザーAPIを使う。管理APIの savePhoto は published を見ずに
            // 常に true で保存するため、「下書き保存」を押しても即公開になっていた
            // （しかも撮影日・サムネURL・代表色・ぼかしも受け取らないので全部捨てられる）。
            // ユーザーAPI側は isAdmin を見て100枚制限だけ免除している。
            const { userFetch, readApiError } = await import("../../../lib/utils/api");
            const apiFetch = userFetch;

            const tagList = tags ? uniqueTags(tags) : undefined;
            /**
             * **1件の投稿にまとめるか。** 2枚以上あるときだけ意味を持つ。
             * 枚数が上限（`PHOTO_IMAGES_MAX`）を超えるときは、まとめずに
             * 今までどおり1枚ずつにする——**黙って11枚目以降を落とさない**
             * （押せないようにボタン側でも止めているが、ここでも見る）
             */
            const groupMode = asOnePost && pending.length > 1 && pending.length <= PHOTO_IMAGES_MAX;
            /** まとめる回に、S3 へ上げ終わったぶんを控える（1枚目が表紙） */
            // 寸法（`width`/`height`）はこの画面が持っていないので送らない
            // ——ビルド（`generate-thumbnails.js`）が埋める
            const group: Array<{
                item: Item; key: string; publicUrl: string; thumbUrl?: string;
                dominantColor?: string | null; blurDataURL?: string | null;
            }> = [];

            let successCount = 0;
            /** 元の写真が付いたかの答え（応答の本文を読む分だけ待つ） */
            let inspiredCheck: Promise<boolean> | null = null;
            // **失敗は別に数える。** やめたときは「上げていない残り」が出るので
            // `pending.length - successCount` は使えない（手を付けていない
            // 写真まで「失敗」に数えてしまう）
            let failCount = 0;
            let firstFailedId: string | undefined;
            let failReason: UploadErrorReason | undefined;   // 計測用（最初の失敗の理由）
            let cancelled = false;
            /** まとめた保存の要求を送ったあとにやめた（サーバーで保存が通っているかもしれない） */
            let stoppedDuringGroupSave = false;
            /** まとめた保存の要求を出して、まだ応答を受け取っていない */
            let groupSaveSent = false;
            /** 保存の要求は出したが、通ったか分からない写真があった（5xx か、応答が来る前の通信断） */
            let inDoubt = false;
            for (const item of pending) {
                // **1枚ごとに見る。** 5枚選んで2枚目でやめたとき、残りを上げ始めない
                if (signal.aborted) { cancelled = true; break; }
                updateItem(item.id, { status: "uploading", progress: 0, error: undefined });
                // **成否を確認できていないキー。** 失敗したらここに残るので
                // catch で消す（残すと誰にも辿れない実体になる）。
                // catch から見える必要があるので try の外に置く
                let reservedKey: string | undefined;
                let reservedThumbKey: string | undefined;
                /** この写真の保存の要求を出した */
                let saveSent = false;
                try {
                    // メタデータを除去できたものだけ上げる（消せない形式は上げない）
                    let uploadFile: File;
                    try {
                        uploadFile = await toUploadSafeFile(item.file);
                    } catch (e) {
                        log.error("could not strip metadata, skipping upload:", e);
                        // **理由ごとに書き分ける。** 以前は全部「この形式は…JPEG か
                        // PNG で保存し直してください」だったが、読めない／大きすぎる
                        // 場合は**形式が正しい JPEG** なので、言われたとおりに
                        // 保存し直しても同じ結果になる（袋小路だった）。
                        updateItem(item.id, { status: "error", error: unstrippableMessage(e, locale) });
                        failCount++; failReason ??= "unsupported_file"; firstFailedId ??= item.id;
                        continue;
                    }
                    updateItem(item.id, { progress: 20 });

                    // 前回この写真の S3 アップロードまでは成功していたら、それを使い回す。
                    //
                    // 以前は失敗のたびに presign を取り直していたので、再試行するたびに
                    // 参照されないオブジェクトが2つ（本体＋サムネ）増えていた。
                    // どの削除経路（写真削除・退会・ストーリー掃除）も DynamoDB の
                    // 項目からキーを引くので、項目の無いオブジェクトには永久に手が届かない。
                    let key = item.uploaded?.key;
                    let publicUrl = item.uploaded?.publicUrl;
                    let thumbUrl = item.uploaded?.thumbUrl;

                    if (!key || !publicUrl) {
                        // **presign と PUT は共有の関数へ。** 差し替え
                        // （`/user/edit`）も同じ手順を通るので、写すと
                        // 片方だけ古くなる（鍵の控え・署名した種別・
                        // 文言の決まりごとは `uploadToS3.ts` に書いてある）
                        const put = await presignAndPut(uploadFile, {
                            signal,
                            startFailed: locale === "en" ? "Could not start sending." : "送信を始められませんでした。",
                            putFailed: UPLOAD_FAILED_MESSAGE,
                            onKeyReserved: (k) => {
                                reservedKey = k;
                                updateItem(item.id, { progress: 40 });
                            },
                            onUploaded: () => { reservedKey = undefined; },
                        });
                        key = put.key;
                        publicUrl = put.publicUrl;
                        // **上がった時点で控える。** `onUploaded` で `reservedKey` を
                        // 下ろしたあと、控えるのがサムネの後（下の 85%）だけだと、
                        // サムネの途中で「やめる」と本体の鍵がどこにも残らず、押し直すと
                        // 新しい鍵で上げ直す＝本体が誰にも辿れない実体になっていた
                        // （2026-12-10 点検）。控えておけば、押し直しは使い回し、
                        // 写真を外せば `removeItem` が消す
                        updateItem(item.id, { uploaded: { key, publicUrl } });
                    }
                    updateItem(item.id, { progress: 70 });

                    // 一覧グリッド用の 512px WebP サムネイルを併せてアップロードする。
                    // グリッドがフル画像（〜1920px）を落とすのが読み込みの遅さの主因。
                    // サムネ生成/アップロードに失敗しても本体の投稿は成立させる。
                    try {
                        if (thumbUrl) throw new SkipThumb(); // 前回上げた分を使う
                        // **縮めた方から作る。** 原寸（24〜48MP）を読み直すと、1枚ごとに
                        // 4回デコードすることになり、iPhone でタブが落ちやすかった（#26）。
                        // 縮めた方は向きも反映済み（または EXIF の向きを残している）
                        const thumb = await createThumbnail(uploadFile);
                        if (thumb) {
                            const thumbPresign = await apiFetch("/upload/presigned-url", {
                                method: "POST",
                                signal,
                                body: JSON.stringify({ fileName: thumb.name, fileType: thumb.type, fileSize: thumb.size }),
                            });
                            if (thumbPresign.ok) {
                                const t = await thumbPresign.json() as { presignedUrl: string; publicUrl: string; key?: string; contentType?: string };
                                // 本体と同じ理由で PUT の前に控える。ここは
                                // 失敗しても「サムネ無しで続行」なので、控えて
                                // いないと **本体が保存できても** その 512px WebP は
                                // 永久に誰も消せない（写真を消しても、退会しても残る）
                                if (t.key) reservedThumbKey = t.key;
                                const thumbPut = await fetch(t.presignedUrl, {
                                    method: "PUT",
                                    body: thumb,
                                    headers: { "Content-Type": t.contentType ?? thumb.type, "Cache-Control": "max-age=31536000" },
                                    signal,
                                });
                                if (thumbPut.ok) {
                                    thumbUrl = t.publicUrl;
                                    reservedThumbKey = undefined;   // 使うので消さない
                                } else if (reservedThumbKey) {
                                    // **`!ok` もここで消す。** 本体の PUT は `!ok` で
                                    // throw して外側の catch が消すが、サムネは
                                    // 「無しで続行」なので投げない——`else` が無かった
                                    // ので、403（署名切れ）や 5xx で上がった実体が
                                    // 誰にも辿れず残っていた。控える意味が半分しか
                                    // 無かった（コメントは全部塞いだように書いていた）
                                    void discardKeys([reservedThumbKey]);
                                    reservedThumbKey = undefined;
                                }
                            }
                        }
                    } catch (e) {
                        // **中断はここで握らない。** サムネの失敗は「無しで続ける」
                        // 設計だが、やめたときまで続けると原寸のデコードを3回と
                        // セッションの待ち（最大10秒）を通ってからようやく止まる
                        if ((e as { name?: string } | null)?.name === "AbortError" || signal.aborted) throw e;
                        if (!(e instanceof SkipThumb)) log.error("thumbnail upload failed (continuing without thumb):", e);
                        // **ここで消す。** サムネの失敗は握って本体の保存へ進むので、
                        // 下の catch には来ない。控えたまま進むと、本体が保存
                        // できても そのサムネだけが誰にも辿れず残る
                        if (reservedThumbKey) {
                            void discardKeys([reservedThumbKey]);
                            reservedThumbKey = undefined;
                        }
                    }
                    // ここまでで S3 には上がっている。保存に失敗しても捨てないよう控える
                    updateItem(item.id, { uploaded: { key, publicUrl, ...(thumbUrl ? { thumbUrl } : {}) }, progress: 85 });

                    // 撮影地座標: GPS自動入力がONのときのみ、約1km精度に丸めて保存
                    const coords = gpsAutofill && item.latitude !== undefined && item.longitude !== undefined
                        ? { lat: Math.round(item.latitude * 100) / 100, lng: Math.round(item.longitude * 100) / 100 }
                        : undefined;

                    // 代表色: グリッドの読み込みプレースホルダーに使う（失敗しても続行）
                    const dominantColor = await extractDominantColor(uploadFile);

                    // ぼかしプレビュー（blur-up 用の極小画像）。失敗しても続行
                    const blurDataURL = await createBlurPlaceholder(uploadFile);

                    // 撮影情報（カメラ・レンズ・絞り等）: 圧縮で EXIF が失われる前に
                    // 元ファイルから抽出して保存する。GPS は含めない（coords で別管理）
                    const cameraExif = await extractCameraExif(item.file);

                    // **重い処理のあとにもう一度見る。** 代表色・ぼかしのデコードと
                    // EXIF の読み取りは、どれも `signal` を見ない。その間に
                    // 押した「やめる」は保存まで効かず、写真が1枚できあがる
                    // （実 `userFetch` はセッション取得に最大10秒使うので、
                    //   保存の口に届いてから止まるのでは遅い）
                    if (signal.aborted) throw new DOMException("cancelled", "AbortError");

                    // **1件にまとめる回は、ここでは保存しない。** 2枚目以降は
                    // `extraImages` として最後の1回の保存に乗せる。
                    // **控えるのは S3 に上がったもの**（`item.uploaded` と同じ
                    // 中身）なので、保存に失敗しても押し直せば使い回せる
                    // ——1枚ずつの経路と同じ扱い
                    if (groupMode) {
                        group.push({ item, key, publicUrl, thumbUrl, dominantColor, blurDataURL });
                        updateItem(item.id, { progress: 90 });
                        continue;
                    }

                    // 元の写真。**投稿のうち1枚だけ**に載せる（`InspiredCarrier`）
                    const inspiredId = inspiredCarrierRef.current.idToSend(item.id, inspired?.id);
                    saveSent = true;
                    const saveResponse = await apiFetch("/upload/save", {
                        method: "POST",
                        signal,
                        body: JSON.stringify({
                            key, publicUrl,
                            published,
                            // 撮影日: EXIF から読み取った日時。年表を「撮った順」で並べるために必須。
                            // 送らないと createdAt（アップロード日）にフォールバックしてしまう。
                            ...(item.dateTimeOriginal ? { date: item.dateTimeOriginal } : {}),
                            title: item.title || undefined,
                            description: item.description || undefined,
                            location: item.location || undefined,
                            category: category || undefined,
                            tags: tagList,
                            ...(coords ? { coords } : {}),
                            // 一覧での切り抜き位置。**動かしていなければ送らない**
                            // ——中央は既定なので、属性を持たない今までの写真と
                            // 同じ形で保存される
                            ...(item.focalPoint ? { focalPoint: item.focalPoint } : {}),
                            ...(dominantColor ? { dominantColor } : {}),
                            ...(blurDataURL ? { blurDataURL } : {}),
                            ...(thumbUrl ? { thumbUrl } : {}),
                            ...(Object.keys(cameraExif).length > 0 ? { exif: cameraExif } : {}),
                            // 共同アルバム（案C）。メンバーでなければサーバーが断る
                            ...(albumId ? { albumId } : {}),
                            // 撮影スポット。撮影スポットの画面から来て**この写真がその近くで、撮影地に名前を含むとき**だけ spotId。
                            // 自動の候補は書かず、本人が切り替えを切ったときだけ外した印（`spotUploadAuto.ts`）
                            ...uploadSpotFields({ target: spot, index: autoIndex, item, off: autoOffFor(autoChoice, dismissal, item.id, autoUploadSpot(autoIndex, item)) }),
                            // この写真を見て撮影（形の合う ID だけ・付くかはサーバーが確かめる）
                            ...(inspiredId ? { inspiredBy: inspiredId } : {}),
                            ...audienceForSave(audience),
                        }),
                    });
                    if (!saveResponse.ok) {
                        // 4xx は確実に保存されていない（次の写真に引き継ぐ）。5xx は届いたか分からないので持ち越す
                        if (inspiredId && saveResponse.status < 500) inspiredCarrierRef.current.notDelivered(item.id);
                        throw new (saveResponse.status >= 500 ? SaveUnclearError : Error)(await readApiError(saveResponse,
                            locale === "en" ? "Could not save the photo." : "写真を保存できませんでした。"));
                    }
                    if (inspiredId) {
                        inspiredCarrierRef.current.saved(item.id);
                        inspiredCheck = checkInspiredDropped(inspiredId, saveResponse);
                    }
                    updateItem(item.id, { status: "done", progress: 100 });
                    successCount++;
                    if (spotIdToSend(spot, item) && published && audience === "everyone") spotPostedRef.current = true;
                    // 残り枚数はマウント時に1回取るだけだった。3枚上げても
                    // 「あと5枚」のままで、押して初めて 403 に戻ってしまう。
                    // 成功した分をその場で引く（取れていない＝null のときは触らない）。
                    setUsedSlots((n) => (n === null ? n : n + 1));
                } catch (err) {
                    log.error(`Upload failed for ${item.file.name}:`, err);
                    // **上げたかもしれない実体を捨てる。** `fetch` が reject した
                    // 場合、本文は上がりきっているかもしれない。上がっていれば
                    // ここで消える。上がっていなくても S3 の DeleteObject は
                    // 成功するので、サーバーは 200 を返す（**404 にはならない**）
                    // ——空振りしても害は無い。消し損ねても画面は進める。
                    const stale = [reservedKey, reservedThumbKey].filter((k): k is string => !!k);
                    // **やめたときは待つ。** 投げっぱなしだと、利用者は DELETE が
                    // 飛ぶ前に離脱できる（タブを閉じる・戻る）——この修正が目的に
                    // している孤児がそのまま残る。手本も `await` している
                    if (stale.length) {
                        // **待つが、待ち続けない。** `discardKeys` は
                        // `userFetch`（セッション最大10秒＋要求20秒）を
                        // キーごとに直列で回すので、返らない回線では
                        // 本体＋サムネで最悪60秒。**その回線こそ「やめる」が
                        // 要る場面**なので、上限を切って画面を先に返す
                        // （要求は投げたまま。捨て損ねても記録は残る）
                        if (signal.aborted) await waitAtMost(discardKeys(stale), CANCEL_DISCARD_WAIT_MS);
                        else void discardKeys(stale);
                    }
                    // **やめたのは失敗ではない。** 中断は利用者の操作なので、
                    // その写真を「エラー」にせず「待ち」に戻して畳む
                    // （ストーリー側と同じ扱い。あちらは下書きごと閉じる）
                    // **`err` は null でも来る。** `(err as {…}).name` と書くと
                    // そこで TypeError になり catch の外へ抜けて `uploading` が
                    // 下りない——「押しても何も起きないボタンだけが残る」状態を、
                    // それを直すための修正で作っていた
                    if ((err as { name?: string } | null)?.name === "AbortError" || signal.aborted) {
                        updateItem(item.id, { status: "pending", progress: 0, error: undefined });
                        cancelled = true;
                        break;
                    }
                    // オフラインの fetch は "Failed to fetch" を投げる。そのまま
                    // 出していたので、画面に英語の技術文字列が並んでいた。
                    // 見せてよいのは、こちらが日本語で組み立てたものだけ
                    const why = saveFailure(err, saveSent, locale);
                    updateItem(item.id, { status: "error", error: why.error });
                    if (why.inDoubt) inDoubt = true;
                    failCount++; failReason ??= uploadErrorReason(err); firstFailedId ??= item.id;
                }
            }

            // **まとめる回は、ここで1回だけ保存する。**
            //
            // 1枚目が表紙（`src`）、2枚目以降が `extraImages`。題・説明・撮影地は
            // 1枚目のものを使う（投稿が1件なので1組しか持てない）。
            //
            // **途中でやめた回は保存しない**——半端な枚数で1件できてしまうと、
            // 「やめた」のに投稿が世に出る。上げ終わったぶんは `item.uploaded` に
            // 残るので、押し直せば使い回せる（1枚ずつの経路と同じ）。
            //
            // **1枚でも落ちた回も保存しない**（2026-12-10 点検）。以前は上がったぶんだけで
            // 1件にしていたので、1枚目が落ちると2枚目が表紙になり、**1枚目に書いた題・
            // 説明・撮影地を捨てて**公開していた（欄は1枚目に結んである）。しかも押し直すと
            // 残りの1枚が別の投稿になり、2件に割れた。
            //
            // **保存しない回は、上げ終わったぶんを「待ち」に戻す。** 戻さないと
            // 「アップロード中」のまま、外すことも数えることもできずに固まり、
            // 押し直すと黙って投稿から抜けていた（やめた回も同じ）。`uploaded` は
            // 残っているので、押し直せば使い回す（表紙も1枚目のまま）
            const groupIncomplete = groupMode && (cancelled || signal.aborted || failCount > 0);
            if (groupIncomplete) {
                for (const g of group) updateItem(g.item.id, { status: "pending", progress: 0 });
            }
            if (groupMode && group.length > 0 && !groupIncomplete) {
                const [cover, ...rest] = group;
                const c = cover.item;
                try {
                    const coords = gpsAutofill && c.latitude !== undefined && c.longitude !== undefined
                        ? { lat: Math.round(c.latitude * 100) / 100, lng: Math.round(c.longitude * 100) / 100 }
                        : undefined;
                    const cameraExif = await extractCameraExif(c.file);
                    // 元の写真。1件にまとめる回は表紙の1回の保存に載せる
                    // **EXIF の読み取り（`signal` を見ない）の間にやめていたら、送らない。**
                    // 元の写真を載せる1枚を決める（`idToSend`）より前に見る——1枚ずつの経路と同じ順
                    if (signal.aborted) throw new DOMException("cancelled", "AbortError");
                    const inspiredId = inspiredCarrierRef.current.idToSend(c.id, inspired?.id);
                    // 送る前にやめた回を「保存されているかも」と言わないための印
                    groupSaveSent = true;
                    const saveResponse = await apiFetch("/upload/save", {
                        method: "POST",
                        signal,
                        body: JSON.stringify({
                            key: cover.key, publicUrl: cover.publicUrl,
                            published,
                            ...(c.dateTimeOriginal ? { date: c.dateTimeOriginal } : {}),
                            title: c.title || undefined,
                            description: c.description || undefined,
                            location: c.location || undefined,
                            category: category || undefined,
                            tags: tagList,
                            ...(coords ? { coords } : {}),
                            ...(c.focalPoint ? { focalPoint: c.focalPoint } : {}),
                            ...(cover.dominantColor ? { dominantColor: cover.dominantColor } : {}),
                            ...(cover.blurDataURL ? { blurDataURL: cover.blurDataURL } : {}),
                            ...(cover.thumbUrl ? { thumbUrl: cover.thumbUrl } : {}),
                            ...(Object.keys(cameraExif).length > 0 ? { exif: cameraExif } : {}),
                            ...(albumId ? { albumId } : {}),
                            // 撮影スポット。1件にまとめる回は表紙の写真で決める（題・撮影地と同じ）
                            ...uploadSpotFields({ target: spot, index: autoIndex, item: c, off: autoOffFor(autoChoice, dismissal, c.id, autoUploadSpot(autoIndex, c)) }),
                            ...(inspiredId ? { inspiredBy: inspiredId } : {}),
                            ...audienceForSave(audience),
                            // **2枚目以降。** サーバーは表紙とまったく同じ厳しさで
                            // 確かめる（`api-user/src/photoImages.ts`）ので、
                            // 通らなかったぶんは黙って落ちる——だから枚数は
                            // こちらでも上限内に収めてある
                            extraImages: rest.map((g) => ({
                                src: g.publicUrl, key: g.key,
                                ...(g.thumbUrl ? { thumbSrc: g.thumbUrl } : {}),
                                ...(g.dominantColor ? { dominantColor: g.dominantColor } : {}),
                                ...(g.blurDataURL ? { blurDataURL: g.blurDataURL } : {}),
                            })),
                        }),
                    });
                    // 応答が来た。2xx・4xx なら通ったか断られたかは分かる。**5xx は分からない**
                    // （API Gateway の 504 でも Lambda 側で保存が通っていることがある・
                    // `notDelivered` を 5xx で呼ばないのと同じ考え）ので、印を残す
                    groupSaveSent = saveResponse.status >= 500;
                    if (!saveResponse.ok) {
                        if (inspiredId && saveResponse.status < 500) inspiredCarrierRef.current.notDelivered(c.id);
                        throw new (saveResponse.status >= 500 ? SaveUnclearError : Error)(await readApiError(saveResponse,
                            locale === "en" ? "Could not save the photo." : "写真を保存できませんでした。"));
                    }
                    if (inspiredId) {
                        inspiredCarrierRef.current.saved(c.id);
                        inspiredCheck = checkInspiredDropped(inspiredId, saveResponse);
                    }
                    for (const g of group) updateItem(g.item.id, { status: "done", progress: 100 });
                    successCount = group.length;
                    if (spotIdToSend(spot, c) && published && audience === "everyone") spotPostedRef.current = true;
                    // **枠は1件ぶんしか減らない**（投稿が1件なので）。
                    // ここを枚数ぶん引くと「あと N 枚」が実際より少なく出る
                    setUsedSlots((n) => (n === null ? n : n + 1));
                } catch (err) {
                    log.error("grouped upload save failed:", err);
                    // **保存の最中に「やめる」を押した回は、失敗にしない。** 1枚ずつの経路と
                    // 同じく「待ち」に戻し、やめた扱いにする。以前は全部を「エラー」にして
                    // 「N 件失敗しました」まで出していた（やめただけなのに）。
                    //
                    // ただし**要求がサーバーに届いて保存まで通っていることがある**（画面からは
                    // 分からない）。同じ表紙のまま押し直せば重複にならない——写真の ID は
                    // 表紙の鍵から決まり（`idFromUploadKey`）、同じ鍵の再送はサーバーが
                    // 成功で返す（`api-user/src/upload.ts`）。**表紙を外したり「まとめる」を
                    // 切ったりしてから押すと、2件目ができうる**ので、やめた文でそう言う
                    if ((err as { name?: string } | null)?.name === "AbortError" || signal.aborted) {
                        for (const g of group) updateItem(g.item.id, { status: "pending", progress: 0, error: undefined });
                        cancelled = true;
                        // 要求を出したあと・応答が来る前にやめた回だけ（送る前にやめた回は、
                        // 何も届いていないので普通の「やめました」でよい）。トークンを
                        // 取り直す待ち（`userFetch` の中）は外から見えないので、その間に
                        // やめた回もこちらに入る——文が「ことがあります」なのはそのため
                        stoppedDuringGroupSave = groupSaveSent;
                    } else {
                        const why = saveFailure(err, groupSaveSent, locale);
                        if (why.inDoubt) inDoubt = true;
                        for (const g of group) updateItem(g.item.id, { status: "error", error: why.error });
                        failCount = group.length; failReason ??= uploadErrorReason(err);
                    }
                }
            }

            // **`signal.aborted` も見る。** `abort()` は決着済みの Promise を
            // 巻き戻せないので、押した時点で保存の応答が届いていた回は
            // `cancelled` が立たず、「アップロードしました」と出してトップへ
            // 移していた（やめたのに遷移する）
            if (cancelled || signal.aborted) {
                // 別の人に入れ替わって止めた回は、新しい人に前の人の話をしない
                if (abortedBySwitchRef.current) { abortedBySwitchRef.current = false; return; }
                // 上げ終わったぶんは残る（画面にも「完了」で出ている）。
                // やめたことだけ伝えて、この画面に留まる（遷移しない）
                if (stoppedDuringGroupSave) {
                    // 押し直す前に確かめてもらう文なので、消えるトーストにしない
                    setSaveInDoubt(true);
                } else {
                    showToast(locale === "en" ? "Stopped sending" : "送るのをやめました", "info", 4000, undefined, undefined,
                        successCount > 0 ? (locale === "en" ? `${successCount} already sent.` : `${successCount}枚は送り終わっています。`) : undefined);
                }
                // **失敗したことは、やめても伝える。** 本当に落ちた写真があった回だけ、その理由が消えていた
                if (failCount > 0) setReport(sendFailureText({ failed: failCount, sent: successCount, total: failCount + successCount, nothingSaved: groupMode, inDoubt, published, offline: isOffline(), locale }));
                return;
            }
            if (failCount > 0) track("upload_error", { reason: failReason ?? "other" });
            if (successCount > 0 && published) track("upload_complete", { photo_count: successCount });
            // 元の写真を付けられなかったか。応答の本文が届かない回線では待ち続けない
            let originalDropped = false;
            if (inspiredCheck) await waitAtMost((inspiredCheck as Promise<boolean>).then((d) => { originalDropped = d; }), CANCEL_DISCARD_WAIT_MS);
            const droppedNote = originalDropped
                ? (locale === "en"
                    ? "The original photo couldn't be attached. It may have been made private or deleted."
                    : "元の写真は付けられませんでした。非公開になったか、削除された可能性があります。")
                : "";
            if (failCount > 0) {
                const text = sendFailureText({ failed: failCount, sent: successCount, total: pending.length, nothingSaved: groupMode, inDoubt, published, offline: isOffline(), locale });
                setReport(droppedNote ? { ...text, note: `${text.note}\n${droppedNote}` } : text);
                // 直す写真を大きく出しておく（まとめる回の欄は1枚目のまま）
                if (firstFailedId) setSelectedId(firstFailedId);
            }
            if (successCount > 0) {
                // **絞った写真はウェブサイトに載らない**（静的サイトにも、ホームの一覧にも
                // 出ない）。言わないと「投稿したのに無い＝失敗した」と読める
                const restricted = published && audience !== "everyone";
                // 全件成功時に遷移（items はループ開始時のクロージャなのでカウントで判定する）。
                // 公開はトップへ、下書きは下書き一覧へ。**絞った写真はトップに出ない**ので、
                // 自分の写真が並ぶプロフィールへ（持ち主には全件見える）
                if (successCount === pending.length) {
                    const done = sentText({ count: successCount, grouped: groupMode, published, audience, locale });
                    showToast(done.message, "success", droppedNote ? 6000 : 4000, undefined, undefined,
                        [done.detail, droppedNote].filter(Boolean).join(locale === "en" ? " " : "") || undefined);
                    // 全部上がったので、書きかけの控えは要らない
                    clearOwnDraft();
                    // **スポットに紐付けて全体に公開した回は、そのスポットの画面へ戻す。**
                    // 静的サイトなので一覧に並ぶのは再ビルドのあと——戻った画面が
                    // `?posted=1` を見て「まだ並んでいない」ことを言う（`SpotGuideClient`）
                    // **絞った回は先に分ける**（`userId` が無くてもスポットの画面へは行かない
                    // ——絞った写真はウェブサイトに載らないので「並びます」は嘘になる）
                    const dest = !published ? ROUTES.DRAFTS
                        : restricted ? (userId ? ROUTES.USER_PROFILE(userId) : "/")
                        : spot && spotPostedRef.current ? `/spots/${spot.slug}?posted=1`
                        : "/";
                    // **画面を離れていたら移さない**（2026-12-10 点検）。上げる処理は画面を
                    // 閉じても続くので、終わったときに別の画面を見ている人を、トップや
                    // 下書き一覧へ勝手に連れて行っていた（離れたときの後片付けはもう
                    // 済んでいて、このタイマーを誰も止めない）。待つ間に離れた回も見る
                    if (!leftPageRef.current) {
                        redirectTimerRef.current = setTimeout(() => {
                            redirectTimerRef.current = null;
                            if (!leftPageRef.current) router.push(dest);
                        }, 1500);
                    }
                }
            }
        } finally {
            setUploading(false);
            setStopping(false);
            uploadAbortRef.current = null;
        }
    }, [items, category, tags, gpsAutofill, locale, router, showToast, updateItem, discardKeys, albumId, asOnePost, clearOwnDraft, audience, userId, spot, inspired, checkInspiredDropped, autoIndex, autoChoice, dismissal]);

    /** 「閉じる」を押したが、まだ投稿していない写真がある */
    const [askingClose, setAskingClose] = useState(false);
    const wide = useIsWide();
    /** このブラウザで開けなかった写真 */
    const [broken, setBroken] = useState<ReadonlySet<string>>(() => new Set());

    /**
     * **押したボタンが消えるとき、フォーカスを次の操作へ渡す。** 渡さないと実ブラウザは `<body>` に落とし、
     * キーボードや読み上げの人は先頭から探し直す。起きる所は2つ:
     * - 「この写真を外す」で最後の1枚を外す → 写真を選ぶ入口へ（残りがあれば、ボタンは同じ場所に残る）
     * - 「投稿する」を押すと「やめる」に替わる → 「やめる」へ。終わったら「投稿する」へ戻す
     *
     * **フォーカスがまだ生きた要素にあるなら動かさない**（別の欄へ移った人を引き戻さない）
     */
    const focusFilesRef = useRef(false);
    const stopBtnRef = useRef<HTMLButtonElement | null>(null);
    const postBtnRef = useRef<HTMLButtonElement | null>(null);
    const focusIsLost = () => {
        const a = document.activeElement as (HTMLElement & { disabled?: boolean }) | null;
        return !a || a === document.body || !a.isConnected || a.disabled === true;
    };
    useEffect(() => {
        if (!focusFilesRef.current) return;
        focusFilesRef.current = false;
        if (focusIsLost()) document.querySelector<HTMLElement>("#files-input")?.focus({ preventScroll: true });
    }, [items]);
    /** 見ている写真を外し、となりの写真を出す（先頭へ戻さない） */
    const removeSelected = (id: string) => {
        const at = items.findIndex((i) => i.id === id);
        setSelectedId((items[at + 1] ?? items[at - 1])?.id ?? null);
        if (items.length === 1) focusFilesRef.current = true;
        removeItem(id);
    };
    const focusWasUploadingRef = useRef(false);
    useEffect(() => {
        const was = focusWasUploadingRef.current;
        focusWasUploadingRef.current = uploading;
        if (uploading === was || !focusIsLost()) return;
        const el = uploading ? stopBtnRef.current : postBtnRef.current;
        if (el && !el.disabled) el.focus({ preventScroll: true });
    }, [uploading]);

    // 権限が無い人はログイン画面へ送り返さない（/login が押し返して往復する）
    if (gate === "no-group") return <MemberOnlyNotice locale={locale} />;
    // **送り返さないと決めた回は、画面も出す。** ここでスピナーに落とすと
    // 「取り込んだ写真を消さない」ために送り返さなかった意味が無い
    // （見えないまま止まるだけで、選び直すのと同じことになる）
    if (gate === "anonymous" && !holdingWork) return <UploadGuest locale={locale} />;
    if (gate !== "ok" && !holdingWork) return <UploadBones locale={locale} />;

    const pendingCount = items.filter((i) => i.status === "pending" || i.status === "error").length;
    /** 撮影日と座標（EXIF）をまだ読んでいる写真がある（下書き保存はこれを待つ） */
    const exifPending = items.some((i) => (i.status === "pending" || i.status === "error") && !i.metaRead);
    /**
     * 1件にまとめるには多すぎるか。**まとめずに1枚ずつへ倒す**——
     * ここで黙って先頭10枚だけにすると、11枚目以降が消えたことに
     * 気づけない（保存は成功して、あとで開くと足りない）
     */
    const tooManyToGroup = pendingCount > PHOTO_IMAGES_MAX;
    /** 「この3枚を…」の数。送っている間も、押したときの枚数のまま言う */
    const groupable = uploading ? round.length : pendingCount;
    /** 押したときに1件の投稿になるか（ボタンの文言に出す） */
    const willBeOnePost = pendingCount <= 1 || (asOnePost && !tooManyToGroup);
    const isJa = locale !== "en";
    /** 帯の2行目。**まとめる回は表紙で決まる**ので1件ぶんで言う */
    const spotSummary = (target: SpotUploadTarget): string => {
        const waiting = items.filter((i) => i.status !== "done");
        if (waiting.length === 0) {
            return isJa ? "この観光スポットの写真として投稿します。" : "Your photos will be posted to this spot.";
        }
        if (asOnePost && waiting.length > 1 && waiting.length <= PHOTO_IMAGES_MAX) {
            return spotIdToSend(target, waiting[0])
                ? (isJa ? "この投稿を観光スポットのページに載せます。" : "This post will appear on the spot's page.")
                : (isJa ? "1枚目が離れた場所の写真か、撮影地に観光スポットの名前が無いため、載せません。" : "Not shown on the spot's page: the first photo is far away, or its place doesn't include the spot's name.");
        }
        const linked = waiting.filter((i) => spotIdToSend(target, i)).length;
        if (linked === waiting.length) {
            return isJa ? `${linked}枚を観光スポットのページに載せます。` : `${linked} photo(s) will appear on the spot's page.`;
        }
        return isJa
            ? `${waiting.length}枚中${linked}枚を載せます。離れた場所の写真と、撮影地に観光スポットの名前が無い写真は載せません。`
            : `${linked} of ${waiting.length} will appear on the spot's page. Photos taken far away, or without the spot's name in the place, won't.`;
    };

    /** サムネで選んでいる写真（ヒーローに出る）。消えた ID・未設定のときは先頭 */
    const selected: Item | undefined = items.find((i) => i.id === selectedId) ?? items[0];
    /** 読み上げる名前に入れる「何枚目か」。1 始まり */
    const selectedNo = selected ? items.findIndex((i) => i.id === selected.id) + 1 : 0;

    /**
     * **まとめる回に、題・説明・撮影地が実際に保存される1枚。**
     *
     * `handleUploadAll` は `pending`（まだ上げていない写真）の**先頭**を表紙に
     * して、その1枚の題・説明・撮影地を投稿に載せる（投稿が1件なので1組しか
     * 持てない）。前の画面は全部の欄が同時に見えていたので気づけたが、
     * **1枚ぶんしか描かない今の形では、3枚目に書いたキャプションが黙って
     * 捨てられる**（レビューで出た）。だから**まとめる回は欄も表紙の1枚に
     * 固定する**——ヒーローはサムネで選んだ写真のまま切り替わる。
     *
     * 「1枚目」と決め打ちにしない。1枚目が上げ終わっている（`done`）回は、
     * 表紙になるのは**次に残っている写真**なので、番号も数え直す。
     */
    const coverItem = items.find((i) => i.status === "pending" || i.status === "error");
    const groupMode = asOnePost && pendingCount > 1 && !tooManyToGroup;
    const editing: Item | undefined = groupMode ? (coverItem ?? selected) : selected;
    editingIdRef.current = editing?.id ?? null;
    /**
     * いま編集している写真に自動で選んだ撮影スポット（板 UploadIOS の切り替え）。撮影スポットの画面から来て
     * その写真が付くときは帯が受け持つので出さない
     */
    const editingAutoSpot = (() => {
        if (!editing || spotIdToSend(spot, editing)) return null;
        const id = autoUploadSpot(autoIndex, editing);
        const name = id ? autoIndex?.names.get(id) : undefined;
        if (!id || !name) return null;
        return { itemId: editing.id, name, on: autoOffFor(autoChoice, dismissal, editing.id, id) !== true };
    })();
    const editingNo = editing ? items.findIndex((i) => i.id === editing.id) + 1 : 0;
    /** 保存は全体の字数で切る。入力は塞がない（塞ぐと、サーバーが受ける字まで書けない） */
    const descriptionError = editing && editing.description.trim().length > DESC_STRING_MAX
        ? (isJa ? `${editing.description.trim().length - DESC_STRING_MAX}字多いです。\n${DESC_STRING_MAX}字を超えた分は保存されません。`
            : `${editing.description.trim().length - DESC_STRING_MAX} characters over.\nAnything past ${DESC_STRING_MAX} won't be saved.`)
        : null;
    /**
     * 大きく出していない写真の、長すぎる説明。別々に投稿する回は全部の説明が保存されるので、
     * 見えていない分も言う（共有シートの文は全部の写真に入る）。まとめる回は1枚目しか使わない
     */
    const longElsewhere = groupMode ? [] : items.flatMap((it, i) => {
        const over = it.description.trim().length - DESC_STRING_MAX;
        return it.status !== "done" && it.id !== editing?.id && over > 0 ? [{ no: i + 1, over }] : [];
    });
    /** 上げ終わった写真の欄は触らせない（サーバーの値と食い違う） */
    const fieldsLocked = uploading || editing?.status === "done";

    /** この画面を閉じる。履歴が無いとき（共有シートから直接開いた回）だけトップへ */
    const leave = () => {
        if (typeof window !== "undefined" && window.history.length > 1) router.back();
        else router.push(ROUTES.HOME);
    };
    /** 送っている間は「閉じる」を出さない（「やめる」だけ）ので、ここへは来ない */
    const closeComposer = () => { if (pendingWork) setAskingClose(true); else leave(); };

    const count = items.length;
    const mypageHref = userId ? ROUTES.USER_PROFILE(userId) : ROUTES.HOME;
    const limitText = PHOTO_LIMIT_PER_USER.toLocaleString("en-US");
    /** 開けない写真の理由。1文目を題、残りを説明にする */
    const cannotOpen = unstrippableMessage(new UnstrippableFileError("", "undecodable"), locale).split(isJa ? /(?=壊れて)/ : /(?=It may)/);
    const failed = items.filter((i) => i.status === "error");

    /** いま送っている回の進み。まとめる回は S3 へ送り終えた時点（90%）で1枚と数える */
    const inRound = round.map((id) => items.find((i) => i.id === id)).filter((i): i is Item => !!i);
    const isSent = (i: Item) => i.status === "done" || (i.status === "uploading" && i.progress >= 90);
    const sentCount = inRound.filter(isSent).length;
    const sentRatio = inRound.length === 0 ? 0
        : inRound.reduce((n, i) => n + (isSent(i) ? 100 : i.status === "uploading" ? i.progress : 0), 0) / inRound.length;

    const showStates = uploading || items.some((i) => i.status === "done" || i.status === "error");
    /** 小さい写真の下の1語。まとめる回に落ちたときの、送り終えている写真も「済み」 */
    const stateOf = (it: Item): "done" | "error" | "sending" | "waiting" | null => {
        if (!showStates) return null;
        if (it.status === "error") return "error";
        if (isSent(it)) return "done";
        if (it.status === "uploading") return "sending";
        if (uploading) return "waiting";
        // 別々の投稿では「投稿まで済んだ」だけが済み（送り終えただけの写真は、まだ投稿していない）
        return it.uploaded && willBeOnePost ? "done" : null;
    };

    const closeButton = (
        <button type="button" onClick={closeComposer} className={BACK_BTN} style={{ touchAction: "manipulation" }}>
            <XMarkIcon aria-hidden="true" className="w-4 h-4" />
            {isJa ? "閉じる" : "Close"}
        </button>
    );
    const progressText = (
        <p role="status" className="m-0 min-w-0 text-[15px] leading-5 font-semibold tabular-nums">
            {isJa ? "写真を送っています" : "Sending photos"}<span className="ml-3">{sentCount}/{inRound.length}{isJa ? "枚" : ""}</span>
        </p>
    );
    const progressLine = (
        <div aria-hidden="true" className="absolute inset-x-0 bottom-0 h-1 bg-white/12">
            <div className="h-full bg-accent transition-[width]" style={{ width: `${sentRatio}%` }} />
        </div>
    );
    /**
     * **送っている間はここが「やめる」になる。** S3 への PUT は素の `fetch` なので、応答が返らない回線では
     * これが無いとリロード以外に出る手段が無い（しかも S3 に孤児が残る）
     */
    const stopButton = (
        <button
            type="button"
            ref={stopBtnRef}
            onClick={() => {
                if (stopping) return;
                setStopping(true);
                uploadAbortRef.current?.abort(new DOMException("cancelled", "AbortError"));
            }}
            // `disabled` にしない。実ブラウザは focus 中の要素が disabled になると blur する
            aria-disabled={stopping}
            // 「投稿する」を Enter で押すとフォーカスがここへ移るので、押しっぱなしの Enter で止めない
            onKeyDown={(e) => { if (e.repeat && e.key === "Enter") e.preventDefault(); }}
            className={`flex-none inline-flex items-center justify-center ${BTN_LINE} hover:bg-white/10 transition-colors aria-disabled:opacity-40 ${FOCUS_RING}`}
            style={{ touchAction: "manipulation" }}
        >
            {stopping ? (isJa ? "止めています…" : "Stopping…") : (isJa ? "やめる" : "Stop")}
        </button>
    );
    /** 写真のある画面の主の操作なので白。情報を読む数秒は、撮影日と撮影地が入る前に投稿させない */
    const postButton = count > 0 && (
        <button
            type="button"
            ref={postBtnRef}
            onClick={() => handleUploadAll(true)}
            disabled={metaLoading || pendingCount === 0}
            className={wide ? WHITE_BTN_WIDE : WHITE_BTN}
            style={{ touchAction: "manipulation" }}
        >
            {metaLoading
                ? (isJa ? "情報を読んでいます…" : "Reading photo info…")
                : willBeOnePost
                    ? (isJa ? "投稿する" : "Post")
                    : (isJa ? `${pendingCount}件を投稿する` : `Post ${pendingCount} items`)}
        </button>
    );
    /**
     * 必須の欄は無い。**地名の引き当ては待たない**（あとで編集画面で足せる）が、**撮影日と座標（EXIF）の
     * 読み取りは待つ**——読む前に押すと送らずに保存し、画面に出た撮影日と食い違った（2026-12-10 点検）
     */
    const draftButton = count > 0 && !uploading && (
        <button
            type="button"
            onClick={() => handleUploadAll(false)}
            disabled={pendingCount === 0 || exifPending}
            className={`flex-none inline-flex items-center justify-center ${BTN_LINE} ${wide ? "min-h-[50px]" : ""} hover:bg-white/10 transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${FOCUS_RING}`}
            style={{ touchAction: "manipulation" }}
        >
            {isJa ? "下書きに保存する" : "Save as draft"}
        </button>
    );
    const addToHome = <div className={`${PAGE_BOX} empty:hidden lg:pt-6`}><AddToHomeScreenHint /></div>;

    /** 題の下に並べる知らせ。押したボタンのすぐ下なので、起きた事と次にする事がここで分かる */
    const notices = (
        <div ref={noticesRef} className={`${PAGE_BOX} scroll-mt-[calc(env(safe-area-inset-top,0px)+72px)] lg:scroll-mt-36 flex flex-col gap-2 pb-4 lg:pb-0 lg:pt-6 empty:hidden`}>
            {report && failed.length > 0 && <SendError message={report.message} note={report.note} testId="upload-report" className="mb-2" />}
            {holdingWork && <SignedOutBand isJa={isJa} />}
            {saveInDoubt && <SaveInDoubtBand isJa={isJa} mypageHref={mypageHref} />}
            {arrival && (arrival.kind === "shareFailed" || count > 0) && <ArrivalBand arrival={arrival} isJa={isJa} />}
            {/* **観光スポットの頁から来たとき。** 載るのは近くで撮った写真だけなので、何枚が載るかも実数で言う */}
            {spot && (
                <OriginCard testId="upload-spot-banner" lead={<MapPinIcon aria-hidden="true" className="flex-none w-5 h-5 text-accent" />}
                            eyebrow={isJa ? "観光スポット" : "Spot"} title={spot.name} note={spotSummary(spot)}
                            action={isJa ? "外す" : "Remove"} actionLabel={isJa ? `観光スポット「${spot.name}」を外す` : `Remove ${spot.name}`}
                            onAction={removeSpot} disabled={uploading} />
            )}
            {!spot && spotFailed && (
                <OriginCard testId="upload-spot-banner" lead={<ExclamationTriangleIcon aria-hidden="true" className="flex-none w-5 h-5 text-accent" />}
                            note={isJa ? "観光スポットの情報を読み込めませんでした。このまま投稿すると、観光スポットのページには載りません。"
                                : "Couldn't load the spot. Photos posted now won't appear on its page."}
                            action={isJa ? "閉じる" : "Dismiss"} onAction={removeSpot} disabled={uploading} />
            )}
            {/* **「この写真を見て撮りに行く」から来たとき。** 元の写真を小さく見せ、「外す」で普通の投稿に戻せる */}
            {inspired && (
                <OriginCard testId="upload-inspired"
                            lead={
                                // eslint-disable-next-line @next/next/no-img-element
                                <img src={publicImageUrl(inspired.thumb)} alt="" loading="lazy" decoding="async"
                                     className="flex-none w-11 h-11 rounded-lg object-cover bg-surface-2" />
                            }
                            eyebrow={isJa ? "この写真を見て撮影" : "Inspired by this photo"}
                            title={getLocalized(inspired.title, isJa ? "ja" : "en")
                                || getLocalized(inspired.title, isJa ? "en" : "ja")
                                || inspired.location
                                || (isJa ? "無題" : "Untitled")}
                            note={(inspired.location || inspired.displayName)
                                ? <SpacedParts parts={[inspired.location, inspired.displayName && (isJa ? `${inspired.displayName}さんの写真` : `Photo by ${inspired.displayName}`)]} />
                                : undefined}
                            action={isJa ? "外す" : "Remove"} actionLabel={isJa ? "元の写真を外す" : "Remove the original photo"}
                            onAction={removeInspired} disabled={uploading} />
            )}
        </div>
    );

    /** 残り枚数。取れていなければ何も出さない（推測した数字は見せない）。全部使った回は札が言う */
    const slotsLeft = remainingSlots !== null && (remainingSlots > 0
        ? <p className="m-0 text-xs leading-4 text-text-3 tabular-nums">{isJa
            ? `あと${remainingSlots.toLocaleString("en-US")}枚投稿できます（1人${limitText}枚まで）。`
            : `You can post ${remainingSlots.toLocaleString("en-US")} more (up to ${limitText} per person).`}</p>
        : count > 0
            ? <SendError className="text-xs" message={isJa ? `上限の${limitText}枚に届きました。写真を削除すると、また投稿できます。` : `You've reached the ${limitText}-photo limit. Delete a photo to make room.`} />
            : null);

    /** 選んだ瞬間に効く設定なので、写真を選ぶ前から見せる */
    const gpsSwitch = (
        <div>
            <SwitchRow
                label={isJa ? "写真の位置情報から撮影地を入れる" : "Fill in the place from the photo's location"}
                detail={isJa ? <>自動で入るのは市区町村までです。<br className="lg:hidden" />場所の名前は書き足せます。</> : "Only the city is filled in. You can add the name of the place."}
                on={gpsAutofill} onToggle={toggleGpsAutofill} disabled={uploading}
            />
            {gpsSaveFailed && (
                <SendError className="mt-2" message={isJa ? "この端末に設定を保存できませんでした。" : "This device couldn't save the setting."}
                           note={isJa ? "今はオフになっています。次に開いたときは、もう一度確かめてください。" : "It's off for now. Check it again next time you open this page."} />
            )}
        </div>
    );

    return (
        <main className="min-h-screen bg-bg text-white pb-16" data-post-bar="">
            {/* ── 上の行 ── 共通の上の帯は流し（globals の `data-post-bar`）、この行だけを貼り付ける。
                時計のぶんは、行の上に塗りを足して空ける（頁の先頭では共通の帯の下に隠れる） */}
            {wide ? (
                <>
                    <div className={`${PAGE_BOX} flex items-center h-16`}>{!uploading && closeButton}</div>
                    <div className={`${STICKY_ROW} ${count > 0 ? "sticky" : "relative"}`}>
                        <div className={PAGE_BOX}>
                            <div className="flex items-end justify-between gap-6 py-6 pt-3 border-b border-line">
                                <div className="min-w-0">
                                    <h1 className={POST_H1}>{UPLOAD_TITLE[isJa ? "ja" : "en"]}</h1>
                                    <p className="m-0 mt-2 text-[15px] leading-[22px] text-text-2">{isJa ? "タイトルや撮影地は、書かなくても投稿できます。" : "A title and a place are optional."}</p>
                                </div>
                                <div className="flex items-center gap-3">
                                    {uploading ? <>{progressText}{stopButton}</> : <>{draftButton}{postButton}</>}
                                </div>
                            </div>
                        </div>
                        {uploading && progressLine}
                    </div>
                    {addToHome}
                </>
            ) : (
                <>
                    <div className={`${STICKY_ROW} sticky flex items-center justify-between gap-3 h-14 pr-4 border-b border-line ${uploading ? "pl-4" : "pl-1"}`}>
                        {uploading ? <>{progressText}{stopButton}{progressLine}</> : <>{closeButton}{postButton}</>}
                    </div>
                    <div className="pt-5">{addToHome}</div>
                    <div className={`${PAGE_BOX} pb-4`}><h1 className={POST_H1}>{UPLOAD_TITLE[isJa ? "ja" : "en"]}</h1></div>
                </>
            )}
            {notices}

            {!selected || !editing ? (
                <div className={PAGE_BOX}>
                    <div className="lg:mx-auto lg:mt-10 lg:max-w-[560px]">
                        <PickCard onPick={handleFileSelect} isJa={isJa} full={remainingSlots === 0} mypageHref={mypageHref} />
                        {fileError && <SendError message={fileError} testId="upload-skipped" className="mt-3" />}
                        {slotsLeft && <div className="mt-1.5">{slotsLeft}</div>}
                        <div className="mt-3">{gpsSwitch}</div>
                        <WhatComesNext isJa={isJa} />
                    </div>
                </div>
            ) : (
                <div className={POST_GRID}>
                    <div>
                        {/* ── 写真 ── 上に載せるのは白い枠だけ。字と操作は下に出す */}
                        <div className="overflow-hidden lg:rounded-xl">
                            <CropFramePicker
                                key={selected.preview}
                                src={selected.preview}
                                label={isJa ? "小さく切って出すときの範囲。白い枠を動かして決められます" : "The area kept when the photo is cropped small. Drag the white frame to choose it"}
                                focalPoint={selected.focalPoint}
                                onChange={uploading ? undefined : (focalPoint) => updateItem(selected.id, { focalPoint })}
                                onLoadError={() => setBroken((cur) => new Set(cur).add(selected.id))}
                                // このブラウザで開けない写真（PC の Chrome で選んだ HEIC など）。送る前に理由を出す
                                fallback={
                                    <div className="flex flex-col items-center gap-3 min-h-40 px-6 py-10 bg-surface text-center">
                                        <PhotoIcon aria-hidden="true" className="text-text-3" strokeWidth={1.4} style={{ width: 40, height: 40 }} />
                                        <p className="m-0 text-[15px] leading-[22px] font-semibold">{cannotOpen[0].replace(/[。.]\s*$/, "")}</p>
                                        <p className="m-0 max-w-[420px] text-sm text-text-2 [word-break:auto-phrase] [text-wrap:pretty]">{cannotOpen[1]}</p>
                                    </div>
                                }
                            />
                        </div>
                        <div className={PHOTO_SIDE}>
                            {/* 送れなかった理由は写真のすぐ下。読み上げの割り込みは上の1回だけにする（50枚落ちると50回鳴る） */}
                            {failed.length > 0 && (
                                <ul className="list-none m-0 mt-3 p-0 flex flex-col gap-1">
                                    {failed.map((it) => (
                                        <li key={it.id} className="flex items-start gap-2 text-sm leading-[18px] text-danger">
                                            <ExclamationTriangleIcon aria-hidden="true" className="flex-none w-4 h-4 mt-px" />
                                            <span className="min-w-0 break-words [word-break:auto-phrase]">
                                                {isJa ? `${items.indexOf(it) + 1}枚目: ` : `Photo ${items.indexOf(it) + 1}: `}{it.error ?? (isJa ? "送れませんでした" : "Couldn't be sent")}
                                            </span>
                                        </li>
                                    ))}
                                </ul>
                            )}
                            <div className="mt-1 flex items-center justify-between gap-3 min-h-[44px]">
                                <p className="m-0 flex-none text-sm font-semibold tabular-nums">{isJa ? `${count}枚中 ${selectedNo}枚目` : `Photo ${selectedNo} of ${count}`}</p>
                                {uploading ? (
                                    <p className="m-0 text-xs text-text-3 text-right">{isJa ? "送り終わるまで、内容は変えられません。" : "You can't make changes until this finishes."}</p>
                                ) : (
                                    <button type="button" onClick={() => removeSelected(selected.id)}
                                            className={`flex-none inline-flex items-center min-h-[44px] text-sm text-text-2 hover:text-white rounded ${FOCUS_RING}`} style={{ touchAction: "manipulation" }}>
                                        {isJa ? "この写真を外す" : "Remove this photo"}
                                    </button>
                                )}
                            </div>
                            {!broken.has(selected.id) && <p className="m-0 text-xs leading-4 text-text-3">
                                {isJa ? <>小さく切って出すときは、白い枠の中が出ます。枠は<span className="lg:hidden">指で</span>動かせます。</> : "When the photo is cropped small, the area inside the white frame is shown. You can move it."}
                            </p>}

                            {/* 小さい写真は選ぶだけ。外すのは上の「この写真を外す」1か所 */}
                            <div className="-mx-1 mt-3 flex items-start gap-2 overflow-x-auto p-1 pb-2" role="group" aria-label={isJa ? "選んだ写真" : "Selected photos"}>
                                {items.map((it, i) => {
                                    const state = stateOf(it);
                                    return (
                                        <div key={it.id} className="flex-none w-[64px]">
                                            <button
                                                type="button"
                                                onClick={() => setSelectedId(it.id)}
                                                aria-current={it.id === selected.id}
                                                aria-label={isJa ? `${i + 1}枚目を選ぶ` : `Select photo ${i + 1}`}
                                                aria-describedby={state ? `photo-state-${it.id}` : undefined}
                                                className="block w-[64px] h-[80px] rounded-md overflow-hidden bg-surface-2 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-white"
                                                style={{ touchAction: "manipulation", ...(it.id === selected.id ? { boxShadow: "0 0 0 2px #000, 0 0 0 4px var(--color-accent)" } : {}) }}
                                            >
                                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                                <img src={it.preview} alt="" className="w-full h-full object-cover" onError={(e) => { e.currentTarget.style.visibility = "hidden"; }} />
                                            </button>
                                            {state && (
                                                <div id={`photo-state-${it.id}`} className="relative pt-2 flex items-center justify-center gap-0.5 text-xs leading-4">
                                                    {state === "sending" && (
                                                        <span aria-hidden="true" className="absolute inset-x-0 top-[3px] h-1 bg-white/12">
                                                            <span className="block h-full bg-accent transition-[width]" style={{ width: `${it.progress}%` }} />
                                                        </span>
                                                    )}
                                                    <PhotoState state={state} isJa={isJa} />
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                                {!uploading && <AddPhotosTile onPick={handleFileSelect} isJa={isJa} />}
                            </div>
                            {fileError && <SendError message={fileError} testId="upload-skipped" className="mt-2" />}
                            {longElsewhere.length > 0 && (
                                <SendError testId="upload-long-elsewhere" className="mt-2"
                                    message={isJa
                                        ? `${longElsewhere.map((l) => `${l.no}枚目の説明が${l.over}字多いです。`).join("\n")}\n${DESC_STRING_MAX}字を超えた分は保存されません。`
                                        : `${longElsewhere.map((l) => `Photo ${l.no}: description is ${l.over} characters over.`).join("\n")}\nAnything past ${DESC_STRING_MAX} won't be saved.`} />
                            )}
                            {!uploading && (
                                <div className="mt-2 flex flex-col items-start gap-x-4 gap-y-1.5 lg:flex-row lg:items-center">
                                    <CameraButton onPick={handleFileSelect} isJa={isJa} />
                                    {slotsLeft}
                                </div>
                            )}

                            {/* **1件の投稿にまとめる**（既定はオフ＝N枚選ぶと N件の投稿）。2枚以上あるときだけ */}
                            {(pendingCount > 1 || (uploading && inRound.length > 1)) && (
                                <div className={`mt-4 ${CARD} pt-2 pb-3.5`}>
                                    <SwitchRow
                                        strong
                                        label={isJa ? `この${groupable}枚を1件の投稿にまとめる` : `Post these ${groupable} photos as one post`}
                                        on={asOnePost && groupable <= PHOTO_IMAGES_MAX}
                                        onToggle={() => setAsOnePost((v) => !v)}
                                        disabled={uploading || groupable > PHOTO_IMAGES_MAX}
                                        detail={groupable > PHOTO_IMAGES_MAX
                                            ? (isJa ? `1件に入れられるのは${PHOTO_IMAGES_MAX}枚までです（${groupable}枚を選んでいます）。`
                                                : `One post can hold up to ${PHOTO_IMAGES_MAX} photos (${groupable} selected).`)
                                            : asOnePost
                                                ? (isJa ? `タイトル、説明、撮影地は1枚目のものを使います。1件に入るのは${PHOTO_IMAGES_MAX}枚までです。`
                                                    : `The title, description, and place come from the first photo. Up to ${PHOTO_IMAGES_MAX} photos per post.`)
                                                : (isJa ? "1枚ずつ別々の投稿になります。" : "Each photo becomes its own post.")}
                                    />
                                </div>
                            )}
                        </div>

                        {/* ── 撮影地 ── 写真から入る物と、その切り替えを1か所に */}
                        <section aria-labelledby="post-place" className={`${PHOTO_SIDE} mt-10 lg:mt-12`}>
                            <SectionHead id="post-place" eyebrow={isJa ? "どこで撮ったか" : "Where you took it"} title={isJa ? "撮影地" : "Place"} className="mb-4" />
                            <label htmlFor="post-location" className={FIELD_LABEL_CLASS}>{isJa ? "撮影地（任意）" : "Place (optional)"}</label>
                            <datalist id="own-locations">{ownValues.locations.map((v) => <option key={v} value={v} />)}</datalist>
                            <div className="flex items-center gap-2 min-h-12 pl-[14px] rounded-field bg-surface-2 border border-line-strong focus-within:border-white/30 transition-colors">
                                <MapPinIcon aria-hidden="true" className="flex-none w-5 h-5 text-accent" />
                                <input
                                    id="post-location"
                                    type="text"
                                    value={editing.location}
                                    onChange={(e) => updateItem(editing.id, { location: e.target.value })}
                                    maxLength={LOCATION_MAX}
                                    // 見えているラベルの語を名前に含める（音声操作は見えている言葉で当てる）
                                    aria-label={isJa ? `${editingNo}枚目の撮影地（任意）` : `Place of photo ${editingNo} (optional)`}
                                    placeholder={isJa ? "例: 山口県 長門市" : "e.g. Nagato, Yamaguchi"}
                                    className="flex-1 min-w-0 h-11 bg-transparent text-white placeholder:text-text-3 focus:outline-none disabled:opacity-60"
                                    list="own-locations"
                                    style={POST_FIELD_STYLE}
                                    disabled={fieldsLocked}
                                />
                                {editing.location
                                    ? <ClearButton label={isJa ? "撮影地を空にする" : "Clear the place"} onClick={() => updateItem(editing.id, { location: "" })} disabled={fieldsLocked} />
                                    : <span className="w-2" />}
                            </div>
                            {/* iPhone のカメラで撮った写真は、iOS が位置情報を外して渡す。黙っていると、
                                自動入力が壊れているのか写真に無いのか分からない。撮影地を書けば消える */}
                            {gpsAutofill && !editing.location && editing.metaRead && editing.status !== "done"
                                && (editing.latitude === undefined || editing.longitude === undefined) && (
                                <p role="status" data-testid="upload-no-gps" className="m-0 mt-2 flex items-start gap-2 text-sm leading-[18px] text-text-2">
                                    <InformationCircleIcon aria-hidden="true" className="flex-none w-4 h-4 mt-px text-accent" />
                                    <span className="[word-break:auto-phrase]">{isJa
                                        ? "写真に位置情報が無いので、撮影地は入れていません。この画面で撮った写真は、位置情報が外れていることがあります。"
                                        : "This photo has no location data, so the place wasn't filled in. Photos taken from this screen often have it removed."}</span>
                                </p>
                            )}
                            {editing.dateTimeOriginal && (
                                <p className="m-0 mt-2 flex items-center gap-1.5 text-xs leading-4 text-text-3 tabular-nums">
                                    <CalendarIcon aria-hidden="true" className="flex-none w-4 h-4" />
                                    {/* 保存されている通りに出す。toLocaleDateString だと UTC より西の端末で1日前が出る */}
                                    {isJa ? `撮影日 ${formatStoredDateTime(editing.dateTimeOriginal, "ja")}（写真から）` : `Taken ${formatStoredDateTime(editing.dateTimeOriginal, "en")} (from the photo)`}
                                </p>
                            )}
                            <div className="mt-3">{gpsSwitch}</div>
                            {editingAutoSpot && (
                                <div className={`mt-3 ${CARD} pt-3 pb-3.5`} data-testid="upload-auto-spot">
                                    <SwitchRow
                                        strong
                                        label={isJa ? `観光スポット「${editingAutoSpot.name}」のページにも載せる` : `Also show on the “${editingAutoSpot.name}” page`}
                                        on={editingAutoSpot.on}
                                        onToggle={() => setAutoChoice((cur) => new Map(cur).set(editingAutoSpot.itemId, !editingAutoSpot.on))}
                                        disabled={fieldsLocked}
                                        detail={editingAutoSpot.on
                                            ? (isJa ? "撮影地の名前と写真の位置から、自動で選びました。ここで撮っていなければ外してください。"
                                                : "Chosen from the place name and the photo's location. Turn it off if you didn't take it here.")
                                            : (isJa ? "観光スポットのページには載せずに投稿します。" : "It won't be shown on the spot's page.")}
                                    />
                                </div>
                            )}
                        </section>
                    </div>

                    <div className="px-4 sm:px-6 lg:px-0">
                        <section aria-labelledby="post-about" className="mt-10 lg:mt-0">
                            <SectionHead id="post-about" eyebrow={isJa ? "写真のこと" : "About the photo"} title={isJa ? "タイトルと説明" : "Title and description"} className="mb-4" />
                            <div className="flex flex-col gap-4">
                                <PostField id="post-title" label={isJa ? "タイトル（任意）" : "Title (optional)"} count={editing.title.length} max={TITLE_MAX}>
                                    <input
                                        id="post-title"
                                        type="text"
                                        value={editing.title}
                                        onChange={(e) => updateItem(editing.id, { title: e.target.value })}
                                        maxLength={TITLE_MAX}
                                        aria-label={isJa ? `${editingNo}枚目のタイトル（任意）` : `Title of photo ${editingNo} (optional)`}
                                        className={POST_FIELD_CLASS}
                                        style={POST_FIELD_STYLE}
                                        disabled={fieldsLocked}
                                    />
                                </PostField>
                                <PostField id="post-caption" label={isJa ? "説明（任意）" : "Description (optional)"} count={editing.description.length} max={DESC_STRING_MAX} error={descriptionError}>
                                    <textarea
                                        id="post-caption"
                                        value={editing.description}
                                        onChange={(e) => updateItem(editing.id, { description: e.target.value })}
                                        aria-label={isJa ? `${editingNo}枚目の説明（任意）` : `Description of photo ${editingNo} (optional)`}
                                        aria-invalid={descriptionError ? true : undefined}
                                        aria-describedby={descriptionError ? "post-caption-error" : undefined}
                                        className={POST_AREA_CLASS}
                                        style={POST_FIELD_STYLE}
                                        disabled={fieldsLocked}
                                    />
                                </PostField>
                            </div>
                        </section>

                        <section aria-labelledby="post-find" className="mt-10 lg:mt-12">
                            <SectionHead id="post-find" eyebrow={isJa ? "見つけてもらう" : "Help people find it"} title={isJa ? "カテゴリとタグ" : "Category and tags"} className="" />
                            <p id="upload-common" className="m-0 mt-1 mb-4 text-sm text-text-3">{isJa ? "選んだ写真すべてに付きます。" : "Added to all the photos you chose."}</p>
                            <div role="group" aria-labelledby="post-find" aria-describedby="upload-common" className="flex flex-col gap-6">
                                <CategoryField id="post-category" value={category} onChange={setCategory} own={ownValues.categories} maxLength={CATEGORY_MAX} disabled={uploading} locale={locale} />
                                <TagField id="post-tags" value={tags} onChange={setTags} max={TAGS_MAX} lenMax={TAG_LEN_MAX} disabled={uploading} locale={locale} />
                            </div>
                        </section>

                        {/* 公開範囲は写真に付くもの。写真0枚では控え（離れても戻れる仕組み）が残らないので、
                            選んでから出す。既定は全体に公開（絞るとウェブサイトに載らない） */}
                        <section aria-labelledby="post-audience" className="mt-10 lg:mt-12">
                            <SectionHead id="post-audience" eyebrow={isJa ? "公開" : "Sharing"} title={isJa ? "公開範囲" : "Who can see it"} className="mb-4" />
                            <AudiencePicker labelledBy="post-audience" value={audience} onChange={setAudience} locale={locale} disabled={uploading} />
                        </section>

                        {!wide && draftButton && (
                            <div className="mt-6 pt-6 border-t border-line">
                                {draftButton}
                                <p className="m-0 mt-1.5 text-xs leading-4 text-text-3">{isJa ? "あなただけに見えます。あとで編集して公開できます。" : "Only you can see it. You can edit and publish it later."}</p>
                            </div>
                        )}
                    </div>
                </div>
            )}
            <LeaveUnsavedSheet open={askingClose} locale={isJa ? "ja" : "en"} kind="composer"
                               onStay={() => setAskingClose(false)} onLeave={() => { setAskingClose(false); leave(); }} />
        </main>
    );
}

/** 小さい写真の下の「済み／送信中／待ち／失敗」 */
function PhotoState({ state, isJa }: { state: "done" | "error" | "sending" | "waiting"; isJa: boolean }) {
    if (state === "done") return <span className="inline-flex items-center gap-0.5 text-success"><CheckIcon aria-hidden="true" className="w-3.5 h-3.5" />{isJa ? "済み" : "Sent"}</span>;
    if (state === "error") return <span className="inline-flex items-center gap-0.5 text-danger"><ExclamationTriangleIcon aria-hidden="true" className="w-3.5 h-3.5" />{isJa ? "失敗" : "Failed"}</span>;
    if (state === "sending") return <span className="text-white">{isJa ? "送信中" : "Sending"}</span>;
    return <span className="text-text-3">{isJa ? "待ち" : "Waiting"}</span>;
}

export default function UploadPage() {
    // 事前描画で焼かれるのはこの fallback。JS が走る前に見えるのはここなので、題と札の形を持たせる
    return (
        <Suspense fallback={<UploadBones />}>
            <UploadPageInner />
        </Suspense>
    );
}
