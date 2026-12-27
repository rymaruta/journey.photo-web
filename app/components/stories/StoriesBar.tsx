"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { isHevcVideo } from "../../../lib/utils/videoCodec";
import { seekWhenReady } from "../../../lib/utils/mediaSeek";
import { AdjustmentsHorizontalIcon, ArrowPathIcon, ChartBarIcon, CheckIcon, ChevronDoubleUpIcon, EyeIcon, FaceSmileIcon, MapPinIcon, MusicalNoteIcon, PlusIcon, TrashIcon, UsersIcon, XMarkIcon } from "@heroicons/react/24/outline";
import { onStoryFileHandoff, takeHandedStoryFile } from "@/lib/utils/storyHandoff";
import { PlayIcon, PauseIcon } from "@heroicons/react/24/solid";
import UserAvatar from "../UserAvatar";
import { useOwnName } from "../../../lib/utils/ownName";
import SongArtwork from "../SongArtwork";
import { useAuth } from "../../auth/context";
import { useLocale } from "../../i18n/context";
import { useToast } from "../../../lib/hooks/useToast";
import { toUploadSafeFile, UnstrippableFileError } from "../../../lib/utils/image";
import { unstrippableMessage, gifRejectedMessage } from "../../../lib/utils/uploadRejection";
import { isImeKey } from "../../../lib/utils/ime";
import { useSongSearch } from "../../../lib/hooks/useSongSearch";
import { type SongResult } from "../../../lib/utils/music";
import { startFromPointer, clampStart } from "../../../lib/utils/songTrim";
import { log } from "../../../lib/utils/log";
import { readStoryArchive, writeStoryArchive } from "../../../lib/utils/storyArchivePref";
import {
    groupStories, hasUnseen, storyDeletePaths, loadSeenStoryIds, markStorySeen, isSeenStoriesKey,
    type Story, type StoryGroup,
} from "../../../lib/stories";
import StoryViewer from "./StoryViewer";
import { RING_UNSEEN, RING_SEEN } from "./ring";
import { useFocusTrap } from "../../../lib/hooks/useFocusTrap";
import StoryTextOverlay from "./StoryTextOverlay";
import { StoryFontsLoader } from "../WebFontLoader";
import { useMediaBox } from "../../../lib/hooks/useMediaBox";
import { movedBeyondTap, type PressPoint } from "../../../lib/utils/tap";
import {
    STORY_FONTS, STORY_FONT_KEYS, STORY_COLORS, STORY_COLOR_KEYS,
    STORY_BGS, STORY_TEXTS_MAX, STORY_TEXT_LEN_MAX,
    STORY_SIZE_MIN, STORY_SIZE_MAX, STORY_SIZE_STEP, STORY_SIZE_DEFAULT, clampStoryTextSize,
    FIRST_STORY_TEXT_POS, clampStoryTextPos, newStoryText, clampStoryTextRotate,
    STORY_STAMPS, STORY_STAMP_KEYS, newStoryStamp, isStoryStamp,
    isStoryTextItem, isStoryVote, newStoryVote, isCompleteStoryVote,
    STORY_VOTE_QUESTION_MAX, STORY_VOTE_OPTION_MAX,
    type StoryText, type StoryTextItem, type StoryStampKey,
} from "../../../lib/utils/storyText";
import { grabHandle, handleMove, type HandleGrab } from "../../../lib/utils/storyTransform";
import { useMusic } from "../../music/MusicContext";
import SendError from "../SendError";
import ToggleSwitch from "../ToggleSwitch";
import { BTN_FILL, BTN_LINE, INLINE_BTN, INLINE_BTN_STYLE, INLINE_LINE } from "../buttonStyles";
import { CHIP_HIT, CHIP_OFF, CHIP_ON, CHIP_SIZE } from "../chipStyles";
import { FIELD } from "../fieldStyles";
import { TAB_BASE, TAB_OFF, TAB_ON } from "../tabStyles";
import { useIsWide } from "../../../lib/hooks/useIsWide";
import { userFacingError } from "../../../lib/utils/errorText";


const FOCUS = "focus:outline-none focus-visible:ring-2 focus-visible:ring-accent";
/** 丸の並びの1人ぶん（丸 72・名前・間 8） */
const CELL = "w-[72px] flex-none flex flex-col items-center gap-2";
/** 印だけのボタン（消す、足す、再生）。押せる広さ 44 */
const ICON_BTN = `w-[44px] h-[44px] flex-none inline-flex items-center justify-center rounded-full text-white hover:bg-white/10 active:scale-95 transition disabled:opacity-35 ${FOCUS}`;
/** 書く欄。**字は 16**——小さいと iPhone の Safari が、触れた瞬間に画面ごと拡大する */
const INPUT_STYLE = { minHeight: 48, padding: "0 14px", fontSize: 16 } as const;

// 画像ストーリーの表示秒数。投稿者が選べる（既定5秒）
const STORY_DEFAULT_DURATION_SEC = 5;
// 選べる秒数は 5・10・15 の3つ（2026-09-30・owner「細かい時間いらない」。アプリも同じ）。
// **読む幅（サーバーの 3〜15）は変えない**——前に選べた 3・7 秒で出したものもそのまま流れる
const STORY_DURATION_CHOICES = [5, 10, 15];
// iTunes プレビューの長さ。「好きな部分」の開始位置はこの範囲で選ぶ
const SONG_PREVIEW_SEC = 30;

// 0:07 形式（プレビューは30秒なので分は常に0）
const fmtSec = (s: number) => `0:${String(Math.floor(s)).padStart(2, "0")}`;

const ALLOWED_VIDEO_TYPES = new Set(["video/mp4", "video/webm", "video/quicktime"]);
const MAX_VIDEO_SECONDS = 60;
const MAX_FILE_BYTES = 50 * 1024 * 1024;


/**
 * 動画のメタデータが返らないときの打ち切り。
 *
 * `loadedmetadata` も `error` も鳴らないまま終わる場合がある（メモリが
 * 足りない iOS Safari など。画像側の `loadImageFromFile` に同じ理由で
 * 同じ守りが入っている）。**動画側だけ抜けていた**ので、そうなると
 * 選んだのに下書きも出ずエラーも出ず、blob URL（最大50MB）が解放
 * されないまま溜まる。失敗として扱えば、呼び出し側の catch が
 * 「動画を読み込めませんでした」を出すところまで進む。
 */
const VIDEO_METADATA_TIMEOUT_MS = 15000;

// 動画の再生時間を取得（メタデータのみ読み込み）
function getVideoDuration(file: File): Promise<number> {
    return new Promise((resolve, reject) => {
        const url = URL.createObjectURL(file);
        const video = document.createElement("video");
        video.preload = "metadata";
        let settled = false;
        const finish = (fn: () => void) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            URL.revokeObjectURL(url);
            fn();
        };
        const timer = setTimeout(
            () => finish(() => reject(new Error("動画の読み込みがタイムアウトしました"))),
            VIDEO_METADATA_TIMEOUT_MS,
        );
        video.onloadedmetadata = () => finish(() => resolve(video.duration));
        video.onerror = () => finish(() => reject(new Error("動画を読み込めません")));
        video.src = url;
    });
}

type Draft = {
    file: File;
    previewUrl: string;
    mediaType: "image" | "video";
};

/** 作成画面の道具。カメラ・ライブラリは持たない */
type StoryTool = "text" | "sticker" | "location" | "song" | "settings";

/**
 * 道具の並び（文字、撮影地、曲、スタンプ、公開設定）。文字の「Aa」は絵文字ではなく字形なので、アイコンではなく
 * その2文字を出す。
 */
const STORY_TOOLS: ReadonlyArray<{
    key: StoryTool;
    Icon: (p: { className?: string }) => React.ReactElement;
    ja: string;
    en: string;
}> = [
    { key: "text", Icon: ({ className }) => <span className={className} style={{ fontSize: "17px", fontWeight: 600, lineHeight: "20px", textAlign: "center" }}>Aa</span>, ja: "文字", en: "Text" },
    { key: "location", Icon: ({ className }) => <MapPinIcon className={className} />, ja: "撮影地", en: "Location" },
    { key: "song", Icon: ({ className }) => <MusicalNoteIcon className={className} />, ja: "曲", en: "Music" },
    { key: "sticker", Icon: ({ className }) => <FaceSmileIcon className={className} />, ja: "スタンプ", en: "Stickers" },
    { key: "settings", Icon: ({ className }) => <AdjustmentsHorizontalIcon className={className} />, ja: "公開設定", en: "Sharing" },
];

export default function StoriesBar() {
    const { isAuthenticated, userId } = useAuth();
    // 読んである自分の名前（自分の顔の頭文字・`ownName`）。**フックなので、早く返す所より前で呼ぶ**
    const ownName = useOwnName(userId);
    const { locale } = useLocale();
    const { showToast } = useToast();
    const { stop: stopGlobalMusic } = useMusic();

    const [groups, setGroups] = useState<StoryGroup[]>([]);
    // 取得の失敗を「誰も投稿していない」と混ぜない（コメント一覧と同じ型）
    const [loadError, setLoadError] = useState(false);
    /** 最初の1回をまだ読んでいる。**分からないうちに「誰も投稿していない」と見せない**（丸の骨格を出す） */
    const [loading, setLoading] = useState(true);
    const [seen, setSeen] = useState<Set<string>>(new Set());
    const [viewerGroup, setViewerGroup] = useState<number | null>(null);
    const [posting, setPosting] = useState(false);
    /** 投稿中の要求。キャンセルを押したら中断する */
    const postAbortRef = useRef<AbortController | null>(null);
    const [draft, setDraft] = useState<Draft | null>(null);
    /**
     * 写真の上に置いた文字たち。**並びが重なり順**（後ろほど手前）。
     *
     * 文言はここが持ち、`caption`（残したときの題・検索に出る文章）は
     * **サーバーがこれを繋いで**書く。2か所で持たない。
     */
    const [texts, setTexts] = useState<StoryText[]>([]);
    const textsRef = useRef(texts);
    textsRef.current = texts;
    /** 消したあとに残りの1つが選ばれただけのときは、道具を替えない（スタンプを消したら文字の欄へ飛ぶ、を防ぐ） */
    const keepToolRef = useRef(false);
    /** いま直している文字。操作の欄はこれに効く */
    const [selected, setSelected] = useState<number | null>(null);
    /** 掴んでいる間は文字を少し透かす（下の写真を確かめられるように） */
    const [dragging, setDragging] = useState(false);
    /** 道具を消して**写真だけ**にする（owner:「指で決めれるようにしよう」。大きく見ながら置ける） */
    const [photoOnly, setPhotoOnly] = useState(false);
    /** 戻ったら、押した目の印へフォーカスを返す（押したボタンごと消えるので） */
    const eyeRef = useRef<HTMLButtonElement | null>(null);
    const wasPhotoOnlyRef = useRef(false);
    useEffect(() => {
        if (wasPhotoOnlyRef.current && !photoOnly) eyeRef.current?.focus({ preventScroll: true });
        wasPhotoOnlyRef.current = photoOnly;
    }, [photoOnly]);
    /** PC の形（左に写真、右に道具の列） */
    const wide = useIsWide();
    /**
     * 選んだ道具。null はまだ選んでいない（スマホは公開設定、PC は文字から始まる・`activeTool`）。
     * **1度に1つだけ開く**——全部積むと、320×568 で写真が 95px しか見えなかった。
     * 「カメラ」「ライブラリ」は出さない（写真の差し替えの機能が無い）
     */
    const [composerTool, setComposerTool] = useState<StoryTool | null>(null);
    /** 投稿できなかった理由。**画面の中に残す**（短い知らせは読む前に消える）。`retry` は、同じ物を送り直せば通りうるか */
    const [postError, setPostError] = useState<{ reason: string; retry: boolean } | null>(null);
    const postErrorBtnRef = useRef<HTMLButtonElement | null>(null);
    // 押した「投稿する」は消えるので、次に押す物へフォーカスを移す
    useEffect(() => { if (postError) postErrorBtnRef.current?.focus({ preventScroll: true }); }, [postError]);
    /**
     * 文字の見せ方の欄は**1度に1つだけ開く**。
     *
     * 字体・色・大きさ・背景を全部並べると、320×568 で操作の欄が 276px
     * ——画面の**半分**を食っていた（owner:「画面の範囲奪いすぎてる」）。
     * タブ1段＋開いた1段にすれば、置く相手の写真がその分だけ広く見える。
     */
    const [tool, setTool] = useState<"font" | "color" | "size" | "bg">("font");
    const draftMediaAreaRef = useRef<HTMLDivElement | null>(null);
    // 絵が実際に描かれている矩形。**囲みではなく絵に対する割合**で持たないと、
    // 置いた端末と見る端末で写真のどこに載るかがずれる（`object-contain`）
    const { attach: attachDraftMedia, box: draftMediaBox, measure: measureDraftMedia } = useMediaBox(draftMediaAreaRef);

    /** いま選んでいるもの（文字かスタンプ。無ければ null） */
    const current = selected !== null ? texts[selected] ?? null : null;
    /**
     * いま選んでいるものが**文字のとき**だけ中身を返す。
     *
     * 字体・色・下地はスタンプに効かない。分けずに出すと**押しても効かない
     * 欄**が並ぶ——このファイルが既に「動かすものも飾るものも無いなら
     * 欄を置かない」と書いている、その判断をスタンプにも当てる。
     */
    // **「スタンプでない」ではなく「文字である」で絞る。** 否定で書くと、
    // 種類を足すたび（投票）に**新しい種類が文字の側へ落ちる**
    const currentText = current && isStoryTextItem(current) ? current : null;
    /** いま選んでいるものが**投票のとき**だけ中身を返す（問いと2択の欄に効く） */
    const currentVote = current && isStoryVote(current) ? current : null;

    // 写真の上の物を押したら、それを直せる道具を開く。**指を離してから**——掴んでいる間に欄の高さが
    // 変わると、写真の大きさが動いて文字が指から外れる
    useEffect(() => {
        if (selected === null || dragging) return;
        const it = textsRef.current[selected];
        if (it && !keepToolRef.current) setComposerTool(isStoryTextItem(it) ? "text" : "sticker");
    }, [selected, dragging]);
    useEffect(() => { keepToolRef.current = false; }, [texts]);

    /** 選んでいる**文字**の見せ方を変える（スタンプには当てない） */
    const patchSelected = useCallback((patch: Partial<StoryTextItem>) => {
        setTexts((prev) => prev.map((t, i) => (
            i === selected && isStoryTextItem(t) ? { ...t, ...patch } : t
        )));
    }, [selected]);

    /**
     * 文言を書き換える。**まだ1つも無ければ作る**——今までどおり
     * 「開いて打つだけ」で1つ目が置けるようにする（＋を押させない）。
     */
    const editText = useCallback((value: string) => {
        setTexts((prev) => {
            const cur = selected !== null ? prev[selected] : undefined;
            // **スタンプを選んでいるときは、それに文言を足さない。**
            //
            // 当てていたので、`addStamp` が置いた直後（選んだ状態）に打つと
            // **1文字も入らなかった**——欄は `currentText?.text` を見るので
            // 常に空、そのくせスタンプの中身には `text` が生えて、サーバーが
            // 落とす（＝打った文字が黙って消える）。「スタンプを置いて、
            // そのまま題を打つ」はいちばん自然な流れなので、ここは
            // **新しい文字を足す**側へ倒す。
            // **「文字である」で絞る**（`!isStoryStamp` だと投票が文字の側へ
            // 落ちて、投票の中身に `text` が生える——⑨-2 で踏んだ形。
            // スプレッドは余剰プロパティを型が止めないので、ここは型に頼れない）
            if (cur && isStoryTextItem(cur)) {
                return prev.map((t, i) => (i === selected ? { ...t, text: value } : t));
            }
            if (!value) return prev;
            if (prev.length >= STORY_TEXTS_MAX) return prev;
            return [...prev, newStoryText(FIRST_STORY_TEXT_POS.x, FIRST_STORY_TEXT_POS.y)].map((t, i, a) =>
                i === a.length - 1 ? { ...t, text: value } : t);
        });
        // **文字を選び直す。** スタンプを選んでいた回は、いま足した文字が
        // 新しい選択（そうしないと次の1文字がまたスタンプの側へ行く）
        setSelected((cur) => {
            const sel = cur !== null ? texts[cur] : undefined;
            if (sel && isStoryTextItem(sel)) return cur;
            return Math.min(texts.length, STORY_TEXTS_MAX - 1);
        });
    }, [selected, texts]);

    /** もう1つ置く。**少しずらす**——同じ場所に重ねると掴み分けられない */
    const addText = useCallback(() => {
        setTexts((prev) => {
            if (prev.length >= STORY_TEXTS_MAX) return prev;
            const n = prev.length;
            const next = [...prev, newStoryText(FIRST_STORY_TEXT_POS.x, FIRST_STORY_TEXT_POS.y + 0.12 * n)];
            return next;
        });
        setSelected(texts.length < STORY_TEXTS_MAX ? texts.length : selected);
    }, [texts.length, selected]);

    /**
     * スタンプを1つ置く。
     *
     * **少しずつずらす**のは文字と同じ理由——同じ場所に重ねると掴み分け
     * られない。置いたら**選んだ状態にする**ので、そのまま角のハンドルで
     * 大きさと傾きを決められる。
     */
    const addStamp = useCallback((stamp: StoryStampKey) => {
        setTexts((prev) => {
            if (prev.length >= STORY_TEXTS_MAX) return prev;
            return [...prev, newStoryStamp(stamp, FIRST_STORY_TEXT_POS.x, FIRST_STORY_TEXT_POS.y + 0.12 * prev.length)];
        });
        setSelected(texts.length < STORY_TEXTS_MAX ? texts.length : selected);
    }, [texts.length, selected]);

    /** 投票は1投稿に1つ（票をストーリー単位で数えるため）。既に在るか */
    const hasVote = texts.some(isStoryVote);
    /**
     * 置いた投票に欠けがある（問いか2択が空）。**この間は投稿できない。**
     * `sanitizeStoryTexts` は欠けた投票を落とす（既定で埋めない）ので、
     * 送れてしまうと**カードは見えているのに投稿後に消える**。判定は
     * サーバーと同じ1本（`isCompleteStoryVote`）
     */
    const voteIncomplete = texts.some((t) => isStoryVote(t) && !isCompleteStoryVote(t));

    /**
     * 投票を1つ置く。**既に在れば置かない**（上の理由。`sanitizeStoryTexts` も
     * 2つ目を落とすので、置けても保存で消える——押せない形にしておく）。
     * 置いたら選んだ状態にして、問いと2択を直せるようにする。
     */
    const addVote = useCallback(() => {
        if (hasVote) return;
        setTexts((prev) => {
            if (prev.length >= STORY_TEXTS_MAX || prev.some(isStoryVote)) return prev;
            return [...prev, newStoryVote(FIRST_STORY_TEXT_POS.x, FIRST_STORY_TEXT_POS.y + 0.12 * prev.length)];
        });
        setSelected(texts.length < STORY_TEXTS_MAX ? texts.length : selected);
    }, [hasVote, texts.length, selected]);

    /** 選んでいる**投票**の問い・2択を直す（他の種類には当てない） */
    const patchVote = useCallback((patch: { question?: string; options?: [string, string] }) => {
        setTexts((prev) => prev.map((t, i) => (
            i === selected && isStoryVote(t) ? { ...t, ...patch } : t
        )));
    }, [selected]);

    /**
     * 選んでいる文字を消す。**残っていれば最後の1つを選び直す。**
     *
     * 何も選ばない形にすると、打つ欄が「選んでいない」状態になり、
     * そこへ打つと**直すつもりで新しい文字ができる**（`editText` が
     * 1つ目を作る経路に入る）。消したあとに続けて打つのは普通の流れなので、
     * そこで驚かせない。
     */
    const removeSelected = useCallback(() => {
        if (selected === null) return;
        keepToolRef.current = true;
        setTexts((prev) => {
            const next = prev.filter((_, i) => i !== selected);
            setSelected(next.length > 0 ? next.length - 1 : null);
            return next;
        });
    }, [selected]);

    /** 選んでいる文字をいちばん手前へ（並びが重なり順） */
    const bringSelectedToFront = useCallback(() => {
        if (selected === null) return;
        setTexts((prev) => {
            if (selected >= prev.length) return prev;
            const next = prev.filter((_, i) => i !== selected);
            next.push(prev[selected]);
            return next;
        });
        setSelected(texts.length - 1);
    }, [selected, texts.length]);

    /** 掴んだ場所を、絵に対する割合へ。**端は必ず挟む**（半分が外へ出ない） */
    const moveTextTo = useCallback((index: number, clientX: number, clientY: number) => {
        const area = draftMediaAreaRef.current;
        if (!area) return;
        const r = area.getBoundingClientRect();
        // 測れていれば絵の矩形、測れていなければ囲み（文字を消さない）
        const left = r.left + (draftMediaBox?.left ?? 0);
        const top = r.top + (draftMediaBox?.top ?? 0);
        const w = draftMediaBox?.width || r.width;
        const h = draftMediaBox?.height || r.height;
        if (!w || !h) return;
        setTexts((prev) => prev.map((t, i) => (i === index
            ? { ...t, x: clampStoryTextPos((clientX - left) / w), y: clampStoryTextPos((clientY - top) / h) }
            : t)));
    }, [draftMediaBox]);

    /** 掴んでいる文字。指が離れるまで、その1つだけを動かす */
    const draggingIndexRef = useRef<number | null>(null);
    /**
     * 写真の余白に置いた指。**タップ（外す）となぞり（動かす）を見分ける。**
     *
     * 文字そのものを掴む形だけだと、**操作の欄に隠れた文字に指が届かない**
     * ——320×568 では写真の見えている高さが 160px しかない。
     * 選んでいる間は、**写真のどこをなぞっても選んでいる文字が付いてくる**
     * （owner:「指で決めれるようにしよう」）。
     */
    const bgPressRef = useRef<PressPoint | null>(null);

    /** 矢印キーで少しずつ動かす（指でなぞれない人の動かし方） */
    const nudgeText = useCallback((index: number, dx: number, dy: number) => {
        setTexts((prev) => prev.map((t, i) => (i === index
            ? { ...t, x: clampStoryTextPos(t.x + dx), y: clampStoryTextPos(t.y + dy) }
            : t)));
        setSelected(index);
    }, []);

    /**
     * 角のハンドルを掴んでいる間の控え。
     *
     * **`draggingIndexRef`（動かす）とは別に持つ。** 同じ ref を使うと、
     * ハンドルを掴んだ指の動きが「文字を運ぶ」にも流れ込み、
     * **回しながら文字が指を追って飛んでいく**。
     */
    const handleGrabRef = useRef<{ index: number; grab: HandleGrab; pointerId: number } | null>(null);

    /**
     * ハンドルを掴んでよい箱の最小の辺（px）。
     * これより小さい箱は「中心を掴んだ」のと変わらない（下の説明）。
     */
    const MIN_HANDLE_BOX_PX = 8;

    /**
     * 傾き・大きさを直に入れる（キーボードとハンドルの両方から）。
     * **位置は触らない**——回しても置き場所は変わらない。
     */
    const transformText = useCallback((index: number, patch: { rotate?: number; size?: number }) => {
        setTexts((prev) => prev.map((t, i) => (i === index
            ? {
                ...t,
                ...(patch.rotate === undefined ? {} : { rotate: clampStoryTextRotate(patch.rotate) }),
                ...(patch.size === undefined ? {} : { size: clampStoryTextSize(patch.size) }),
            }
            : t)));
        setSelected(index);
    }, []);

    /**
     * ハンドルを掴んだ。**文字の箱の中心**を画面の座標で控える
     * ——回転も拡大縮小も、中心から見た角度と距離で決まる。
     */
    const grabTextHandle = useCallback((index: number, e: React.PointerEvent<HTMLElement>) => {
        const el = (e.currentTarget as HTMLElement).parentElement;
        if (!el) return;
        const r = el.getBoundingClientRect();
        const t = texts[index];
        if (!t) return;
        // **潰れた箱からは始めない。** 中心からの距離がほぼ 0 の点を掴むと、
        // `dist / grab.dist` が一気に跳ねて**大きさが上限に張り付き**、
        // 半径ほぼ 0 から測った角度は雑音なので**傾きも無関係な値に飛ぶ**。
        // 空の文字にはハンドルを出さないようにしてあるが、下地なしの
        // 細い文字や測る前の一瞬でもここに来うるので、入口でも止める
        if (r.width < MIN_HANDLE_BOX_PX || r.height < MIN_HANDLE_BOX_PX) return;
        handleGrabRef.current = {
            index,
            pointerId: e.pointerId,
            grab: grabHandle(
                r.left + r.width / 2, r.top + r.height / 2,
                e.clientX, e.clientY,
                clampStoryTextRotate(t.rotate), t.size,
            ),
        };
        setSelected(index);
        setDragging(true);
        // **捕まえるのは囲みの方**（ハンドルではなく）。
        // ハンドルに捕まえると、そのあとの `pointermove` / `pointerup` が
        // ハンドルへ飛ぶので、**囲みが持っている追随の仕組みを丸ごと
        // もう一組**書くことになる。囲みに捕まえれば既にある経路を通る。
        const area = draftMediaAreaRef.current;
        if (typeof area?.setPointerCapture === "function") area.setPointerCapture(e.pointerId);
    }, [texts]);
    // 撮影地。**ここが「残す」の価値を決める**——空のまま残すと、写真は
    // 地図にも `/location/<スラッグ>` にも載らない（本人が編集画面で打つまで）
    const [storyLocation, setStoryLocation] = useState("");
    /** 写真の GPS（丸めはサーバー側。写真のアップロード画面と同じ形） */
    const [storyCoords, setStoryCoords] = useState<{ lat: number; lng: number } | null>(null);
    /**
     * いま欄に入っている地名が**写真の GPS から来たものか**。
     *
     * 投稿のときに設定（`jp_gps_autofill`）をもう一度見るのは、
     * 「待っている間に GPS 自動入力を切られたら送らない」ため。だが
     * **手で打った地名にまでそれが効いていた**——設定を切っている人は
     * 自動入力を受けないので、欄に在る文字は必ず自分で打ったものなのに、
     * 投稿すると黙って落ちていた（残しても撮影地の無い写真になる）。
     * 「撮影地を表示する」を画面に出したことで、**入のまま送られない**という
     * 嘘が利用者から見えるようになったので、来歴で分ける。
     *
     * 打ち直したら外す（自分で決めた文字は自分のもの）。
     */
    const locationFromGpsRef = useRef(false);
    /**
     * 下書きの世代。**自動入力の書き戻しを、今の下書きに限る。**
     *
     * 位置を引くのに数秒かかるので、その間に閉じて別の写真（や動画）を選ぶと、
     * **前の写真の撮影地が次の投稿に載る**——自宅で撮った1枚を選んで閉じ、
     * 次に別の写真を上げると、ログイン中の全員のトレイに自宅の地名が出る。
     * そのまま「残す」を押せば公開写真の撮影地と地図のピンになる。
     * 写真のアップロード画面は同じ形を2つの手（写真ごとの id 照合と
     * 離脱の札）で塞いでいて、こちらだけ無かった。
     */
    const draftGenRef = useRef(0);
    // ストーリーの曲（任意・1曲）
    const [draftSong, setDraftSong] = useState<SongResult | null>(null);
    const [songQuery, setSongQuery] = useState("");
    // 検索そのものは共有のフック（3画面で同じものを書いていた）
    const {
        results: songResults, searching: songSearching, error: songSearchError, notFound: songNotFound,
        search: runSongSearch, clear: clearSongSearch,
    } = useSongSearch();
    // 曲の「好きな部分」= 30秒プレビュー内の開始位置（秒）
    const [songStart, setSongStart] = useState(0);
    // 画像ストーリーの表示秒数（投稿者が選ぶ）
    const [durationSec, setDurationSec] = useState(STORY_DEFAULT_DURATION_SEC);

    // ── 公開設定 ──
    // 🔴 **公開範囲の状態は持たない。** ストーリーはフォロワーだけが見る
    // （2026-09-22・owner の判断。経緯は `api-user/src/storyVisibility.ts`）
    /** 返信を受けるか。既定は受ける */
    const [allowReplies, setAllowReplies] = useState(true);
    /**
     * 撮影地を表示するか。既定は表示する。
     *
     * **新しい列は作らない。** 切ったら `location` / `coords` を**送らない**
     * ——保存されていない位置は、一覧にも、残した写真にも、地図にも出ない。
     * 「保存はするが隠す」形にすると、隠しているはずの地名が
     * 残す経路（`storyKeep.ts` が `location` をそのまま写真の撮影地にする）
     * から漏れる口を作ることになる。
     */
    const [showLocation, setShowLocation] = useState(true);
    /**
     * アーカイブに残す。**2026-11-11 判断（owner「最初からオンでいい」・iOS とそろえる）:
     * 既定は入、最後に選んだ値を人ごとに覚える**（`lib/utils/storyArchivePref.ts`）。
     * 入にしたぶんだけ、期限切れの掃除が消さずに棚へ移す（本人だけが
     * `/user/archive` で見られる）。「24時間で消える約束」を守るのはここ
     * ——残るのは本人が選んだぶんだけ。
     *
     * 入にした投稿も「残す」（ギャラリーへ）を押せる（2026-11-11 から。サーバーが画像を写して
     * 切り離すので、写真を消してもアーカイブは残る・`api-user/src/storyKeptMedia.ts`）
     */
    const [archive, setArchive] = useState(() => readStoryArchive(userId));
    // ログインの状態が後から分かる・人が替わったら、その人の値を読む
    useEffect(() => { setArchive(readStoryArchive(userId)); }, [userId]);
    /** 切り替えたら人ごとに覚える（2026-11-11 判断） */
    const changeArchive = useCallback((keep: boolean) => {
        setArchive(keep);
        writeStoryArchive(userId, keep);
    }, [userId]);

    // 試聴用オーディオ（検索結果も選択中の曲も、常に1つだけ鳴らす）
    const previewAudioRef = useRef<HTMLAudioElement | null>(null);
    const [previewingId, setPreviewingId] = useState<string | null>(null);
    // 再生位置（秒）。選んだ範囲のどこを鳴らしているかを見せる
    const [previewTime, setPreviewTime] = useState(0);
    // 繰り返す範囲。timeupdate から最新値を読むため ref に持つ
    const loopRangeRef = useRef<{ start: number; end: number } | null>(null);

    const stopPreview = useCallback(() => {
        previewAudioRef.current?.pause();
        loopRangeRef.current = null;
        setPreviewingId(null);
    }, []);

    /**
     * 曲を試聴する。loopSec を渡すと start〜start+loopSec だけを繰り返す
     * （インスタと同じで、ストーリーに実際に乗る範囲がそのまま聴ける）。
     */
    const playPreview = useCallback((song: SongResult, startSec = 0, loopSec?: number) => {
        // BGM が鳴っていたら止める。止めないとミニプレイヤーの曲と試聴が
        // 同時に鳴り、しかもミニプレイヤーは再生中のまま見える。
        // この下書きモーダルは z-[95] でミニプレイヤー（z-40）を覆うので、
        // 止める手段が画面上に無い（リロードするまで2曲鳴り続ける）。
        // 同じ場面の app/user/profile/page.tsx の togglePreview と、
        // StoryViewer の冒頭には既に同じ一行が入っている。ここだけ抜けていた。
        stopGlobalMusic();
        let a = previewAudioRef.current;
        if (!a) {
            a = new Audio();
            a.onended = () => {
                const range = loopRangeRef.current;
                const el = previewAudioRef.current;
                if (range && el) {
                    try { el.currentTime = range.start; } catch { /* ignore */ }
                    void el.play().catch(() => setPreviewingId(null));
                    return;
                }
                setPreviewingId(null);
            };
            a.ontimeupdate = () => {
                const el = previewAudioRef.current;
                if (!el) return;
                setPreviewTime(el.currentTime);
                const range = loopRangeRef.current;
                if (range && el.currentTime >= range.end) {
                    try { el.currentTime = range.start; } catch { /* ignore */ }
                }
            };
            previewAudioRef.current = a;
        }
        loopRangeRef.current = loopSec
            ? { start: startSec, end: Math.min(SONG_PREVIEW_SEC, startSec + loopSec) }
            : null;
        if (a.src !== song.previewUrl) a.src = song.previewUrl;
        // 差し替えた直後は曲の情報が無く、iOS は頭出しを捨てることがある
        seekWhenReady(a, startSec);
        setPreviewTime(startSec);
        void a.play()
            .then(() => setPreviewingId(song.id))
            .catch(() => setPreviewingId(null)); // 自動再生ブロック等
    }, [stopGlobalMusic]);

    // 画面を離れるときに音を止める
    useEffect(() => () => { previewAudioRef.current?.pause(); }, []);

    // 曲を流す長さ＝ストーリーの表示時間（動画は長さが可変なのでプレビュー全体を使う）
    const songWindowSec = draft?.mediaType === "video" ? SONG_PREVIEW_SEC : durationSec;
    const maxSongStart = Math.max(0, SONG_PREVIEW_SEC - songWindowSec);

    // 「好きな部分」バーのドラッグ
    const trimBarRef = useRef<HTMLDivElement | null>(null);
    const [trimDragging, setTrimDragging] = useState(false);

    /** 開始秒を反映し、再生中なら音もその場で追従させる（止めない） */
    const applyTrimStart = useCallback((raw: number) => {
        const next = clampStart(raw, songWindowSec, SONG_PREVIEW_SEC);
        setSongStart(next);
        const a = previewAudioRef.current;
        if (a && draftSong && previewingId === draftSong.id) {
            try { a.currentTime = next; } catch { /* ignore */ }
            setPreviewTime(next);
        }
    }, [songWindowSec, draftSong, previewingId]);

    const applyTrimFromPointer = useCallback((clientX: number) => {
        const rect = trimBarRef.current?.getBoundingClientRect();
        if (!rect) return;
        applyTrimStart(startFromPointer(clientX, rect.left, rect.width, songWindowSec, SONG_PREVIEW_SEC));
    }, [applyTrimStart, songWindowSec]);

    // 再生中に範囲や長さを変えたら、繰り返す区間も追従させる
    useEffect(() => {
        if (draftSong && previewingId === draftSong.id) {
            loopRangeRef.current = { start: songStart, end: Math.min(SONG_PREVIEW_SEC, songStart + songWindowSec) };
        }
    }, [songStart, songWindowSec, draftSong, previewingId]);

    // **試聴を止めてから検索する。** 止めないと、結果が入れ替わっても
    // 前の曲が鳴り続ける（停止ボタンごと画面から消える）。
    // 追い越しを捨てる仕掛けは `useSongSearch` が持っている。
    const searchDraftSongs = async () => {
        // **空の語では何もしない（試聴も止めない）。** 検索ボタンは空だと
        // 押せないが、入力欄の Enter は素通りする——試聴中に語を消して
        // Enter を押すと、以前は無反応だったのが再生が止まっていた
        // （フックに空判定を移したときに、`stopPreview()` が前に出た）。
        if (!songQuery.trim()) return;
        stopPreview();
        await runSongSearch(songQuery);
    };
    /** 道具を替える。**曲を探すのをやめる道はこれだけ**なので、聴いている曲と探した結果も片づける */
    const pickTool = (key: StoryTool) => {
        if (key !== "song") {
            stopPreview();
            clearSongSearch();
            setSongQuery("");
        }
        // 投票の欄を開いているときにもう一度「スタンプ」を押したら、選ぶのをやめてスタンプの一覧へ戻す
        if (key === "sticker" && composerTool === "sticker" && currentVote) setSelected(null);
        setComposerTool(key);
    };
    const fileInputRef = useRef<HTMLInputElement>(null);

    const loadStories = useCallback(async () => {
        setLoading(true);
        try {
            // ストーリーはログインユーザー限定。認証トークン付きで取得する。
            const { userFetch } = await import("../../../lib/utils/api");
            const res = await userFetch("/stories");
            if (!res.ok) {
                setLoadError(true);
                return;
            }
            const data = await res.json() as Story[];
            if (Array.isArray(data)) {
                // 空配列でも成功は成功（全ストーリーが期限切れの朝など）。
                // ここで下ろさないと、成功なのにエラー行が復活する
                setGroups(groupStories(data, userId));
                setLoadError(false);
            } else {
                setLoadError(true);   // 配列でない応答は「誰も投稿していない」ではない
            }
        } catch (e) {
            log.warn("stories fetch error:", e);
            setLoadError(true);
        } finally {
            setLoading(false);
        }
    }, [userId]);

    /**
     * ビューアの中でブロックしたか。**閉じたときに一覧を取り直す。**
     *
     * サーバーは `GET /stories` でブロック両向きを除外するが、ここが
     * 取り直すのはマウント時と `isAuthenticated` の変化時だけ。
     * 伝えないと、ブロックした相手のリングが残って開ける
     * （プロフィール経由だと、ギャラリーへ戻る時点で再マウントされるので
     *   症状が出ない——**症状が出る唯一の経路がビューア側**）。
     */
    const blockedWhileViewingRef = useRef(false);

    useEffect(() => {
        // 未ログインではストーリーを取得も表示もしない
        if (!isAuthenticated) {
            setGroups([]);
            setLoadError(false);   // 前のセッションの失敗表示を持ち越さない
            setLoading(true);
            return;
        }
        setSeen(loadSeenStoryIds());
        void loadStories();
    }, [isAuthenticated, loadStories]);

    // 別タブで見たストーリーは、こちらでも既読にする。
    // 読み直すのがログイン状態の変化時だけだと、片方のタブで全部見たあとも
    // もう片方はリングが未読のまま残り、リロードするまで直らない。
    useEffect(() => {
        const onStorage = (e: StorageEvent) => {
            if (isSeenStoriesKey(e.key)) setSeen(loadSeenStoryIds());
        };
        window.addEventListener("storage", onStorage);
        return () => window.removeEventListener("storage", onStorage);
    }, []);

    const handleSeen = useCallback((storyId: string) => {
        markStorySeen(storyId);
        setSeen((prev) => {
            if (prev.has(storyId)) return prev;
            const next = new Set(prev);
            next.add(storyId);
            return next;
        });
    }, []);

    const closeDraft = useCallback(() => {
        // 解放は上の effect が担う（✕ を押さずに離れた場合も拾うため）
        stopPreview();
        draftGenRef.current++;
        setDraft(null);
        setStoryLocation("");
        setStoryCoords(null);
        locationFromGpsRef.current = false;
        setTexts([]);
        setSelected(null);
        setPhotoOnly(false);
        setComposerTool(null);
        setPostError(null);
        setTool("font");
        setDraftSong(null);
        setSongQuery("");
        clearSongSearch();   // 開き直したときに前回の結果と失敗を出さない
        setSongStart(0);
        setDurationSec(STORY_DEFAULT_DURATION_SEC);
        // **公開設定も戻す。** 残すと、一度切った人の次の投稿が黙って
        // 同じ設定で出る（画面は閉じているので気づけない）
        setAllowReplies(true);
        setShowLocation(true);
        // 自動保存は**その人が最後に選んだ値**へ戻す（2026-11-11 判断・既定は入）。
        // 本人が選んだ値なので「黙って同じ設定で出る」驚きにはならない
        setArchive(readStoryArchive(userId));
    }, [stopPreview, clearSongSearch, userId]);

    // 下書きのプレビューURLを必ず解放する。
    // 解放は closeDraft の中だけにあったので、✕ を押さずに離れたとき
    // （ブラウザの戻る・写真をタップして別ページへ）に、選んだファイルが
    // まるごとメモリに残り続けていた。動画は数十MBあるので、
    // 何度か繰り返すと iOS Safari はタブごと落とす。
    useEffect(() => {
        const url = draft?.previewUrl;
        if (!url) return;
        return () => { try { URL.revokeObjectURL(url); } catch { /* ignore */ } };
    }, [draft?.previewUrl]);

    // **Tab を中に閉じ込める。** `fixed inset-0 z-[95]` の全画面で、裏には
    // ストーリーのリングとギャラリーの写真リンクが全部ある。
    //
    // 最初に当てるのは**キャンセル（✕）**。**指名する。**
    // DOM 順の先頭は背面のメディアで、動画の下書きでは `<video controls>` が
    // そこに来る（`video[controls]` を FOCUSABLE に入れたので巡回に乗る）。
    // 指名しないと、動画を選んだときだけ初期フォーカスが動画に移る。
    // キャプション入力を先頭にはしない——スマホでいきなりキーボードが
    // 出るのは、写真を見ながら書く今の作りと合わない。
    const draftRef = useRef<HTMLDivElement | null>(null);
    const draftCancelRef = useRef<HTMLButtonElement | null>(null);
    useFocusTrap(draft !== null, draftRef, undefined, draftCancelRef);

    // ファイル選択 → 検証 → 投稿プレビューを開く
    const handleFileSelect = useCallback(async (file: File) => {
        const isImage = file.type.startsWith("image/");
        const isVideo = ALLOWED_VIDEO_TYPES.has(file.type);
        if (!isImage && !isVideo) {
            showToast(locale === "en" ? "Choose a photo or video (mp4)" : "写真または動画（mp4）を選んでください", "error");
            return;
        }
        // **GIF はここで断る。** `toUploadSafeFile` は GIF を必ず
        // `UnstrippableFileError` にする（アニメーションを保つため再エンコード
        // せず、保険のバイト除去は JPEG だけ）。投稿時まで待つと、
        // **キャプションと曲まで選んでから必ず断られる**——すぐ下の動画の
        // 関門に「投稿時ではなく選択時にやる」と書いてあるのと同じ理由。
        //
        // **サイズ判定より前に置く。** 写真グリッド側が先に GIF を見るので、
        // 順が違うと 60MB の GIF で画面ごとに違う理由が出る。
        if (file.type === "image/gif") {
            showToast(gifRejectedMessage(locale), "error");
            return;
        }
        if (file.size > MAX_FILE_BYTES) {
            // **動画は「60秒」より先に「50MB」に当たる。** iPhone の既定（1080p・
            // HEVC）はおよそ 1分で 60MB（H.264 に変換されて渡るとその倍近く）、
            // 4K なら数秒で超える。上限はサーバーも
            // 50MB（`api-user/src/upload.ts`）なので、ここでは何が収まるかを伝える（#45）
            showToast(isVideo
                ? (locale === "en"
                    ? "Video too large (max 50MB — under a minute at 1080p; 4K goes over in seconds)"
                    : "動画が大きすぎます（最大50MB。1080p で1分弱まで、4K は数秒で超えます）")
                : (locale === "en" ? "File too large (max 50MB)" : "ファイルが大きすぎます（最大50MB）"), "error");
            return;
        }
        let prepared = file;
        if (isVideo) {
            try {
                const duration = await getVideoDuration(file);
                if (duration > MAX_VIDEO_SECONDS) {
                    showToast(locale === "en" ? "Video must be 60s or shorter" : "動画は60秒以内にしてください", "error");
                    return;
                }
                // **HEVC は知らせる（止めない）。** iPhone の既定の形式で、再生
                // できない環境ではストーリーが黙って飛ばされる。ブラウザの中で
                // 作り直す手段は無いので、避け方を伝える（#43）
                if (await isHevcVideo(file)) {
                    showToast(locale === "en"
                        ? "This video is HEVC and may not play on some Android phones and PCs. To avoid this, set Camera → Formats → Most Compatible in iPhone Settings."
                        : "この動画は HEVC 形式のため、Android や一部のパソコンでは再生できないことがあります（iPhone の「設定」→「カメラ」→「フォーマット」→「互換性優先」で撮ると避けられます）", "info", 7000);
                }
            } catch {
                showToast(locale === "en" ? "Could not read the video" : "動画を読み込めませんでした", "error");
                return;
            }
            // **位置情報はここで落とす。** 動画だけ関門を通していなかったので、
            // 丸めていない緯度経度が付いたまま公開URLに乗っていた
            // （iPhone の .mov、Android の .mp4 のどちらも入る）。
            //
            // **投稿時ではなく選択時にやる。** 投稿時だと、落とせない動画
            // （WebM など）でもプレビュー・キャプション・曲選びまで進めてから
            // 断ることになり、作った下書きが全部無駄になる。
            // ここ1か所だけに置く——投稿時にも同じ関門を重ねると、
            // 片方を壊してもテストが緑のままになる。
            try {
                const { toUploadSafeVideo } = await import("../../../lib/utils/video");
                prepared = await toUploadSafeVideo(file);
            } catch (e) {
                if (e instanceof UnstrippableFileError) {
                    showToast(
                        locale === "en"
                            ? "This video's location data can't be removed. Please try a different file (MP4 or MOV)."
                            : "この動画は位置情報を取り除けません。別のファイル（MP4 か MOV）をお試しください。",
                        "error",
                    );
                } else {
                    log.error("story video prepare failed:", e);
                    showToast(locale === "en" ? "Couldn't prepare the video. Please try again." : "動画を準備できませんでした。もう一度お試しください。", "error");
                }
                return;
            }
        }
        // **下書きを開くときは、ビューアを必ず閉じる。**
        //
        // 動画は下ごしらえ（メタデータ読み＋箱の走査）に数秒かかる一方、
        // その間リングは押せる（`disabled` は `posting` だけ）。押されると
        // ビューアが開き、そこへ下書きが `z-[95]` でかぶさる——裏のビューアは
        // 生きたままなので、BGM は鳴り続け、自動送りも進み、閲覧記録まで
        // 送られる。キャプション欄で ← → を押すと**裏のストーリーが動く**
        // （`StoryViewer` の keydown は `document` に付いている）。
        // フォーカストラップも2つ同時に効く。
        //
        // リング側を止める（`preparing` を作って `disabled` に足す）案も
        // あるが、それは「押しても何も起きない数秒」を新しく作る。
        // 開くときに片方を閉じる方が、見えている物と操作の対応が保てる。
        setViewerGroup(null);
        const gen = ++draftGenRef.current;
        setDraft({ file: prepared, previewUrl: URL.createObjectURL(prepared), mediaType: isVideo ? "video" : "image" });
        setTexts([]);
        setSelected(null);
        setStoryLocation("");
        setStoryCoords(null);
        locationFromGpsRef.current = false;

        // **撮影地は、EXIF を落とす前の元ファイルから読む。**
        // 投稿の直前に `toUploadSafeFile` が GPS ごと消すので、ここを逃すと
        // 二度と取れない。写真のアップロード画面と同じ形（設定 `jp_gps_autofill`・
        // 座標はサーバーが約1kmに丸める・地名はサーバー越しに引く）。
        //
        // **下書きを開くのを待たせない。** 位置を引くのに数秒かかることが
        // あり、その間プレビューが出ないと「固まった」に見える。
        // 失敗しても黙って諦める（写真側と同じ——場所は必須ではない）。
        if (!isVideo) {
            void (async () => {
                try {
                    if (localStorage.getItem("jp_gps_autofill") === "0") return;
                } catch { /* 読めない端末は既定（オン）のまま進む */ }
                try {
                    const { extractExifFromFile, reverseGeocode } = await import("../../../lib/utils/exif");
                    const meta = await extractExifFromFile(file);
                    if (typeof meta.latitude !== "number" || typeof meta.longitude !== "number") return;
                    // **今の下書き宛てのときだけ書き戻す**（上の `draftGenRef`）
                    if (gen !== draftGenRef.current) return;
                    setStoryCoords({ lat: meta.latitude, lng: meta.longitude });
                    const place = await reverseGeocode(meta.latitude, meta.longitude, locale);
                    if (gen !== draftGenRef.current) return;
                    // **打ち始めていたら上書きしない**（後から届く値で消さない）
                    if (place) setStoryLocation((prev) => {
                        // 実際に書けたときだけ「GPS から来た」印を立てる
                        // （打ち始めていた回は、その文字は本人のもの）
                        if (!prev) locationFromGpsRef.current = true;
                        return prev || place;
                    });
                } catch (e) {
                    log.warn("story location autofill failed:", e);
                }
            })();
        }
    }, [locale, showToast]);

    /**
     * 「投稿する」（`PostSheet`）で選んだファイルを受け取る。バーが描かれていれば
     * その場で、別のページで選ばれたぶんはトップへ移ってきたマウント時に
     * （`lib/utils/storyHandoff.ts`）。以後の流れは入力欄から選んだときと同じ
     */
    useEffect(() => {
        const pending = takeHandedStoryFile();
        if (pending) void handleFileSelect(pending);
        return onStoryFileHandoff((f) => { void handleFileSelect(f); });
    }, [handleFileSelect]);

    // 投稿: 圧縮（画像のみ）→ presigned URL → S3 → レコード作成
    const handlePost = useCallback(async () => {
        if (!draft) return;
        // **送る撮影地は、ここで1回だけ決める。**
        //   - **動画には付けない。** 位置は写真の EXIF から来るもので、動画は
        //     `toUploadSafeVideo` が GPS を落としている（サーバーも同じ判断）
        //   - **設定をもう一度見る。** 引いたのは選んだ時点なので、待っている
        //     間に GPS 自動入力を切られたら送らない（写真側は都度と送信時の
        //     両方で見ていて、こちらは選択時の1回だけだった）。
        //     **ただし効かせるのは GPS から来た地名だけ**（`locationFromGpsRef`）
        //     ——設定を切っている人は自動入力を受けないので、欄に在る文字は
        //     必ず手で打ったもの。そこまで落としていたので、「撮影地を表示する」が
        //     入のまま何も送られない、という嘘になっていた
        //   - **座標は送る前に丸める。** 写真のアップロード画面は
        //     `page.tsx:870` で同じことをしている
        const gpsOn = (() => {
            try { return localStorage.getItem("jp_gps_autofill") !== "0"; } catch { return true; }
        })();
        //   - **「撮影地を表示する」を切っていたら送らない。** 保存しなければ、
        //     一覧にも、残した写真の撮影地にも、地図にも出ない（隠すのでは
        //     なく持たない）
        const sendLocation = draft.mediaType === "image" && showLocation
            && (gpsOn || !locationFromGpsRef.current)
            ? storyLocation.trim() : "";
        const sendCoords = sendLocation && storyCoords
            ? { lat: Math.round(storyCoords.lat * 100) / 100, lng: Math.round(storyCoords.lng * 100) / 100 }
            : null;
        setPosting(true);
        setPostError(null);
        stopPreview();
        // **投稿中でもやめられるようにする。** 以前は投稿ボタンもキャンセルも
        // `disabled={posting}` で、応答が返らない回線では全画面の下書きから
        // **リロード以外に出る手段が無かった**（実測: 10秒・30秒・60秒とも同じ）。
        // 中断したら、上げ終わっている実体は下の catch が打ち消す
        const controller = new AbortController();
        postAbortRef.current = controller;
        const { signal } = controller;
        // S3 に上げ終わって、まだ保存に至っていない実体のキー
        let uploadedKey: string | undefined;
        const discardUploaded = async () => {
            if (!uploadedKey) return;
            try {
                const { userFetch } = await import("../../../lib/utils/api");
                await userFetch("/upload/discard", {
                    method: "DELETE", body: JSON.stringify({ key: uploadedKey }),
                });
            } catch { /* 消せなくても投稿の失敗は伝える */ }
            uploadedKey = undefined;
        };
        try {
            let uploadFile = draft.file;
            if (draft.mediaType === "image") {
                // 写真アップロードと同じ「消せたものだけ上げる」経路を使う。
                // 以前は compressImage → 失敗したら stripJpegExif という順だったが、
                // compressImage は GIF・getContext が null・エンコード失敗のときに
                // 投げずに元ファイルをそのまま返すので catch に入らず、
                // GPS 入りの原本がそのまま公開されていた。
                try {
                    uploadFile = await toUploadSafeFile(draft.file, 1440, 0.85);
                } catch (e) {
                    if (e instanceof UnstrippableFileError) {
                        // 同じ写真を送り直しても通らないので、「もう一度投稿する」は出さない
                        setPostError({ reason: unstrippableMessage(e, locale), retry: false });
                    } else {
                        log.error("story image prepare failed:", e);
                        setPostError({
                            reason: locale === "en" ? "Couldn't prepare the image. Please try again." : "画像を準備できませんでした。もう一度お試しください。",
                            retry: true,
                        });
                    }
                    return; // setPosting(false) は下の finally が担当する
                }
            }

            // ストーリーは常にユーザーAPI経由（動画対応・管理者トークンでも有効）
            const { userFetch } = await import("../../../lib/utils/api");

            const presignedRes = await userFetch("/upload/presigned-url", {
                method: "POST",
                signal,
                body: JSON.stringify({
                    fileName: uploadFile.name,
                    fileType: uploadFile.type,
                    fileSize: uploadFile.size,
                }),
            });
            if (!presignedRes.ok) {
                // サーバーは断る理由を文章で返している
                // （枚数を確認できなかった 503、上限の 403 など）ので、それを出す。
                const { readApiError } = await import("../../../lib/utils/api");
                throw new Error(await readApiError(presignedRes, ""));
            }
            const { presignedUrl, publicUrl, key, contentType } = await presignedRes.json() as { presignedUrl: string; publicUrl: string; key?: string; contentType?: string };

            // **PUT の前に控える。** ここが PUT のあとだったので、`fetch` が
            // **reject** したとき（本文は上がりきったが応答が返らない）に
            // catch の `discardUploaded()` が空振りしていた。押し直すと
            // presign を取り直して別のキーへ上げ直すので、**再投稿のたびに
            // 動画1本ぶんの孤児が増える**（写真より実害が大きい）。
            //
            // ストーリーは写真と違い「上げたが保存していない実体」を
            // **使い回さない**（下書きにキーを覚えず、失敗したら presign から
            // やり直す）ので、控えを2つに分ける必要は無い。
            // 保存が通った時点で undefined に戻す——通ったあとの失敗
            // （一覧の再読込など）で、**使われている実体**を消さないため。
            uploadedKey = key;

            const s3Res = await fetch(presignedUrl, {
                method: "PUT",
                signal,
                body: uploadFile,
                // サーバーが署名した種別で送る（`content-type` は署名対象。
                // 違う文字列だと S3 が 403 にする）
                headers: { "Content-Type": contentType ?? uploadFile.type },
            });
            if (!s3Res.ok) {
                log.error("story S3 upload failed:", s3Res.status);
                throw new Error("");
            }

            // **表示名は取りに行かない。** ここで `GET /user/profile` を待って
            // いたが、`createStory` は**クライアントの申告を受け取らない**
            // （なりすまし防止のためサーバーが `lookupDisplayName` で引く。
            // `stories.ts:176` にそう書いてある）。つまり**捨てられる値のために
            // Lambda を1本余計に叩いて、その往復ぶん利用者を待たせていた**
            // ——関数ごとにコールドスタートがあり、同時実行はアカウント全体で
            // 10しかないので、待ちはミリ秒では済まない。
            // 投稿の往復は presign → S3 → 保存 の3つで足りる。

            const saveRes = await userFetch("/stories", {
                method: "POST",
                signal,
                body: JSON.stringify({
                    publicUrl,
                    ...(key ? { key } : {}),
                    mediaType: draft.mediaType,
                    // **文言は `texts` が持つ。** `caption`（残したときの題・
                    // 検索に出る文章）はサーバーがこれを繋いで書く——2か所で持たない
                    ...(texts.length ? { texts } : {}),
                    // **撮影地。** 残したときにそのまま写真の撮影地になる
                    // （`storyKeep.ts`）＝地図と `/location/<スラッグ>` に載る。
                    // 座標は地名とセットのときだけ送る（サーバーも同じ判断）
                    ...(sendLocation ? { location: sendLocation } : {}),
                    // **送る前に丸める。** サーバーも `sanitizeCoords` で丸めるが、
                    // 写真のアップロード画面は**送る前にも**丸めている
                    // （`page.tsx:870`）。片側だけ欠けると、経路が1つ増えた
                    // ときに生の緯度経度が外に出る側へ倒れる
                    ...(sendLocation && sendCoords ? { coords: sendCoords } : {}),
                    ...(draftSong ? { song: { title: draftSong.title, artist: draftSong.artist, artwork: draftSong.artwork, previewUrl: draftSong.previewUrl, trackUrl: draftSong.trackUrl, ...(songStart > 0 ? { startSec: songStart } : {}) } } : {}),
                    ...(draft.mediaType === "image" ? { durationSec } : {}),
                    ...(allowReplies ? {} : { allowReplies: false }),
                    ...(archive ? { archive: true } : {}),
                }),
            });
            if (!saveRes.ok) {
                // 保存に至らなかったので、先に上げた実体を消す。
                // 残すと、どの削除経路も DynamoDB の項目からキーを引くため
                // 誰にも辿れないオブジェクトになる（公開URLでは取れる）。
                await discardUploaded();
                // 投稿上限（429）はユーザーにそのまま伝える
                if (saveRes.status === 429) {
                    const err = await saveRes.json().catch(() => ({})) as { error?: string };
                    const limit = err.error ?? (locale === "en" ? "You've reached the story limit for 24 hours" : "24時間の投稿上限に達しています");
                    // 数えるのは直近24時間（サーバーの `countRecentStories`）。すぐ押しても通らない
                    setPostError({
                        reason: locale === "en"
                            ? `${limit}. You can post again 24 hours after your oldest one. Your work stays here until you close this screen.`
                            : `${limit.replace(/。$/, "")}。いちばん古い投稿から24時間たつと、また投稿できます。書いた文字と選んだ曲は、この画面を閉じるまで残ります。`,
                        retry: false,
                    });
                    return;
                }
                // `save ${status}` のような番号だけの文字列を投げない。
                // catch は e.message をそのまま出すので、利用者に「save 500」が
                // 見えていた。サーバーの理由を読めればそれを出す。
                const { readApiError } = await import("../../../lib/utils/api");
                throw new Error(await readApiError(saveRes, ""));
            }
            // 保存済み。印を消して、ここから先の失敗では実体を消さない。
            // ※ 現状、保存成功後に投げる await は無い（loadStories は内部で
            //   握り潰す）ので、これは**将来ここに処理を足したとき**のための
            //   防御。観測できないため変異テストでは固定していない。
            uploadedKey = undefined;

            showToast(locale === "en" ? "Story posted!" : "ストーリーを投稿しました", "success");
            closeDraft();
            await loadStories();
        } catch (e) {
            // **例外で終わった回も実体を消す。** !ok の分岐だけで消していた頃は、
            // オフライン・DNS 失敗などで userFetch 自体が投げると打ち消しを
            // 通らず、S3 に上げただけの孤児が残った（再投稿のたびに増える）。
            await discardUploaded();
            // **やめたのは失敗ではない。** 中断は利用者の操作なので、
            // 「投稿に失敗しました」ではなく、やめたことだけ伝えて畳む
            if ((e as { name?: string }).name === "AbortError") {
                closeDraft();
                showToast(locale === "en" ? "Cancelled" : "投稿をやめました", "info");
                return;
            }
            log.error("story upload error:", e);
            // サーバーが断る理由を文章で返している場合はそれを出す。
            // 固定文言で塗り潰していた頃は、枚数を確認できなかった 503 も
            // 上限の 403 も、全部「投稿に失敗しました」になっていて、
            // 利用者は何をすれば通るのか分からなかった。
            // 理由が無いとき（通信が切れたなど）だけ電波の文。英語の技術文字列（"Failed to fetch"）は出さない
            const kept = texts.length > 0 || draftSong;
            setPostError({
                reason: userFacingError(e, locale === "en"
                    ? `${kept ? "Your text and song are still here. " : ""}Try again when you have a better signal.`
                    : `${kept ? "書いた文字と選んだ曲は残っています。" : ""}電波の良いところで、もう一度お試しください。`),
                retry: true,
            });
        } finally {
            postAbortRef.current = null;
            setPosting(false);
        }
    }, [draft, texts, storyLocation, storyCoords, draftSong, songStart, durationSec,
        allowReplies, showLocation, archive,
        locale, showToast, loadStories, closeDraft, stopPreview]);

    // 自分のストーリーを削除
    const handleDeleteStory = useCallback(async (storyId: string, withPhotoId?: string) => {
        try {
            const { userFetch, isGoneResponse, readApiError } = await import("../../../lib/utils/api");
            // 「写真も一緒に消す」は写真の口 → ストーリーの口の順（2026-11-11・`storyDeletePaths`）
            for (const path of storyDeletePaths(storyId, withPhotoId)) {
            const res = await userFetch(path, { method: "DELETE" });
            // 404 は成功として扱う（別タブで先に消した／24時間で期限切れ）。
            // 失敗と読んで throw していたので `loadStories()` に到達せず、
            // **もう存在しないストーリーがバーに残り続けた**（開くと画像が
            // 取れない）。消えているなら目的は達成している。
            if (!res.ok && !await isGoneResponse(res)) {
                // **サーバーの理由をそのまま出す。** 画像を消せなかったときは
                // 行を残して 500 を返す（＝押し直せば続きから消える）ので、
                // 「削除できませんでした」だけだと、もう一度押せばよいことが
                // 伝わらない
                throw new Error(await readApiError(res,
                    locale === "en" ? "Couldn't delete it. Please try again." : "削除できませんでした。もう一度お試しください。"));
            }
            }
            showToast(locale === "en" ? "Story deleted" : "ストーリーを削除しました", "success");
            await loadStories();
            return true;
        } catch (e) {
            log.error("story delete error:", e);
            // **`e.message` をそのまま出さない。** `userFetch` は `fetch` を
            // そのまま返すので、機内モードや DNS 失敗では
            // `TypeError: Failed to fetch`（Safari は "Load failed"）が
            // 飛んでくる。素で出すと英語の技術文字列が画面に並ぶ
            // ——アップロード画面が同じ事故で作った境界を使う
            showToast(userFacingError(e, locale === "en" ? "Couldn't delete it. Please try again." : "削除できませんでした。もう一度お試しください。"), "error");
            return false;
        }
    }, [locale, showToast, loadStories]);

    // ストーリーはログインユーザー限定。未ログインではバー自体を出さない
    if (!isAuthenticated) return null;

    // 自分のストーリーは「あなた」の枠に統合して表示する（同じ人が2つ並ばないように）
    const ownGroupIdx = userId ? groups.findIndex((g) => g.userId === userId) : -1;
    // 自分の顔の頭文字（顔写真が無いとき）。ストーリーがあればその名前、無ければ読んである自分の名前（`ownName`）
    const ownDisplayName = ownGroupIdx >= 0 ? groups[ownGroupIdx].displayName : ownName?.displayName;
    const ownUnseen = ownGroupIdx >= 0 && hasUnseen(groups[ownGroupIdx], seen);

    const en = locale === "en";
    const isVideoDraft = draft?.mediaType === "video";
    /** 開いている道具。スマホは公開設定から始まる（そのまま投稿する人は、確かめて押すだけになる）。PC は公開設定がいつも見えているので文字から */
    const activeTool: StoryTool = composerTool && !(composerTool === "settings" && wide) && !(composerTool === "location" && isVideoDraft)
        ? composerTool
        : wide ? "text" : "settings";
    /** 写真が枠の幅いっぱいのときは角を丸めない（画面の端まで続いて見える） */
    const draftRound = draftMediaBox && draftMediaBox.left > 8 ? "rounded-xl" : "";
    const full = texts.length >= STORY_TEXTS_MAX;

    const audienceLine = (cls: string) => (
        <p className={`m-0 min-w-0 flex items-center gap-1.5 text-sm text-text-2 ${cls}`}>
            <UsersIcon aria-hidden="true" className="flex-none max-[359px]:hidden" style={{ width: 16, height: 16 }} />
            <span className="min-w-0">{en ? "Only your followers can see it. Gone in 24 hours." : "フォロワーだけに表示、24時間で消えます"}</span>
        </p>
    );

    /** 選んでいる物の下の段。消す、手前へ、足す。**選んでいるときだけ出す物**は、押しても効かない的を置かないため */
    const itemActions = (kind: "text" | "sticker") => {
        // 道具と違う種類を選んでいる間は、その種類の「消す」を出さない（文字の欄にスタンプの消すが並ぶと取り違える）
        const own = current && (kind === "text") === isStoryTextItem(current) ? current : null;
        return (
        <div className="flex items-center justify-between gap-2 min-h-[44px]">
            <p id="story-text-style-label" className="m-0 min-w-0 text-xs text-text-3">
                {own
                    ? (en ? "Drag it on the photo to move" : "写真の上でなぞると動きます")
                    : (en ? "Tap one on the photo to edit it" : "写真の上の物を押すと直せます")}
            </p>
            <div className="flex-none flex items-center -mr-2.5">
                {own && (
                    <button type="button" onClick={removeSelected} className={ICON_BTN} style={{ touchAction: "manipulation" }}
                            aria-label={isStoryStamp(own)
                                ? (en ? "Delete this sticker" : "このスタンプを消す")
                                : isStoryVote(own)
                                    ? (en ? "Delete this poll" : "この投票を消す")
                                    : (en ? "Delete this text" : "この文字を消す")}>
                        <TrashIcon aria-hidden="true" style={{ width: 20, height: 20 }} />
                    </button>
                )}
                {/* いちばん手前へ（**並びが重なり順**）。1つだけなら重なりようが無い */}
                {own && texts.length > 1 && (
                    <button type="button" onClick={bringSelectedToFront} className={ICON_BTN} style={{ touchAction: "manipulation" }}
                            aria-label={en ? "Bring to front" : "いちばん手前へ出す"}>
                        <ChevronDoubleUpIcon aria-hidden="true" style={{ width: 20, height: 20 }} />
                    </button>
                )}
                {kind === "text" && <button type="button" onClick={addText} disabled={full} className={ICON_BTN} style={{ touchAction: "manipulation" }}
                        aria-label={en ? "Add another text" : "文字を足す"}>
                    <PlusIcon aria-hidden="true" style={{ width: 22, height: 22 }} />
                </button>}
            </div>
        </div>
        );
    };

    /** 大きさのつまみ（段階のチップでは違いが見分けられなかった・owner「文字の大きさも変えたいよね」） */
    const sizeSlider = (label: string, value: number, onChange: (v: number) => void, small: React.ReactNode, big: React.ReactNode) => (
        <div className="flex items-center gap-3 min-h-[44px]">
            <span className="flex-none text-xs text-text-2" aria-hidden="true">{small}</span>
            <input type="range" min={STORY_SIZE_MIN} max={STORY_SIZE_MAX} step={STORY_SIZE_STEP} value={value}
                   onChange={(e) => onChange(Number(e.target.value))} aria-label={label}
                   className="flex-1 min-w-0 accent-white" style={{ height: 44 }} />
            <span className="flex-none text-lg font-semibold text-white" aria-hidden="true">{big}</span>
        </div>
    );
    const sizeWords = en ? ["S", "L"] : ["小", "大"];
    const fullNote = full && (
        <p className="m-0 mt-2 text-xs text-text-2">
            {en
                ? `Up to ${STORY_TEXTS_MAX} texts and stickers in total. Delete one to add another.`
                : `文字とスタンプは合わせて${STORY_TEXTS_MAX}個までです。足すには、どれか1つを消してください。`}
        </p>
    );

    const textPanel = () => (
        <>
            {/* **打つ欄は1つ。** 選んでいる文字を直す。選んでいなければ、打った時点で新しくできる */}
            <input
                type="text"
                value={currentText?.text ?? ""}
                onChange={(e) => editText(e.target.value)}
                maxLength={STORY_TEXT_LEN_MAX}
                disabled={full && !currentText}
                placeholder={en ? "Type here" : "文字を入れる"}
                aria-label={en ? "Text" : "文字"}
                className={`w-full ${FIELD} ring-line-strong disabled:opacity-50`}
                style={INPUT_STYLE}
            />
            {full && !currentText && fullNote}
            {texts.length > 0 && itemActions("text")}
            {/* 見せ方は**文字を選んでいるときだけ**（選んでいないと押しても効かない） */}
            {currentText && (
                <>
                    {/* 1度に1つだけ開く（owner「画面の範囲奪いすぎてる」）。写真がその分だけ広く見える */}
                    <div role="tablist" aria-label={en ? "Text style" : "文字の見せ方"} className="flex border-b border-line">
                        {([
                            ["font", en ? "Font" : "字体"],
                            ["color", en ? "Color" : "色"],
                            ["size", en ? "Size" : "大きさ"],
                            ["bg", en ? "Background" : "背景"],
                        ] as const).map(([k, label]) => (
                            <button key={k} type="button" role="tab" aria-selected={tool === k} onClick={() => setTool(k)}
                                    className={`flex-1 justify-center ${TAB_BASE} ${tool === k ? TAB_ON : TAB_OFF} ${FOCUS}`}
                                    style={{ touchAction: "manipulation" }}>
                                {label}
                            </button>
                        ))}
                    </div>
                    {/* どの欄でも高さを変えない（色の2段ぶん）。変えると、選び替えるたびに写真の大きさが動く */}
                    <div role="tabpanel" aria-label={en ? "Text style" : "文字の見せ方"} className="pt-4 min-h-[116px]">
                        {tool === "font" && (
                            <div className="-mx-4 px-4 py-1 flex gap-1.5 overflow-x-auto no-scrollbar lg:mx-0 lg:px-0 lg:flex-wrap lg:gap-y-2.5 lg:overflow-visible" role="group" aria-label={en ? "Font" : "字体"}>
                                {/* 各書体で名前を描く——手書き2種の字の表はこの欄を開いたときだけ読む（`app/fonts/storyFonts.ts`） */}
                                <StoryFontsLoader />
                                {STORY_FONT_KEYS.map((k) => (
                                    <button key={k} type="button" role="switch" aria-checked={currentText.font === k} onClick={() => patchSelected({ font: k })}
                                            className={`flex-none rounded-full transition-colors ${CHIP_HIT} ${currentText.font === k ? CHIP_ON : CHIP_OFF}`}
                                            style={{ ...CHIP_SIZE, touchAction: "manipulation", fontFamily: STORY_FONTS[k].css, fontWeight: STORY_FONTS[k].weight }}>
                                        {STORY_FONTS[k].label}
                                    </button>
                                ))}
                            </div>
                        )}
                        {tool === "color" && (
                            <div className="grid grid-cols-6 gap-y-2 justify-items-center" role="group" aria-label={en ? "Color" : "色"}>
                                {STORY_COLOR_KEYS.map((k) => {
                                    const on = currentText.color === k;
                                    return (
                                        <button key={k} type="button" role="switch" aria-checked={on} onClick={() => patchSelected({ color: k })}
                                                aria-label={STORY_COLORS[k].label}
                                                className={`w-[44px] h-[44px] flex items-center justify-center rounded-full ${FOCUS}`}
                                                style={{ touchAction: "manipulation" }}>
                                            <span aria-hidden="true"
                                                  className={`w-[36px] h-[36px] rounded-full flex items-center justify-center ${on ? "ring-2 ring-white ring-offset-2 ring-offset-black" : "ring-1 ring-inset ring-line-strong"}`}
                                                  style={{ background: STORY_COLORS[k].hex, color: k === "black" ? "#fff" : "#000" }}>
                                                {on && <CheckIcon style={{ width: 16, height: 16, strokeWidth: 2.5 }} />}
                                            </span>
                                        </button>
                                    );
                                })}
                            </div>
                        )}
                        {tool === "size" && sizeSlider(en ? "Text size" : "文字の大きさ", currentText.size ?? STORY_SIZE_DEFAULT,
                            (v) => patchSelected({ size: clampStoryTextSize(v) }), "A", "A")}
                        {tool === "bg" && (
                            <div className="flex flex-wrap gap-x-1.5 gap-y-2.5 py-1" role="group" aria-label={en ? "Text background" : "文字の背景"}>
                                {STORY_BGS.map((k) => (
                                    <button key={k} type="button" role="switch" aria-checked={currentText.bg === k} onClick={() => patchSelected({ bg: k })}
                                            className={`flex-none rounded-full transition-colors ${CHIP_HIT} ${currentText.bg === k ? CHIP_ON : CHIP_OFF}`}
                                            style={{ ...CHIP_SIZE, touchAction: "manipulation" }}>
                                        {k === "none" ? (en ? "None" : "なし") : k === "soft" ? (en ? "Dim" : "うすい黒") : (en ? "Filled" : "塗りつぶし")}
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>
                </>
            )}
        </>
    );

    const stickerPanel = () => (
        <>
            {currentVote ? (
                <div role="group" aria-label={en ? "Poll" : "投票"}>
                    {/* 上限は保存側と同じ定数（超えた分は保存で切られる——打てたのに消える、を作らない） */}
                    <label className="block">
                        <span className="block text-sm text-text-2 mb-1.5">{en ? "Question" : "質問"}</span>
                        <input type="text" value={currentVote.question} onChange={(e) => patchVote({ question: e.target.value })}
                               maxLength={STORY_VOTE_QUESTION_MAX} placeholder={en ? `Up to ${STORY_VOTE_QUESTION_MAX} characters` : `${STORY_VOTE_QUESTION_MAX}文字まで`}
                               className={`w-full ${FIELD} ring-line-strong`} style={INPUT_STYLE} />
                    </label>
                    <div className="mt-3 flex gap-3">
                        {currentVote.options.map((opt, k) => (
                            <label key={k} className="flex-1 min-w-0">
                                <span className="block text-sm text-text-2 mb-1.5">{en ? `Option ${k + 1}` : `選択肢${k + 1}`}</span>
                                <input type="text" value={opt}
                                       onChange={(e) => {
                                           const next: [string, string] = [...currentVote.options];
                                           next[k] = e.target.value;
                                           patchVote({ options: next });
                                       }}
                                       maxLength={STORY_VOTE_OPTION_MAX} placeholder={en ? `Up to ${STORY_VOTE_OPTION_MAX}` : `${STORY_VOTE_OPTION_MAX}文字まで`}
                                       className={`w-full ${FIELD} ring-line-strong`} style={INPUT_STYLE} />
                            </label>
                        ))}
                    </div>
                    {/* 欠けは**ここで言う**（送る前に止めているので、理由が無いと投稿ボタンが黙って押せないだけになる） */}
                    {!isCompleteStoryVote(currentVote) && (
                        <p className="m-0 mt-2 text-xs text-text-2" role="status">
                            {en ? "Fill in the question and both options to post." : "質問と2つの選択肢を書くと投稿できます。"}
                        </p>
                    )}
                </div>
            ) : (
                <>
                    {/* スタンプ。文字が1つも無くても置ける。上限は文字と合わせて数える */}
                    <div className="grid grid-cols-6 gap-y-2 justify-items-center" role="group" aria-label={en ? "Stickers" : "スタンプ"}>
                        {STORY_STAMP_KEYS.map((k) => (
                            <button key={k} type="button" onClick={() => addStamp(k)} disabled={full} aria-label={STORY_STAMPS[k].label}
                                    className={`w-[44px] h-[44px] rounded-full bg-chip flex items-center justify-center hover:bg-white/12 active:scale-95 transition disabled:opacity-35 ${FOCUS}`}
                                    style={{ fontSize: 22, lineHeight: 1, touchAction: "manipulation" }}>
                                <span aria-hidden="true">{STORY_STAMPS[k].glyph}</span>
                            </button>
                        ))}
                    </div>
                    {/* **投票は1つのストーリーに1つ**（票をストーリー単位で数える）。置いたら押せなくして、理由を書く */}
                    <button type="button" onClick={addVote} disabled={hasVote || full}
                            className={`mt-3 w-full inline-flex items-center justify-center gap-2 hover:bg-white/5 transition-colors disabled:opacity-35 ${BTN_LINE} ${FOCUS}`}
                            style={{ touchAction: "manipulation" }}>
                        <ChartBarIcon aria-hidden="true" style={{ width: 18, height: 18 }} />
                        {en ? "Add a poll" : "投票を足す"}
                    </button>
                    {hasVote && !full && (
                        <p className="m-0 mt-2 text-xs text-text-2">{en ? "One poll per story." : "投票は1つのストーリーに1つです。"}</p>
                    )}
                    {fullNote}
                </>
            )}
            {current && !currentText && <div className="mt-1">{itemActions("sticker")}</div>}
            {/* **スタンプと投票は大きさだけ。** 字体や色は効かない。傾きは角の丸と `[` `]` */}
            {(currentVote || (current && isStoryStamp(current))) && sizeSlider(
                currentVote ? (en ? "Poll size" : "投票の大きさ") : (en ? "Sticker size" : "スタンプの大きさ"),
                current!.size, (v) => transformText(selected!, { size: v }), sizeWords[0], sizeWords[1])}
        </>
    );

    /** 撮影地。写真の位置の記録から自動で入る（設定 `jp_gps_autofill` が切なら入らない）。空だと、残した写真がどこにも繋がらない */
    const locationPanel = () => (
        <>
            <label htmlFor="story-draft-location" className="block text-sm text-text-2 mb-1.5">{en ? "Location (optional)" : "撮影地（任意）"}</label>
            <input
                id="story-draft-location"
                type="text"
                value={storyLocation}
                onChange={(e) => {
                    // 打ち直した文字は本人のもの（GPS の印を外す）
                    locationFromGpsRef.current = false;
                    setStoryLocation(e.target.value);
                }}
                maxLength={200}
                className={`w-full ${FIELD} ring-line-strong`}
                style={INPUT_STYLE}
            />
            <p className="m-0 mt-2 text-xs text-text-3">
                {en ? "With a location, a photo you keep from this story goes on the map." : "書いておくと、写真として残したときに地図に載ります。"}
            </p>
        </>
    );

    const playButton = (song: SongResult, label: string, onPlay: () => void) => (
        <button type="button" onClick={() => previewingId === song.id ? stopPreview() : onPlay()} className={ICON_BTN} style={{ touchAction: "manipulation" }} aria-label={label}>
            {previewingId === song.id
                ? <PauseIcon aria-hidden="true" style={{ width: 20, height: 20 }} />
                : <PlayIcon aria-hidden="true" style={{ width: 20, height: 20 }} />}
        </button>
    );
    const songNames = (song: SongResult) => (
        <span className="min-w-0 flex-1">
            <span className="block truncate text-base text-white">{song.title}</span>
            <span className="block truncate text-xs text-text-3">{song.artist}</span>
        </span>
    );

    const songPanel = () => draftSong ? (
        <>
            <div className="flex items-center gap-3 min-h-[56px]">
                <SongArtwork src={draftSong.artwork} className="w-[44px] h-[44px] rounded-lg object-cover bg-chip flex-none" />
                {songNames(draftSong)}
                <span className="flex-none flex items-center -mr-2.5">
                    {playButton(draftSong, previewingId === draftSong.id ? (en ? "Pause" : "停止") : (en ? "Play" : "再生"),
                        () => playPreview(draftSong, songStart, songWindowSec))}
                    <button type="button" onClick={() => { stopPreview(); setDraftSong(null); setSongStart(0); }} className={ICON_BTN}
                            style={{ touchAction: "manipulation" }} aria-label={en ? "Remove song" : "曲を外す"}>
                        <XMarkIcon aria-hidden="true" style={{ width: 22, height: 22 }} />
                    </button>
                </span>
            </div>
            {/* 流す所。乗る範囲を白枠で示し、その中だけを繰り返し鳴らす。動画は長さが可変で、曲は動画の長さぶん
                流れるので選べない（動かないバーを出すと、壊れて見える） */}
            {isVideoDraft ? (
                <p className="m-0 mt-2 text-xs text-text-3">
                    {en ? "Plays from the start for the length of the video. You can't pick the part." : "動画の長さぶん、曲の頭から流れます。流す所は選べません。"}
                </p>
            ) : (
                <div className="mt-2">
                    <div className="flex items-center justify-between gap-3 mb-2 text-sm">
                        <span className="text-text-2">{en ? "Pick the part to play" : "流す所を選ぶ"}</span>
                        <span className="text-white tabular-nums">
                            {fmtSec(songStart)}{en ? " to " : " から "}{fmtSec(Math.min(SONG_PREVIEW_SEC, songStart + songWindowSec))}
                        </span>
                    </div>
                    {/* バーのどこを押しても、押した位置が範囲の中央になる（透明な range だと iOS では見えないつまみを掴まないと動かない） */}
                    <div
                        ref={trimBarRef}
                        role="slider"
                        tabIndex={posting ? -1 : 0}
                        aria-label={locale === "en" ? "Song start position" : "曲の開始位置"}
                        aria-valuemin={0}
                        aria-valuemax={maxSongStart}
                        aria-valuenow={Math.min(songStart, maxSongStart)}
                        aria-valuetext={`${fmtSec(songStart)}${en ? " to " : " から "}${fmtSec(Math.min(SONG_PREVIEW_SEC, songStart + songWindowSec))}`}
                        onPointerDown={(e) => {
                            if (posting) return;
                            e.currentTarget.setPointerCapture(e.pointerId);
                            setTrimDragging(true);
                            applyTrimFromPointer(e.clientX);
                        }}
                        onPointerMove={(e) => {
                            if (!trimDragging) return;
                            e.preventDefault();
                            applyTrimFromPointer(e.clientX);
                        }}
                        onPointerUp={(e) => {
                            setTrimDragging(false);
                            try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
                        }}
                        onPointerCancel={() => setTrimDragging(false)}
                        onKeyDown={(e) => {
                            const step = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
                            if (step === 0 && e.key !== "Home" && e.key !== "End") return;
                            e.preventDefault();
                            const next = e.key === "Home" ? 0 : e.key === "End" ? maxSongStart : songStart + step;
                            applyTrimStart(next);
                        }}
                        className={`relative h-12 rounded-field bg-surface-2 ring-1 ring-inset ring-line overflow-hidden select-none ${posting ? "opacity-50" : "cursor-pointer"} focus:outline-none focus-visible:ring-2 focus-visible:ring-accent`}
                        // 縦スクロールにドラッグを取られないようにする
                        style={{ touchAction: "none", WebkitTapHighlightColor: "transparent" }}
                    >
                        {/* 選ばれている範囲 */}
                        <div
                            className={`absolute inset-y-0 bg-white/25 ring-2 ring-white/70 rounded-lg pointer-events-none ${trimDragging ? "" : "transition-[left] duration-75"}`}
                            style={{
                                left: `${(songStart / SONG_PREVIEW_SEC) * 100}%`,
                                width: `${(songWindowSec / SONG_PREVIEW_SEC) * 100}%`,
                            }}
                        >
                            {/* 掴めることが分かるつまみ */}
                            <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-6 h-1 rounded-full bg-white/80" />
                        </div>
                        {/* 再生位置 */}
                        {previewingId === draftSong.id && (
                            <div
                                className="absolute inset-y-0 w-[2px] bg-white pointer-events-none"
                                style={{ left: `${(previewTime / SONG_PREVIEW_SEC) * 100}%` }}
                            />
                        )}
                    </div>
                    <p className="m-0 mt-2 text-xs text-text-3">
                        {en ? `Plays for ${songWindowSec}s, the same as the story.` : `表示する長さと同じ${songWindowSec}秒が流れます。`}
                    </p>
                </div>
            )}
        </>
    ) : (
        <>
            <div className="flex gap-2">
                <input
                    type="text"
                    value={songQuery}
                    onChange={(e) => setSongQuery(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter" && !isImeKey(e.nativeEvent)) { e.preventDefault(); void searchDraftSongs(); } }}
                    placeholder={en ? "Song or artist" : "曲名かアーティスト名"}
                    aria-label={en ? "Song or artist" : "曲名かアーティスト名"}
                    autoFocus
                    className={`flex-1 min-w-0 ${FIELD} ring-line-strong`}
                    style={INPUT_STYLE}
                />
                <button type="button" onClick={() => void searchDraftSongs()} disabled={songSearching || !songQuery.trim()}
                        aria-label={en ? "Search" : "探す"}
                        className={`flex-none min-w-[72px] inline-flex items-center justify-center hover:bg-white/5 transition-colors disabled:opacity-40 ${BTN_LINE} ${FOCUS}`}
                        style={{ minHeight: 48, touchAction: "manipulation" }}>
                    {songSearching ? <ArrowPathIcon aria-hidden="true" className="motion-safe:animate-spin" style={{ width: 18, height: 18 }} /> : (en ? "Search" : "探す")}
                </button>
            </div>
            {songSearching ? (
                <p role="status" className="m-0 mt-2 text-xs text-text-2">{en ? "Searching…" : "曲を探しています…"}</p>
            ) : songSearchError ? (
                <div className="mt-1 flex items-center justify-between gap-3 min-h-[44px]">
                    <SendError message={en ? "Couldn't search for songs" : "曲を探せませんでした"} className="min-w-0 flex-1" />
                    <button type="button" onClick={() => void searchDraftSongs()}
                            className={`flex-none min-h-[44px] text-sm font-semibold text-accent hover:text-accent-strong rounded ${FOCUS}`} style={{ touchAction: "manipulation" }}>
                        {en ? "Search again" : "もう一度探す"}
                    </button>
                </div>
            ) : songNotFound ? (
                <p role="status" className="m-0 mt-2 text-xs text-text-2">
                    {en ? "No songs matched. Try a shorter title or the artist's name." : "合う曲が見つかりませんでした。曲名を短くするか、アーティスト名で探してください。"}
                </p>
            ) : songResults.length > 0 && (
                <ul className="list-none m-0 mt-2 p-0 divide-y divide-line">
                    {songResults.map((r) => (
                        <li key={r.id} className="flex items-center gap-3 min-h-[60px]">
                            <SongArtwork src={r.artwork} className="w-[44px] h-[44px] rounded-lg object-cover bg-chip flex-none" />
                            {songNames(r)}
                            {/* 決める前に聴いて確かめられる */}
                            {playButton(r, previewingId === r.id ? (en ? `Pause ${r.title}` : `${r.title} を停止`) : (en ? `Play ${r.title}` : `${r.title} を試聴`), () => playPreview(r))}
                            <button type="button"
                                    onClick={() => { stopPreview(); setDraftSong(r); setSongStart(0); clearSongSearch(); setSongQuery(""); }}
                                    aria-label={en ? `Use ${r.title}` : `${r.title} を使う`}
                                    className={`flex-none ${INLINE_BTN} ${INLINE_LINE}`} style={{ ...INLINE_BTN_STYLE, touchAction: "manipulation" }}>
                                {en ? "Use" : "使う"}
                            </button>
                        </li>
                    ))}
                </ul>
            )}
        </>
    );

    /**
     * 公開設定。**公開範囲の選択は置かない**——ストーリーはフォロワーだけが見る
     * （2026-09-22・owner の判断。経緯は `api-user/src/storyVisibility.ts`）。
     * アーカイブは、最後に選んだ値を人ごとに覚える（2026-11-11 判断）
     */
    const settingsRows = () => (
        <div className="divide-y divide-line" role="group" aria-label={en ? "Sharing" : "公開設定"}>
            {/* 表示する長さ（写真だけ。動画は動画の長さで決まる） */}
            {!isVideoDraft && (
                <div className="flex items-center justify-between gap-3 min-h-[52px]" role="group" aria-labelledby="story-duration-label">
                    <span id="story-duration-label" className="text-base text-white">{en ? "Show for" : "表示する長さ"}</span>
                    <span className="flex-none flex gap-2">
                        {STORY_DURATION_CHOICES.map((s) => (
                            <button key={s} type="button" aria-pressed={durationSec === s}
                                    onClick={() => {
                                        setDurationSec(s);
                                        // 長くしたら、曲の範囲が30秒を超えないように詰める
                                        setSongStart((v) => Math.min(v, Math.max(0, SONG_PREVIEW_SEC - s)));
                                    }}
                                    className={`rounded-full transition-colors ${CHIP_HIT} ${durationSec === s ? CHIP_ON : CHIP_OFF}`}
                                    style={{ ...CHIP_SIZE, touchAction: "manipulation" }}>
                                {s}{en ? "s" : "秒"}
                            </button>
                        ))}
                    </span>
                </div>
            )}
            {([
                [en ? "Allow replies" : "返信を受け付ける", allowReplies, () => setAllowReplies((v) => !v)],
                [en ? "Keep in archive" : "アーカイブに残す", archive, () => changeArchive(!archive)],
                // **位置は写真だけ**（動画の位置はサーバーも受けない）
                ...(isVideoDraft ? [] : [[en ? "Show location" : "撮影地を表示する", showLocation, () => setShowLocation((v) => !v)]]),
            ] as Array<[string, boolean, () => void]>).map(([label, on, toggle]) => (
                <div key={label} className="flex items-center justify-between gap-3 min-h-[52px]">
                    <span className="text-base text-white" aria-hidden="true">{label}</span>
                    <ToggleSwitch on={on} label={label} onToggle={toggle} />
                </div>
            ))}
        </div>
    );

    return (
        <div className="mb-5">
            <div className="flex gap-2 overflow-x-auto no-scrollbar -mx-4 px-4 lg:-mx-1 lg:px-1 py-1" aria-busy={loading || undefined}>
                {/* 自分の枠は常に1つだけ。すでに投稿があればリング＝自分のストーリー、
                    右下の「+」で追加投稿。まだ無ければ「+」だけを出す。 */}
                {userId && (
                    <div className={`relative ${CELL}`}>
                        <button
                            onClick={() => { if (ownGroupIdx >= 0) setViewerGroup(ownGroupIdx); else fileInputRef.current?.click(); }}
                            disabled={posting}
                            className={`disabled:opacity-50 group rounded-full ${FOCUS}`}
                            style={{ touchAction: "manipulation", WebkitTapHighlightColor: "transparent" }}
                            aria-label={ownGroupIdx >= 0
                                ? (locale === "en" ? "View your story" : "自分のストーリーを見る")
                                : (locale === "en" ? "Add a story" : "ストーリーを追加")}
                        >
                            <div
                                className="rounded-full p-0.5 group-active:scale-95 transition-transform"
                                style={{ background: ownGroupIdx >= 0 ? (ownUnseen ? RING_UNSEEN : RING_SEEN) : "transparent" }}
                            >
                                <div className="rounded-full p-0.5 bg-bg">
                                    <UserAvatar userId={userId} name={ownDisplayName} username={ownName?.username} className="w-[64px] h-[64px]" iconClassName="w-8 h-8" />
                                </div>
                            </div>
                        </button>
                        {/* 「＋」は白。真鍮は新着の輪だけに使い、合図をはっきりさせる（2026-12-27 の板）。見た目 24・押せる広さ 44 */}
                        <button
                            onClick={() => fileInputRef.current?.click()}
                            disabled={posting}
                            className={`absolute top-[36px] -right-2 w-[44px] h-[44px] rounded-full flex items-center justify-center active:scale-90 transition ${FOCUS}`}
                            style={{ touchAction: "manipulation" }}
                            aria-label={locale === "en" ? "Add a story" : "ストーリーを追加"}
                        >
                            <span aria-hidden="true" className="w-[24px] h-[24px] rounded-full ring-2 ring-bg bg-primary text-ink flex items-center justify-center">
                                {posting
                                    ? <ArrowPathIcon className="motion-safe:animate-spin" style={{ width: 16, height: 16 }} />
                                    : <PlusIcon style={{ width: 16, height: 16 }} strokeWidth={2} />}
                            </span>
                        </button>
                        <span className="text-xs text-text-2">
                            {locale === "en" ? "Your story" : "あなた"}
                        </span>
                    </div>
                )}

                {/* 他ユーザーのストーリーリング（自分は上の枠に統合済みなので除く） */}
                {groups.map((group, idx) => {
                    if (idx === ownGroupIdx) return null;
                    const unseen = hasUnseen(group, seen);
                    return (
                        <button
                            key={group.userId}
                            onClick={() => setViewerGroup(idx)}
                            className={`group rounded-field ${CELL} ${FOCUS}`}
                            style={{ touchAction: "manipulation", WebkitTapHighlightColor: "transparent" }}
                        >
                            <div
                                className="rounded-full p-0.5 group-active:scale-95 transition-transform"
                                style={{ background: unseen ? RING_UNSEEN : RING_SEEN }}
                            >
                                <div className="rounded-full p-0.5 bg-bg">
                                    <UserAvatar userId={group.userId} name={group.displayName} className="w-[64px] h-[64px]" iconClassName="w-8 h-8" />
                                </div>
                            </div>
                            <span className={`text-xs max-w-full truncate ${unseen ? "text-text-2" : "text-text-3"}`}>
                                {group.displayName}
                            </span>
                        </button>
                    );
                })}

                {/* 一覧が無いときは、読み込み中、読めなかった、0件を**同じ場所で言い分ける**（混ぜると、失敗が
                    「誰も投稿していない」に見える）。前の一覧が残っている間の失敗は意図して黙る */}
                {groups.length === 0 && (loading && !loadError ? (
                    [0, 1, 2, 3].map((k) => (
                        <span key={k} data-testid="story-skeleton" aria-hidden="true" className={CELL}>
                            <span className="m-1 w-[64px] h-[64px] rounded-full bg-surface-2" />
                            <span className="my-0.5 w-[44px] h-[12px] rounded bg-surface-2" />
                        </span>
                    ))
                ) : loadError ? (
                    <div role="alert" className="flex-1 min-w-0 self-center">
                        <p className="m-0 text-sm text-white">{locale === "en" ? "Couldn't load stories" : "ストーリーを読み込めませんでした"}</p>
                        {/* 読み直す間も置いたまま印を出す（骨格に替えると、また失敗したときに何も起きなかったように見え、フォーカスも落ちる） */}
                        <button type="button" onClick={() => { if (!loading) void loadStories(); }} aria-disabled={loading || undefined}
                                className={`inline-flex items-center gap-1.5 min-h-[44px] aria-disabled:opacity-50 text-sm font-semibold text-accent hover:text-accent-strong rounded ${FOCUS}`}
                                style={{ touchAction: "manipulation" }}>
                            {loading && <ArrowPathIcon aria-hidden="true" className="motion-safe:animate-spin" style={{ width: 16, height: 16 }} />}
                            {locale === "en" ? "Load again" : "もう一度読み込む"}
                        </button>
                    </div>
                ) : (
                    <button type="button" onClick={() => fileInputRef.current?.click()} disabled={posting}
                            className={`flex-1 min-w-0 self-center text-left rounded-field ${FOCUS}`} style={{ minHeight: 44, touchAction: "manipulation" }}>
                        <span className="block text-sm font-semibold text-white">{locale === "en" ? "Post a story" : "ストーリーを投稿する"}</span>
                        <span className="block mt-1 text-xs text-text-3">
                            {locale === "en" ? "Show your followers a photo or short video that's gone in 24 hours." : "24時間で消える写真や短い動画を、フォロワーに見せられます。"}
                        </span>
                    </button>
                ))}
            </div>

            <input
                ref={fileInputRef}
                type="file"
                accept="image/*,video/mp4,video/webm,video/quicktime"
                className="hidden"
                onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleFileSelect(f);
                    e.target.value = "";
                }}
            />

            {/* 投稿する前の画面。上の帯、写真、選んだ道具の欄を縦に並べ、**写真に何も重ねない**（2026-12-27 の板）。
                PC と横に倒したスマホは、左に写真、右に道具の列（`side:`） */}
            {draft && (
                <div
                    ref={draftRef}
                    className="fixed inset-0 z-[95] bg-black flex flex-col"
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="story-draft-title"
                >
                    {/* 上の帯。投稿はここ——欄が伸びても落ちない（台帳 STORY-4） */}
                    <div
                        className={`flex-none grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] max-[359px]:grid-cols-[auto_minmax(0,1fr)_auto] items-center text-center min-h-[56px] px-4 lg:min-h-[72px] lg:px-8 lg:border-b lg:border-line box-content ${photoOnly ? "sr-only" : ""}`}
                        style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}
                    >
                        <span className="justify-self-start">
                            {/* 閉じるしか無い失敗では、下の「閉じる」と2つ並べない */}
                            {!photoOnly && (postError === null || postError.retry) && (
                                <button
                                    ref={draftCancelRef}
                                    type="button"
                                    // **投稿中も押せる。** 押したら要求を中断して畳む
                                    onClick={() => {
                                        if (posting) { postAbortRef.current?.abort(new DOMException("cancelled", "AbortError")); return; }
                                        closeDraft();
                                    }}
                                    className={`min-h-[44px] min-w-[44px] text-left text-base text-white hover:text-white/80 rounded ${FOCUS}`}
                                    style={{ touchAction: "manipulation" }}
                                    aria-label={posting ? (en ? "Stop posting" : "投稿をやめる") : (en ? "Cancel" : "キャンセル")}
                                >
                                    {posting ? (en ? "Stop" : "やめる") : (en ? "Cancel" : "キャンセル")}
                                </button>
                            )}
                        </span>
                        <h2 id="story-draft-title" className="m-0 text-sm lg:text-lg font-semibold text-white">
                            {en ? "New story" : "新しいストーリー"}
                        </h2>
                        <span className="justify-self-end">
                            {!photoOnly && !postError && (
                                <button
                                    type="button"
                                    onClick={() => { if (!posting) void handlePost(); }}
                                    // 投稿している間は言葉を替えず、輪の印を前に足して薄くする
                                    aria-disabled={posting || undefined}
                                    disabled={voteIncomplete}
                                    className={`min-h-[44px] px-4 lg:px-5 inline-flex items-center justify-center gap-1.5 rounded-full bg-primary text-ink text-sm lg:text-base font-semibold whitespace-nowrap hover:brightness-110 transition disabled:opacity-50 aria-disabled:opacity-50 aria-disabled:cursor-default ${FOCUS}`}
                                    style={{ touchAction: "manipulation" }}
                                >
                                    {posting && <ArrowPathIcon aria-hidden="true" className="motion-safe:animate-spin" style={{ width: 16, height: 16 }} />}
                                    {en ? "Post" : "投稿する"}
                                </button>
                            )}
                        </span>
                    </div>

                    <div className={`flex-1 min-h-0 flex flex-col ${photoOnly ? "" : "side:grid side:grid-cols-[minmax(0,1fr)_320px] lg:grid-cols-[minmax(0,1fr)_400px]"} pl-[env(safe-area-inset-left,0px)] pr-[env(safe-area-inset-right,0px)] lg:px-0`}>
                    <div className="flex-[1_0_auto] flex flex-col min-w-0 side:min-h-0 lg:py-3.5 lg:px-8">
                        {/* **写真の大きさで伸び縮みさせない**（`relative` の枠に `absolute` で入れる）。
                            枠は残りの高さ。道具の欄が長いときも、画面の3割は写真に残す */}
                        <div className="relative flex-1 min-h-[30dvh] side:min-h-0">
                        <div
                            ref={draftMediaAreaRef}
                            data-testid="story-draft-media"
                            className="absolute inset-0 flex items-center justify-center"
                            // **掴むのは文字そのもの。** 掴んだ文字を選び、指が離れるまでその1つだけを動かす。
                            // **余白は「タップで外す・なぞって動かす」**——選んでいる間は、写真のどこを
                            // なぞってもその文字が付いてくる。判定は `lib/utils/tap.ts`（送りと同じしきい値）
                            onPointerDown={(e) => {
                                if (posting) return;
                                bgPressRef.current = { t: Date.now(), x: e.clientX, y: e.clientY };
                                const area = draftMediaAreaRef.current;
                                if (typeof area?.setPointerCapture === "function") area.setPointerCapture(e.pointerId);
                            }}
                            onPointerMove={(e) => {
                                // **ハンドルが先。** 角を掴んでいる間は、
                                // 同じ指の動きを「文字を運ぶ」に流さない
                                // （流すと、回しながら文字が指を追って飛んでいく）。
                                //
                                // **掴んだ指のぶんだけ見る。** 囲みは画面いっぱい
                                // （`absolute inset-0`）なので、端末を支える親指が
                                // 触れれば別の `pointerId` がここへ来る。見分けずに
                                // 通すと、その指の座標で回転が決まって**文字が飛ぶ**。
                                // 掴んでいる間は他の指を丸ごと無視する
                                const h = handleGrabRef.current;
                                if (h) {
                                    if (e.pointerId === h.pointerId) {
                                        transformText(h.index, handleMove(h.grab, e.clientX, e.clientY));
                                    }
                                    return;
                                }
                                // 余白から始めたなぞりは、**選んでいる文字**を連れていく
                                const press = bgPressRef.current;
                                if (press && draggingIndexRef.current === null
                                    && selected !== null && movedBeyondTap(press, e.clientX, e.clientY)) {
                                    draggingIndexRef.current = selected;
                                    setDragging(true);
                                }
                                const i = draggingIndexRef.current;
                                if (i === null) return;
                                moveTextTo(i, e.clientX, e.clientY);
                            }}
                            onPointerUp={(e) => {
                                // **ハンドルを離した回は、タップの判定に入れない。**
                                //
                                // **控えは必ず落とす。** 以前はここで早く `return`
                                // していたので `bgPressRef` が残り、別の指
                                // （端末を支える親指）の pointerup を拾った回に
                                // **掴み続けている指の次の動きで文字がそこへ飛んだ**。
                                // 掴んだ指以外では回転を終わらせない
                                const h = handleGrabRef.current;
                                if (h) {
                                    bgPressRef.current = null;
                                    if (e.pointerId === h.pointerId) {
                                        handleGrabRef.current = null;
                                        setDragging(false);
                                    }
                                    return;
                                }
                                // 動かさずに離した＝タップ。選択を外して、ほかの欄を戻す
                                const press = bgPressRef.current;
                                bgPressRef.current = null;
                                if (press && draggingIndexRef.current === null
                                    && !movedBeyondTap(press, e.clientX, e.clientY)) {
                                    setSelected(null);
                                }
                                draggingIndexRef.current = null;
                                setDragging(false);
                            }}
                            onPointerCancel={() => {
                                handleGrabRef.current = null;
                                bgPressRef.current = null;
                                draggingIndexRef.current = null;
                                setDragging(false);
                            }}
                            // 選んでいる間は、端末のスクロールに指を取られない
                            style={selected !== null && !posting ? { touchAction: "none" } : undefined}
                        >
                            {/* ⚠️ **`max-w-full max-h-full`（`w-full h-full` ではない）。** 要素が絵に縮むので、
                                測った矩形がそのまま絵の矩形になる。見る側（`StoryViewer`）と揃えないと、
                                **置いた場所と出る場所がずれる**（実測） */}
                            {isVideoDraft ? (
                                <video ref={attachDraftMedia} src={draft.previewUrl} className={`block max-w-full max-h-full object-contain ${draftRound}`} controls playsInline muted loop autoPlay onLoadedData={measureDraftMedia} />
                            ) : (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img ref={attachDraftMedia} src={draft.previewUrl} alt="" className={`block max-w-full max-h-full object-contain ${draftRound}`} draggable={false} onLoad={measureDraftMedia} />
                            )}
                            {/* 置いた文字。**見る側とまったく同じ部品**——別々に描くと
                                「置いた場所と出る場所が違う」になる */}
                            {texts.length > 0 && (
                                <StoryTextOverlay
                                    texts={texts}
                                    box={draftMediaBox}
                                    dimmed={dragging}
                                    selectedIndex={selected}
                                    locale={locale}
                                    onNudge={posting ? undefined : nudgeText}
                                    onTransform={posting ? undefined : transformText}
                                    onGrabHandle={posting ? undefined : grabTextHandle}
                                    onPickIndex={posting ? undefined : (i, e) => {
                                        e.preventDefault();
                                        // **囲みへ伝えない。** 囲みの pointerdown は
                                        // 「余白をさわった＝選択を外す」なので、
                                        // 伝わると選んだ直後に外れる
                                        e.stopPropagation();
                                        setSelected(i);
                                        draggingIndexRef.current = i;
                                        setDragging(true);
                                        // 掴んだ文字から指が出ても追随させる。捕まえるのは
                                        // **囲み**（動かす計算がそこの座標を使う）。
                                        //
                                        // ⚠️ **持っているか確かめてから呼ぶ。** 無い環境
                                        // （jsdom で実際に踏んだ）では投げ、ハンドラの中で
                                        // 投げると**その場で掴みごと壊れる**。追随しなく
                                        // なるだけで、動かすこと自体は続けられる
                                        const area = draftMediaAreaRef.current;
                                        if (typeof area?.setPointerCapture === "function") area.setPointerCapture(e.pointerId);
                                    }}
                                />
                            )}
                        </div>
                        </div>
                        {postError && !photoOnly && (
                            <div className="flex-none px-4 pt-3 lg:px-0 lg:w-full lg:max-w-[480px] lg:mx-auto">
                                <SendError
                                    message={en ? "Couldn't post your story" : "投稿できませんでした"}
                                    note={postError.reason}
                                />
                                {postError.retry ? (
                                    <button ref={postErrorBtnRef} type="button" onClick={() => void handlePost()} disabled={voteIncomplete}
                                            className={`mt-3 w-full ${BTN_FILL} bg-primary text-ink hover:brightness-110 transition disabled:opacity-50 ${FOCUS}`}
                                            style={{ touchAction: "manipulation" }}>
                                        {en ? "Post again" : "もう一度投稿する"}
                                    </button>
                                ) : (
                                    <button ref={postErrorBtnRef} type="button" onClick={closeDraft}
                                            className={`mt-3 w-full hover:bg-white/5 transition-colors ${BTN_LINE} ${FOCUS}`}
                                            style={{ minHeight: 50, touchAction: "manipulation" }}>
                                        {en ? "Close" : "閉じる"}
                                    </button>
                                )}
                            </div>
                        )}
                        {photoOnly ? (
                            // **戻る道を必ず出す。** 畳んだまま出られないと、投稿もやめることもできなくなる
                            <div className="flex-none px-4 pt-2 pb-[max(16px,env(safe-area-inset-bottom,0px))] lg:pb-0 flex justify-center">
                                <button autoFocus type="button" onClick={() => setPhotoOnly(false)}
                                        className={`w-full lg:w-auto lg:min-w-[240px] hover:bg-white/5 transition-colors ${BTN_LINE} ${FOCUS}`}
                                        style={{ touchAction: "manipulation" }}>
                                    {en ? "Back to editing" : "編集に戻る"}
                                </button>
                            </div>
                        ) : !posting && (
                            <div className="flex-none flex items-center gap-2 max-[359px]:gap-0 min-h-[44px] pl-4 pr-1 lg:px-0 lg:mt-1 lg:justify-center">
                                {/* **誰に届くかは、どの道具でも言う。** PC は右の列の「公開設定」の下 */}
                                {!wide && audienceLine("flex-1")}
                                <button ref={eyeRef} type="button" onClick={() => setPhotoOnly(true)}
                                        className={`flex-none inline-flex items-center justify-center gap-1.5 min-h-[44px] min-w-[44px] text-sm text-white lg:text-text-2 hover:text-white rounded ${FOCUS}`}
                                        style={{ touchAction: "manipulation" }}
                                        aria-label={en ? "Show photo only" : "写真だけ見る"}>
                                    <EyeIcon aria-hidden="true" style={{ width: wide ? 16 : 20, height: wide ? 16 : 20 }} />
                                    {wide && (en ? "Show photo only" : "写真だけ見る")}
                                </button>
                            </div>
                        )}
                    </div>

                    {posting ? (
                        <p role="status" className="flex-none m-0 px-4 pt-4 pb-10 lg:border-l lg:border-line lg:px-6 text-center text-sm text-text-2">
                            {en ? "Posting your story. Keep this screen open." : "投稿しています。この画面を開いたままにしてください。"}
                        </p>
                    ) : !photoOnly && (
                    <div data-testid="story-draft-tools" className="flex-[0_1_auto] min-h-0 overflow-y-auto overscroll-contain px-4 pb-[max(16px,env(safe-area-inset-bottom,0px))] lg:border-l lg:border-line lg:px-6 lg:pt-6 lg:pb-6 flex flex-col">
                        {/* 道具の並び。1度に1つだけ開く。動画に撮影地は無い（GPS は `toUploadSafeVideo` が落とし、
                            サーバーも受けない）。PC は公開設定をいつも下に出すので、道具には入れない */}
                        <div role="tablist" aria-label={en ? "Story tools" : "編集ツール"} className="flex-none flex gap-1">
                            {STORY_TOOLS
                                .filter((t) => (t.key !== "location" || !isVideoDraft) && (t.key !== "settings" || !wide))
                                .map(({ key, Icon, ja, en: enLabel }) => (
                                <button
                                    key={key}
                                    id={`story-tool-${key}`}
                                    type="button"
                                    role="tab"
                                    aria-selected={activeTool === key}
                                    onClick={() => pickTool(key)}
                                    className={`flex-1 min-w-0 min-h-[66px] flex flex-col items-center gap-1.5 rounded-field ${FOCUS}`}
                                    style={{ touchAction: "manipulation" }}
                                >
                                    <span aria-hidden="true" className={`w-[44px] h-[44px] rounded-full flex items-center justify-center transition-colors ${activeTool === key ? "bg-accent text-ink" : "bg-chip text-chip-text"}`}>
                                        <Icon className="w-5 h-5" />
                                    </span>
                                    <span className={`text-xs max-w-full truncate ${activeTool === key ? "text-accent font-semibold" : "text-text-2"}`}>
                                        {en ? enLabel : ja}
                                    </span>
                                </button>
                            ))}
                        </div>
                        <div role="tabpanel" aria-labelledby={`story-tool-${activeTool}`} className="flex-none pt-3 lg:pb-6">
                            {activeTool === "text" && textPanel()}
                            {activeTool === "sticker" && stickerPanel()}
                            {activeTool === "location" && locationPanel()}
                            {activeTool === "song" && songPanel()}
                            {activeTool === "settings" && settingsRows()}
                        </div>
                        {wide && (
                            <div className="flex-none mt-auto pt-5 border-t border-line">
                                <h3 className="m-0 text-base font-semibold text-white">{en ? "Sharing" : "公開設定"}</h3>
                                <div className="mt-1 mb-2">{audienceLine("")}</div>
                                {settingsRows()}
                            </div>
                        )}
                    </div>
                    )}
                    </div>
                </div>
            )}

            {viewerGroup !== null && groups[viewerGroup] && (
                <StoryViewer
                    groups={groups}
                    initialGroupIndex={viewerGroup}
                    locale={locale}
                    ownUserId={userId}
                    isAuthenticated={isAuthenticated}
                    onSeen={handleSeen}
                    onDelete={handleDeleteStory}
                    onBlocked={() => { blockedWhileViewingRef.current = true; }}
                    // **閉じてから取り直す。** 開いている間に `groups` を
                    // 差し替えると添字がずれ、見ている最中に別の人の
                    // ストーリーへ飛ぶ（消えるのは自分ではなく相手の束）
                    onClose={() => {
                        setViewerGroup(null);
                        if (blockedWhileViewingRef.current) {
                            blockedWhileViewingRef.current = false;
                            void loadStories();
                        }
                    }}
                />
            )}
        </div>
    );
}
