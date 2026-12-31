"use client";

import { usablePhotoRows } from "../../../lib/utils/apiRows";
import { dedupeCameraName } from "../../../lib/utils/cameraName";
import React, { useState, useEffect, useCallback, useRef, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { useAuth } from "../../auth/context";
import { useLocale } from "../../i18n/context";
import { useToast } from "../../../lib/hooks/useToast";
import { CalendarIcon, ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon, ClockIcon, EyeIcon, LockClosedIcon, MapPinIcon, PhotoIcon, TrashIcon } from "@heroicons/react/24/outline";
import type { Photo } from "@/lib/data/photos";
import { sourceStoryIdOf, findOwnStory, type Story } from "@/lib/stories";
import StoryViewer from "../../components/stories/StoryViewer";
import { log } from "../../../lib/utils/log";
import { isDaily, photoHref } from "../../../lib/utils/photoKind";
import { ROUTES } from "../../../lib/routes";
import { toastWithStaticPage } from "../../../lib/utils/staticPage";
import { sessionErrorMessage } from "../../../lib/utils/api";
import CropFramePicker, { type FocalPoint } from "../../components/CropFramePicker";
import { dropCachedPhoto } from "../../../lib/utils/photoCache";
import { toDateInputValue, mergeDate, todayForDateInput, PHOTO_DATE_MIN } from "../../../lib/utils/dateInput";
import { formatStoredDateTime } from "../../../lib/utils/photoDate";
import { changedFields, keepEdited } from "../../../lib/utils/changedFields";
import { useMemberGate } from "../../../lib/hooks/useMemberGate";
import { useSignedOutNotice } from "../../../lib/hooks/useSignedOutNotice";
import MemberOnlyNotice from "../../components/MemberOnlyNotice";
import { toastDeleteFailed } from "../../../lib/utils/deleteFailedToast";
import LeaveUnsavedSheet from "../../components/LeaveUnsavedSheet";
import DeleteConfirmModal from "../../components/DeleteConfirmModal";
import { useUnsavedWork } from "../../../lib/utils/unsavedWork";
import { collectOwnValues, splitTags, type OwnValues } from "../../../lib/utils/ownValues";
import { presignAndPut } from "../../../lib/utils/uploadToS3";
import { toUploadSafeFile } from "../../../lib/utils/image";
import { unstrippableMessage } from "../../../lib/utils/uploadRejection";
import { extractExifFromFile, extractCameraExif } from "../../../lib/utils/exif";
import { publicImageUrl } from "@/lib/utils/seo";
import { BTN_LINE, INLINE_BTN, INLINE_BTN_STYLE, INLINE_LINE } from "../../components/buttonStyles";
import { BACK_BTN, CARD, FOCUS_RING, PHOTO_SIDE, POST_GRID, POST_H1, STICKY_ROW, WHITE_BTN, WHITE_BTN_WIDE } from "../../components/postShape";
import { PAGE_BOX } from "../../components/spotListShape";
import SectionHead from "../../components/SectionHead";
import SendError from "../../components/SendError";
import { FIELD_LABEL_CLASS } from "../../components/accountFormStyles";
import { CategoryField, FieldHead, FoldRow, TagField, PostField, POST_AREA_CLASS, POST_FIELD_CLASS, POST_FIELD_STYLE, HELP_CLASS } from "../../components/PostFields";
import { useIsWide } from "../../../lib/hooks/useIsWide";
import { readAudience, type Audience } from "../../../lib/utils/audience";
import { TAGS_MAX, TAG_LEN_MAX, descToText, describeOverLimit, isEnglishOnly, mergeLocalizedDescription, mergeLocalizedTitle, titleToText } from "./fields";
import { CannotOpen, EditBones, EnglishOnlyNote } from "./parts";

// サーバーの上限と同じ数字（説明とタグは送る形で上限が変わるので、欄には入れず `describeOverLimit` が告げる）
const TITLE_MAX = 200;
const LOCATION_MAX = 200;
const CATEGORY_MAX = 100;

function EditContent() {
    const { isAuthenticated, isAdminUser, isGeneralUser, loading, userId } = useAuth();
    const router = useRouter();
    const searchParams = useSearchParams();
    const { locale } = useLocale();
    const { showToast } = useToast();
    const isJa = locale === "ja";

    const photoId = searchParams.get("id");

    /**
     * 取得の effect が **`showToast` の同一性に依存しないようにする。**
     *
     * deps に入れたまま effect の中で「毎回新しいオブジェクト」を state に入れると、
     * **再描画 → deps が変わる → 再取得 → …** で回り続ける
     * （入力候補の `collectOwnValues` を足したときに実際に踏んだ）
     */
    const showToastRef = useRef(showToast);
    showToastRef.current = showToast;

    const [photo, setPhoto] = useState<Photo | null>(null);
    /**
     * この写真を作った元のストーリー（2026-11-11 判断・owner「関係を明確にして」）。
     * `id` だけ在ってストーリーが無い（消えた）ときは札を文字だけにし、消す確認も今までどおり
     */
    const [sourceStory, setSourceStory] = useState<{ id: string; story: Story | null } | null>(null);
    const [sourceOpen, setSourceOpen] = useState(false);
    const [loadingPhoto, setLoadingPhoto] = useState(true);
    // 読み込みに失敗したか。「無い」とは次にする事が違うので分けて持つ
    const [loadFailed, setLoadFailed] = useState(false);
    const [reloads, setReloads] = useState(0);
    // 写真そのものが取れなかった（削除済み・403）。枠ごと消さないための印
    const [imageError, setImageError] = useState(false);
    const [replacing, setReplacing] = useState(false);
    // **入るたびに下ろす。** 「止める印」を足したら「入るたびに下ろす」も
    // 一緒に書く（台帳の型0の派生。`StoryViewer` の `mediaError` が手本）。
    // この画面はクエリ（`?id=`）だけが変わる遷移でも作り直されないので、
    // 下ろさないと**次に開いた正常な写真が「読み込めません」に固定**される。
    // 一時的な失敗（電波の瞬断・機内モード）から回線が戻っても同じ。
    // 見るのは実際に出す src——保存で写真が差し替わる経路にも効く
    const shownSrc = photo?.thumbSrc || photo?.src;
    useEffect(() => { setImageError(false); }, [shownSrc]);
    // 読み込んだ元データ。編集欄に出していない項目（英語のタイトル・説明、
    // 撮影日の時刻）を保存時に失わないために持っておく。
    const [original, setOriginal] = useState<Photo | null>(null);
    const [saving, setSaving] = useState(false);
    /** 保存できなかった理由。押したボタンのすぐ下に出し、次に押すまで残す */
    const [saveFailed, setSaveFailed] = useState<{ message: string; note: string } | null>(null);
    // 自分がこれまでに使った撮影地・カテゴリ・タグ（入力候補）
    const [ownValues, setOwnValues] = useState<OwnValues>({ locations: [], categories: [] });
    // 削除は取り消せないので、確認を1枚挟む（ストーリー削除と同じ形）
    const [confirmDelete, setConfirmDelete] = useState(false);
    const [deleting, setDeleting] = useState(false);

    const [title, setTitle] = useState("");
    const [description, setDescription] = useState("");
    const [location, setLocation] = useState("");
    /**
     * **地図に出す位置。撮影者本人が選ぶ**（地名の自由入力から機械では決められない）。候補を出して選んでもらう。
     * 精度は約1km に丸めたまま（サーバー側で丸める）
     */
    const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
    /** 一覧（正方形）での切り抜き位置。**`null` は「中央」**（属性を持たない） */
    const [focalPoint, setFocalPoint] = useState<FocalPoint | null>(null);
    /**
     * **本人がこの画面で位置を触ったか。** 触ったなら、値が保存済みと同じでも送る——機械が当てた座標と
     * 同じ候補を本人が選んだとき、サーバーが「おおよそ」の印を落とせるように
     */
    const [coordsTouched, setCoordsTouched] = useState(false);
    /**
     * 「この写真を見て撮影」の元の写真の ID（`api-user/src/inspired.ts`）。
     * 付けるのは投稿のとき（写真の詳細の「この写真を見て撮りに行く」→ 投稿画面・アプリの投稿画面）。
     * **編集では外すだけ**できる（付け替えはしない）。null が「付いていない」
     */
    const [inspiredBy, setInspiredBy] = useState<string | null>(null);
    const [placeResults, setPlaceResults] = useState<{ label: string; lat: number; lng: number }[] | null>(null);
    const [placeSearching, setPlaceSearching] = useState(false);
    const [category, setCategory] = useState("");
    const [date, setDate] = useState("");
    const [tagsInput, setTagsInput] = useState("");
    /**
     * `dirty`（下で計算する）を、待ったあとの処理から読むための写し。
     * **依存に `dirty` を入れない**——入れると打鍵のたびに作り直しになる
     */
    const dirtyRef = useRef(false);
    /** 欄を最後に合わせた写真（`original` と同じもの。待ったあとの処理から読む） */
    const openedRef = useRef<Photo | null>(null);

    /**
     * 読んだ写真を画面に入れる。**打ちかけの欄は上書きしない。**
     *
     * 取り直しは、開いたときのほかに2回ある。**別のタブでログインし直した瞬間**と、
     * **直している途中で写真を差し替えたあと**。どちらも打ちかけをサーバーの値で塗り潰すと、
     * 案内どおりに動いた人の文章を消すことになる。
     * `original` は比較先なので**常に**入れ替え、触っていない欄は新しい値に合わせる
     * （`keepEdited`。撮影日は差し替えで変わる）。別の写真に移ったときは丸ごと入れる
     */
    const applyLoaded = useCallback((found: Photo) => {
        const opened = openedRef.current?.id === found.id ? openedRef.current : null;
        const next = <T,>(read: (p: Photo) => T) => (current: T): T =>
            opened ? keepEdited(current, read(opened), read(found)) : read(found);
        openedRef.current = found;
        setPhoto(found);
        setOriginal(found);
        setTitle(next((p) => titleToText(p.title)));
        setDescription(next((p) => descToText(p.description)));
        setLocation(next((p) => p.location ?? ""));
        setCoords(next<{ lat: number; lng: number } | null>((p) => p.coords ?? null));
        setFocalPoint(next<FocalPoint | null>((p) => p.focalPoint ?? null));
        setInspiredBy(next<string | null>((p) => p.inspiredBy ?? null));
        setCategory(next((p) => p.category ?? ""));
        // <input type="date"> は YYYY-MM-DD しか受け付けない。
        // 保存値は ISO 文字列なので、そのまま入れると空欄になる。
        setDate(next((p) => toDateInputValue(p.date)));
        setTagsInput(next((p) => (Array.isArray(p.tags) ? p.tags.join(", ") : "")));
        if (!opened) setCoordsTouched(false);
    }, []);

    // 対象写真の取得: 公開 /photos/{id} は下書きを404にするため、認証済み /user/photos から探す
    useEffect(() => {
        // ?id が無いまま開かれたら、待っても何も来ない。
        // 以前はここで return するだけだったので loadingPhoto が true のまま
        // スピナーが永久に回り、戻る導線も出なかった。
        if (!photoId) { setLoadingPhoto(false); return; }
        if (!isAuthenticated || (!isAdminUser && !isGeneralUser)) return;
        // 中断ガード。取得は非同期なので、遅い回線で下書き A を開いて戻り B を
        // 開くと、A の応答が後から届く。無かった頃はフォームが A の内容で埋まり、
        // save() は現在の photoId（= B）を送るので、**B の写真に A のタイトル・
        // 説明・タグ・撮影日が上書き保存された**。
        let aborted = false;
        // 読めなかったとき。もう開いている写真の取り直しなら、欄はそのまま出しておく
        const fail = () => {
            setLoadFailed(true);
            if (openedRef.current?.id === photoId) showToastRef.current(isJa ? "写真を読み込めませんでした" : "Couldn't load the photo", "error");
        };
        const load = async () => {
            setLoadingPhoto(true);
            setLoadFailed(false);
            try {
                const { userFetch } = await import("../../../lib/utils/api");
                const res = await userFetch("/user/photos?kind=all");
                if (res.ok) {
                    const all = await res.json() as Photo[];
                    if (aborted) return;
                    // **配列だと確かめてから使う。** `collectOwnValues` は
                    // `for...of` で回すので、`{}` が返ると投げる（ガードの
                    // 手前で呼んでいた）。読めない行も落とす——1件の巻き添えで
                    // 編集画面が開かなくなるのを防ぐ。
                    const rows = usablePhotoRows<Photo>(all, "GET /user/photos");
                    if (!rows) {
                        // **「配列でない」から「写真が無い」は言えない。** 取得の失敗は失敗として出す
                        fail();
                        return;
                    }
                    // 同じ取得から入力候補も作る（追加の往復はしない）。
                    // 候補が無いせいで同じ場所が別々の名前に散っていた。
                    setOwnValues(collectOwnValues(rows));
                    const found = rows.find((p) => p.id === photoId) ?? null;
                    if (found) applyLoaded(found);
                    // 送り返さず、この場で「見つかりませんでした」と次の一手を出す
                    else { openedRef.current = null; setPhoto(null); }
                } else {
                    if (aborted) return;
                    fail();
                }
            } catch (e) {
                if (aborted) return;
                log.error("edit load error:", e);
                fail();
            } finally {
                if (!aborted) setLoadingPhoto(false);
            }
        };
        void load();
        return () => { aborted = true; };
    }, [photoId, isAuthenticated, isAdminUser, isGeneralUser, isJa, applyLoaded, reloads]);

    /**
     * 写真を消す。**これまで一般ユーザーには消す手段が無かった**——
     * できるのは非公開にすることだけで、S3 の実体（GPS 入りの原本を含む）は
     * 残っていた。サーバー側は DELETE /photos/{id}（api-user）。
     */
    const handleDelete = useCallback(async (withStory?: "1" | "0") => {
        if (!photoId) return;
        setDeleting(true);
        try {
            const { userFetch, readApiError } = await import("../../../lib/utils/api");
            // 元のストーリーがあるときは「一緒に消す（1）」「写真だけ（0）」を必ず送る（2026-11-11）
            const q = withStory ? `?withStory=${withStory}` : "";
            const res = await userFetch(`/photos/${encodeURIComponent(photoId)}${q}`, { method: "DELETE" });
            if (!res.ok) {
                // サーバーは理由を返す（「画像の削除を完了できませんでした」など）。
                // 押し直せば続きから消えるので、そう読める文言のまま出す。
                toastDeleteFailed(showToast, !isJa, await readApiError(res, ""));
                return;
            }
            toastWithStaticPage(showToast,
                isJa ? "写真を削除しました" : "Photo deleted",
                await res.json().catch(() => null), isJa);
            // 消した写真の編集画面は履歴に残さない（戻ると「見つかりませんでした」に着く）。
            // **公開中だった写真は自分のプロフィールへ**（2026-12-21）。下書き一覧には公開写真が
            // 出ないので、消した人が関係のない（たいてい空の）一覧に着いていた
            const profileId = original?.userId || userId;
            router.replace(original?.published !== false && profileId ? ROUTES.USER_PROFILE(profileId) : ROUTES.DRAFTS);
        } catch (e) {
            // **保存と同じ見分けを通す。** ここだけ裸の catch で、押し直しても
            // 直らない失敗（セッション切れ・通信できない）を「通信に失敗
            // しました」に塗り潰していた。未ログインのまま画面に留めるように
            // したぶん、削除ボタンは素直に押せる位置にある
            toastDeleteFailed(showToast, !isJa, sessionErrorMessage(e));
        } finally {
            setDeleting(false);
            // **失敗しても閉じない。** サーバーは「押し直せば続きから消える」と
            // 読める理由を返すのに、閉じてしまうとトーストが数秒で消えたあと
            // 最初からやり直すことになる。閉じるのは成功したときだけ
            // （成功時はこの行に来る前に遷移している）。
        }
    }, [photoId, original, userId, isJa, showToast, router]);

    /**
     * 保存で送る値と、開いた時点の値。**保存と「未保存か」の判定で同じものを使う**。
     * **実際に変えた項目だけ送る**——全部送ると、2タブで開いたとき先の編集が黙って消える。
     * published はボタンの選択そのものなので常に送る
     */
    const buildFields = useCallback(() => {
        const tags = splitTags(tagsInput);
        const nextDescription = mergeLocalizedDescription(original?.description, description);
        const nextFields: Record<string, unknown> = {
            // 英語側が入っていれば残したまま日本語だけ差し替える
            title: mergeLocalizedTitle(original?.title, title),
            description: nextDescription,
            location,
            category,
            // 日付だけを編集させているので、元の時刻を保つ
            date: mergeDate(original?.date, date),
            tags,
            coords,
            focalPoint,
            // 外したときだけ null が差分として送られる（サーバーは REMOVE する）
            inspiredBy,
        };
        // **比較先も同じ道を通す。** 相手は「保存されている姿」ではなく「触らなかったらこの画面が送る姿」。
        // 直接比べると、`{ja:[…], en:[]}` で保存されている写真が毎回「変わった」になる
        const originalFields: Record<string, unknown> = {
            title: mergeLocalizedTitle(original?.title, titleToText(original?.title)),
            description: mergeLocalizedDescription(original?.description, descToText(original?.description)),
            location: original?.location ?? "",
            category: original?.category ?? "",
            date: original?.date ?? "",
            tags: Array.isArray(original?.tags) ? original.tags : [],
            coords: original?.coords ?? null,
            focalPoint: original?.focalPoint ?? null,
            inspiredBy: original?.inspiredBy ?? null,
        };
        return { tags, nextDescription, nextFields, originalFields };
    }, [original, title, description, location, category, date, tagsInput, coords, focalPoint, inspiredBy]);

    /** 保存していない変更があるか。座標は**触ったなら値が同じでも**未保存に数える（保存の有無で結果が変わる） */
    const dirty = React.useMemo(() => {
        if (!original) return false;
        if (coordsTouched) return true;
        // **日付だけは「欄に出した値と、いま欄にある値」で見る**——保存の側の `mergeDate` は捏造の UTC 0時を
        // わざと移行するので、移行が要る行は開いた瞬間から「変わった」になる
        if (date !== toDateInputValue(original.date)) return true;
        const { nextFields, originalFields } = buildFields();
        const changed = changedFields(nextFields, originalFields);
        delete changed.date;
        return Object.keys(changed).length > 0;
    }, [original, coordsTouched, date, buildFields]);
    useEffect(() => { dirtyRef.current = dirty; }, [dirty]);
    // 下のタブの「投稿」からストーリーを選ぶと画面が移るので、書きかけがあることを知らせる
    useUnsavedWork(dirty ? "edits" : null);

    // 元のストーリーを探す（いま出ている → 自分用に残した棚）。見つからなければ札は文字だけ
    const sourceId = sourceStoryIdOf(photo);
    useEffect(() => {
        if (!sourceId) { setSourceStory(null); return; }
        let alive = true;
        setSourceStory({ id: sourceId, story: null });
        void findOwnStory(sourceId).then((story) => { if (alive) setSourceStory({ id: sourceId, story }); });
        return () => { alive = false; };
    }, [sourceId]);


    // 認証ゲート（一般ユーザー or 管理者）。upload ページと同じ方針。
    // **打ちかけがあるときは送り返させない**——`router.replace` は画面を
    // 作り直すので、上の未保存の確認を通らずに文章ごと消える。
    // 送り返さない代わりに、保存できないことを下で伝える
    const gate = useMemberGate(dirty);

    useSignedOutNotice(gate, dirty, locale);

    /**
     * **写真の差し替え。** 投稿し直すと URL・いいね・コメント・投稿日・アルバムが消えるので、実体だけ入れ替える。
     * **座標は送らない**（ピンが黙って動く）。サムネ・代表色・ぼかしも送らない（サーバーが消し、次のビルドが作り直す）
     */
    const replacePhoto = useCallback(async (file: File) => {
        if (!photoId || replacing) return;
        setReplacing(true);
        try {
            // **EXIF は「落とす前の元ファイル」から読む。** `toUploadSafeFile` は
            // 位置情報ごと APP1 を落とすので、順番を逆にすると何も読めない
            // ——この機能の目的そのものが不発になる
            const meta = await extractExifFromFile(file);
            const cameraExif = await extractCameraExif(file);

            // **上げる前に位置情報を落とす**（向きの情報だけ残す）。
            // ここを通さないと、差し替えが**位置情報を消す仕組みの抜け穴**になる
            let safe: File;
            try {
                safe = await toUploadSafeFile(file);
            } catch (e) {
                showToast(unstrippableMessage(e, isJa ? "ja" : "en"), "error");
                return;
            }

            const put = await presignAndPut(safe, {
                startFailed: isJa ? "アップロードを開始できませんでした。" : "Could not start the upload.",
                putFailed: isJa ? "写真をアップロードできませんでした。" : "Could not upload the photo.",
            });

            const { userFetch, readApiError } = await import("../../../lib/utils/api");
            const res = await userFetch(`/photos/${photoId}`, {
                method: "PUT",
                body: JSON.stringify({
                    replace: {
                        key: put.key,
                        publicUrl: put.publicUrl,
                        ...(Object.keys(cameraExif).length > 0 ? { exif: cameraExif } : {}),
                        ...(meta.dateTimeOriginal ? { date: meta.dateTimeOriginal } : {}),
                    },
                }),
            });
            if (!res.ok) {
                showToast(await readApiError(res, isJa ? "差し替えに失敗しました" : "Replace failed"), "error");
                return;
            }
            // **反映の遅れを黙らない。** 静的ページの写真は次のビルドまで
            // 古い URL を指したままで、その実体はもう消えている＝**割れて出る**
            toastWithStaticPage(
                showToast,
                isJa ? "写真を差し替えました" : "Photo replaced",
                await res.json().catch(() => null),
                isJa,
            );
            const before = openedRef.current;
            // **打ちかけがあれば、この頁に残る。** 写真の頁へ移ると、保存していない題や説明が
            // 何も聞かずに消える。写真だけ読み直して、保存は本人に任せる
            if (dirtyRef.current && before?.id === photoId) {
                const latest = await userFetch("/user/photos?kind=all")
                    .then(async (r) => (r.ok ? usablePhotoRows<Photo>(await r.json(), "GET /user/photos") : null))
                    .then((rows) => rows?.find((p) => p.id === photoId) ?? null)
                    .catch(() => null);
                // 一覧は索引から読むので、書いた直後は前の写真のままのことがある。
                // 読めなかったときと同じく、送ったものを手元で重ねて見せる。
                // 比べるのは `?` の前だけ（絞った写真の URL は、読むたびに署名が変わる）
                const fileOf = (src: string) => src.split("?")[0];
                applyLoaded(latest && fileOf(latest.src) !== fileOf(before.src) ? latest : {
                    ...before,
                    src: put.publicUrl,
                    thumbSrc: undefined,
                    ...(Object.keys(cameraExif).length > 0 ? { exif: cameraExif } : {}),
                    ...(meta.dateTimeOriginal ? { date: meta.dateTimeOriginal } : {}),
                });
                return;
            }
            // 差し替えた姿を見せる（撮影情報も入れ替わっている）
            router.push(photoHref(photo ?? { id: photoId }));
        } catch (e) {
            log.error("replace photo error:", e);
            const known = sessionErrorMessage(e);
            showToast(known ?? (isJa ? "差し替えに失敗しました" : "Replace failed"), "error");
        } finally {
            setReplacing(false);
        }
    }, [photoId, photo, replacing, applyLoaded, isJa, router, showToast]);

    const save = useCallback(async (published: boolean) => {
        if (!photoId) return;
        setSaving(true);
        setSaveFailed(null);
        const wasPublished = original?.published !== false;
        /** サーバーやログイン切れの理由が分かれば、それを先に言う。書いた物は残っている */
        const failed = (why?: string | null) => {
            const button = published
                ? (wasPublished ? (isJa ? "保存する" : "Save") : (isJa ? "公開する" : "Publish"))
                : wasPublished ? (isJa ? "非公開にする" : "Unpublish") : (isJa ? "下書きのまま保存する" : "Save as draft");
            setSaveFailed({
                message: why || (isJa ? "保存できませんでした" : "Couldn't save"),
                note: isJa ? `書いた内容は残っています。${why ? "" : `もう一度「${button}」を押してください。`}`
                    : `What you wrote is still here.${why ? "" : ` Press “${button}” again.`}`,
            });
        };
        try {
            const { userFetch, readApiError } = await import("../../../lib/utils/api");
            const { tags, nextDescription, nextFields, originalFields } = buildFields();
            const changed = changedFields(nextFields, originalFields);
            // **触ったなら、値が同じでも送る。** 差分だけに任せると、機械が
            // 当てた座標と同じ候補を本人が選んだときに何も送られず、
            // サーバーは「おおよそ」の印を落とす分岐に入らない
            // （画面は「保存しました」と出すのに、地図の扱いは変わらない）
            if (coordsTouched) changed.coords = coords;
            const body = { published, ...changed };

            // 黙って切られる前に告げる。**送る項目についてだけ言う**（触っていない説明について言うのは嘘になる）。保存は止めない
            const over = describeOverLimit(
                "tags" in changed ? tags : undefined,
                "description" in changed ? nextDescription : undefined,
                isJa,
            );
            if (over) showToast(over, "error");

            const res = await userFetch(`/photos/${photoId}`, {
                method: "PUT",
                body: JSON.stringify(body),
            });
            if (res.ok) {
                // **もともと下書きなら「非公開にしました」とは言わない**——
                // 公開したことが無い写真に「非公開に」は、何かを取り下げたように
                // 読める。公開中の写真を下げたときだけその文言
                const base = published
                    ? (isJa ? "保存しました" : "Saved")
                    : wasPublished
                        ? (isJa ? "非公開にしました" : "Unpublished")
                        : (isJa ? "下書きを保存しました" : "Draft saved");
                // サーバーが「静的ページはまだ残る」と言ってきたら、そう伝える
                // （`lib/utils/staticPage.ts`。本番はトークン未設定で毎回残る）。
                // **ここで動的 import しない**——保存が済んだあとに投げると、
                // チャンクを取れなかっただけで catch に落ち、「保存に失敗しました」＋
                // 遷移なしになる（実際は保存済み）
                toastWithStaticPage(showToast, base, await res.json().catch(() => null), isJa);
                // 公開したままの保存は写真ページへ戻す。下書き一覧へ落とすと、
                // 直したものを確かめられない（そこには公開写真が出ない）。
                router.push(published && photoId ? photoHref(original ?? { id: photoId }) : ROUTES.DRAFTS);
            } else {
                // readApiError に寄せる。自前で本文を読むと、API Gateway の
                // {"message":"Unauthorized"} を拾えない
                failed(await readApiError(res, ""));
            }
        } catch (e) {
            log.error("edit save error:", e);
            // **catch の中で動的 import しない。** その import 自体が失敗して
            // ここへ来た場合、もう一度失敗して**理由が1つも出ない**まま終わる
            // （`save` は `void save(...)` で呼ばれるので誰も拾わない）
            // こちらが組み立てた文言（セッション切れ・通信できない）は
            // そのまま出す。**2つ目が増えたときに書き足し忘れない**よう1か所へ
            failed(sessionErrorMessage(e));
        } finally {
            setSaving(false);
        }
    }, [photoId, buildFields, original, coords, coordsTouched, isJa, router, showToast]);

    /**
     * 地名から位置の候補を出す。**押したときだけ1回投げる**（Nominatim は打鍵ごとの検索を規約で禁じている）。
     * 利用者の IP を相手に渡さないよう、サーバー越しに叩く
     */
    const searchPlaces = useCallback(async () => {
        const q = location.trim();
        if (!q || placeSearching) return;
        setPlaceSearching(true);
        setPlaceResults(null);
        try {
            const { userFetch, readApiError } = await import("../../../lib/utils/api");
            const { usableRows } = await import("../../../lib/utils/apiRows");
            const res = await userFetch(`/geocode/search?q=${encodeURIComponent(q)}`);
            if (!res.ok) {
                showToast(await readApiError(res, isJa ? "位置を探せませんでした" : "Could not find the place"), "error");
                return;
            }
            const data = await res.json() as { results?: { label: string; lat: number; lng: number }[] };
            const rows = usableRows<{ label: string; lat: number; lng: number }>(data.results, "GET /geocode/search") ?? [];
            setPlaceResults(rows);
            if (rows.length === 0) {
                showToast(isJa
                    ? "その地名では見つかりませんでした。市区町村を足すと見つかることがあります。"
                    : "No place found. Adding the city or prefecture often helps.", "info");
            }
        } catch (e) {
            showToast(e instanceof Error && e.message ? e.message : (isJa ? "位置を探せませんでした" : "Could not find the place"), "error");
        } finally {
            setPlaceSearching(false);
        }
    }, [location, placeSearching, isJa, showToast]);

    /** PC の題の行（「保存する」を持つ）が画面から出たか。出たら低い1行を貼り付ける */
    const wide = useIsWide();
    /** スマホ: 切り出す範囲と「詳しい設定」は畳んでおく */
    const [cropOpen, setCropOpen] = useState(false);
    const [detailsOpen, setDetailsOpen] = useState(false);
    const [stuck, setStuck] = useState(false);
    const watchRef = useRef<IntersectionObserver | null>(null);
    const headRef = useCallback((el: HTMLDivElement | null) => {
        watchRef.current?.disconnect();
        if (!el || typeof IntersectionObserver === "undefined") { setStuck(false); return; }
        watchRef.current = new IntersectionObserver(([e]) => setStuck(!e.isIntersecting && e.boundingClientRect.top < 0));
        watchRef.current.observe(el);
    }, []);

    // 未保存のまま戻ろうとしたときの確認（`LeaveUnsavedSheet`）
    const [confirmLeave, setConfirmLeave] = useState(false);

    // 権限が無い人はログイン画面へ送り返さない（/login が押し返して往復する）
    if (gate === "no-group") return <MemberOnlyNotice kind="edit" locale={locale} />;
    const lang = isJa ? "ja" : "en";
    if (loading || loadingPhoto) return <EditBones locale={lang} />;
    // 欄が別の写真のままの間も出さない（`save` は今の URL の写真へ書くので、中身が入れ違う）
    if (!photo || photo.id !== photoId) {
        return <CannotOpen why={!photoId ? "unspecified" : loadFailed ? "failed" : "missing"} locale={lang}
                           mypageHref={userId ? ROUTES.USER_PROFILE(userId) : ROUTES.HOME}
                           onRetry={() => { setLoadingPhoto(true); setReloads((n) => n + 1); }} />;
    }

    const isDraft = photo.published === false;
    // 公開済みの写真は写真のページへ戻す。下書きの一覧には公開写真が出ないので、直した物を確かめられない
    const backHref = isDraft ? ROUTES.DRAFTS : photoHref(photo);
    /** 日常の写真は、ひとことと撮影日だけ（題、撮影地、カテゴリ、タグ、地図の位置は無い・2026-12-31 owner） */
    const daily = isDaily(photo);
    const heading = isDraft ? (isJa ? "下書きを編集" : "Edit draft") : (isJa ? "写真を編集" : "Edit photo");
    const ex = photo.exif ?? {};
    // 機材名は保存済みの値に二重のメーカー名が混じる（表示だけ直す）
    const exifSummary = [dedupeCameraName(ex.camera), ex.lens, formatStoredDateTime(ex.dateTimeOriginal, lang)]
        .filter(Boolean) as string[];
    const { nextDescription, nextFields, originalFields } = buildFields();
    // 触っていない説明は送らないので、長くても言わない（題だけ直した回に、消えると言わない）
    const descOver = "description" in changedFields(nextFields, originalFields) ? describeOverLimit(undefined, nextDescription, isJa) : null;
    const textBtn = `inline-flex items-center min-h-[44px] rounded text-text-2 hover:text-white transition-colors disabled:opacity-40 ${FOCUS_RING}`;

    const backLink = (
        <Link
            href={backHref}
            prefetch={false}
            onClick={(e) => {
                // 直した物を黙って捨てない。押す前に一度だけ聞く
                if (!dirty) return;
                e.preventDefault();
                setConfirmLeave(true);
            }}
            className={BACK_BTN}
            style={{ touchAction: "manipulation" }}
        >
            <ChevronLeftIcon aria-hidden="true" className="w-4 h-4" />
            {isDraft ? (isJa ? "下書きに戻る" : "Back to drafts") : (isJa ? "写真のページに戻る" : "Back to the photo")}
        </Link>
    );
    const saveButton = (big: boolean) => (
        <button type="button" onClick={() => void save(true)} disabled={saving} className={big ? WHITE_BTN_WIDE : WHITE_BTN}
                style={{ touchAction: "manipulation" }}>
            {saving ? (isJa ? "保存中…" : "Saving…") : isDraft ? (isJa ? "公開する" : "Publish") : (isJa ? "保存する" : "Save")}
        </button>
    );
    const saveError = saveFailed && <SendError message={saveFailed.message} note={saveFailed.note} testId="edit-save-error" className="py-3" />;
    /** 関係の札「ストーリーから作った写真 ›」。元のストーリーがまだあれば押すと開き、無ければ文字だけ */
    const storyLink = sourceStory && (sourceStory.story ? (
        <button type="button" onClick={() => setSourceOpen(true)}
                className={`inline-flex items-center gap-1.5 min-h-[44px] rounded text-sm font-semibold text-accent hover:text-accent-strong ${FOCUS_RING}`}
                style={{ touchAction: "manipulation" }}>
            <ClockIcon aria-hidden="true" className="w-4 h-4" />
            {isJa ? "ストーリーから作った写真" : "Made from a story"}
            <ChevronRightIcon aria-hidden="true" className="w-4 h-4" />
        </button>
    ) : (
        <p className="m-0 flex items-center gap-1.5 min-h-[44px] text-sm text-text-2">
            <ClockIcon aria-hidden="true" className="w-4 h-4" />
            {isJa ? "ストーリーから作った写真" : "Made from a story"}
        </p>
    ));

    // 原本ではなくサムネを掴ませる（位置は割合で持つので結果は同じ。原本は数MB）
    const photoSrc = photo.src && (photo.thumbSrc || photo.src);
    const onPhotoError = (el: HTMLImageElement) => { setImageError(true); void dropCachedPhoto(el.currentSrc || el.src); };
    const cropPicker = photoSrc && (
        <>
            {/* 写真に載せるのは白い枠だけ。字と操作は下に出す */}
            <div className="overflow-hidden rounded-xl">
                <CropFramePicker
                    key={shownSrc}
                    src={publicImageUrl(photoSrc)}
                    label={isJa ? "小さく切って出すときの範囲。白い枠を動かして決められます" : "The area kept when the photo is cropped small. Drag the white frame to choose it"}
                    focalPoint={focalPoint ?? undefined}
                    onChange={setFocalPoint}
                    onLoadError={onPhotoError}
                    // 取れなかったときに枠ごと消えないよう、高さを取っておく（どの写真を触っているかが分からなくなる）
                    fallback={
                        <div className="w-full h-40 flex flex-col items-center justify-center gap-2 bg-surface text-text-2">
                            <PhotoIcon aria-hidden="true" className="w-8 h-8 text-text-3" />
                            <p className="m-0 text-sm">{isJa ? "画像を読み込めません" : "Couldn't load image"}</p>
                        </div>
                    }
                />
            </div>
            {!imageError && (
                <div className="mt-2 flex items-center justify-between gap-4 min-h-[44px]">
                    <p className="m-0 text-xs leading-4 text-text-3">
                        {isJa ? <>小さく切って出すときは、白い枠の中が出ます。<br className="lg:hidden" />写真を動かして決められます。</>
                            : "When the photo is cropped small, what's inside the white frame is shown. Drag the photo to choose it."}
                    </p>
                    {/* 0.5 を入れず「持たない」に戻す（持たない写真と同じ形にしておく）。動かしていなければ出さない */}
                    {focalPoint && (
                        <button type="button" onClick={() => setFocalPoint(null)} className={`flex-none text-sm ${textBtn}`} style={{ touchAction: "manipulation" }}>
                            {isJa ? "中央に戻す" : "Reset to center"}
                        </button>
                    )}
                </div>
            )}
        </>
    );
    const exifBlock = exifSummary.length > 0 && (
        <div className="mt-2 text-xs leading-4 text-text-3">
            <p className="m-0 text-text-2">{isJa ? "撮影情報（自動）" : "Photo info (automatic)"}</p>
            {/* 項目の途中（「2026 / 年10月」）で折らない */}
            <p className="m-0 flex flex-wrap gap-x-3">{exifSummary.map((v) => <span key={v} className="min-w-0 break-words">{v}</span>)}</p>
        </div>
    );
    /* 消して投稿し直すと URL、いいね、コメント、投稿日、アルバムが全部消える。中身だけ入れ替える。
       入力欄は `sr-only` で置く（`display:none` だとキーボードだけで選べない） */
    const replaceBlock = (
        <div>
            <input
                id="replace-photo"
                type="file"
                accept="image/*"
                className="peer sr-only"
                disabled={replacing}
                onChange={(e) => {
                    const f = e.target.files?.[0];
                    // 値を空にしないと、同じファイルをもう一度選んだときに `change` が来ない
                    e.target.value = "";
                    if (f) void replacePhoto(f);
                }}
            />
            <label htmlFor="replace-photo"
                   className={`inline-flex items-center justify-center gap-2 ${BTN_LINE} transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-accent ${replacing ? "opacity-50 cursor-default" : "hover:bg-white/10 cursor-pointer"}`}
                   style={{ touchAction: "manipulation" }}>
                <PhotoIcon className="w-5 h-5" aria-hidden="true" />
                {replacing ? (isJa ? "差し替えています…" : "Replacing…") : (isJa ? "写真を差し替える" : "Replace photo")}
            </label>
            <p className={HELP_CLASS}>
                {isJa
                    ? `${daily ? "ひとこと" : "題、説明"}、いいね、コメントはそのまま残ります。撮影情報と撮影日は新しい写真から読み直します。位置情報は、送る前に端末で取り除きます。`
                    : `The ${daily ? "caption" : "title, description"}, likes and comments stay. Photo info and the date are re-read from the new photo. Location data is removed on your device before upload.`}
            </p>
        </div>
    );
    const photoBlock = photoSrc && (wide ? (
        <div>{cropPicker}{exifBlock}<div className="mt-4">{replaceBlock}</div></div>
    ) : (
        <div className="px-4 sm:px-6">
            <div className="flex items-center gap-3.5">
                {/* 切り出しの結果がそのまま見える（枠を動かすと、ここも動く） */}
                <div data-testid="edit-thumb" className="flex-none flex h-[140px] w-[112px] items-center justify-center overflow-hidden rounded-field bg-surface-2">
                    {imageError ? <PhotoIcon aria-hidden="true" className="w-8 h-8 text-text-3" /> : (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={publicImageUrl(photoSrc)} alt="" className="h-full w-full object-cover" onError={(e) => onPhotoError(e.currentTarget)}
                             style={focalPoint ? { objectPosition: `${focalPoint.x * 100}% ${focalPoint.y * 100}%` } : undefined} />
                    )}
                </div>
                <div className="min-w-0 flex-1">{replaceBlock}</div>
            </div>
            {imageError ? <p className="m-0 mt-2 text-sm text-text-2">{isJa ? "画像を読み込めません" : "Couldn't load image"}</p> : (
                <button type="button" onClick={() => setCropOpen((v) => !v)} aria-expanded={cropOpen}
                        className={`mt-1 inline-flex items-center gap-1 min-h-[44px] rounded text-sm text-text-2 hover:text-white transition-colors ${FOCUS_RING}`}
                        style={{ touchAction: "manipulation" }}>
                    {isJa ? "切り出す範囲を決める" : "Choose the cropped area"}
                    <ChevronDownIcon aria-hidden="true" className={`w-4 h-4 transition-transform motion-reduce:transition-none ${cropOpen ? "rotate-180" : ""}`} />
                </button>
            )}
            {cropOpen && !imageError && cropPicker}
            {exifBlock}
        </div>
    ));

    const titleField = !daily && (
        <PostField id="edit-title" label={isJa ? "題" : "Title"} count={title.length} max={TITLE_MAX}>
            {isEnglishOnly(photo.title, true) && (
                <EnglishOnlyNote>{isJa
                    ? "この写真は英語の題しか持っていません。この欄の文字はそのまま日本語の題として保存されます。"
                    : "This photo only has an English title. What you see here will be saved as the Japanese title."}</EnglishOnlyNote>
            )}
            <input id="edit-title" type="text" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={TITLE_MAX}
                   placeholder={isJa ? "例: 高屋神社の雲海" : "e.g. Sea of clouds at Takaya"}
                   className={POST_FIELD_CLASS} style={POST_FIELD_STYLE} />
        </PostField>
    );
    const descriptionField = (
        <PostField id="edit-description" label={daily ? (isJa ? "ひとこと" : "Caption") : isJa ? "説明" : "Description"} error={descOver}
                   help={isJa ? "改行すると段落になります。" : "A line break starts a new paragraph."}>
            {isEnglishOnly(photo.description) && (
                <EnglishOnlyNote>{isJa
                    ? "この写真は英語の説明しか持っていません。この欄の文字はそのまま日本語の説明として保存されます。"
                    : "This photo only has an English description. What you see here will be saved as the Japanese description."}</EnglishOnlyNote>
            )}
            <textarea id="edit-description" placeholder={daily ? undefined : isJa ? "どんな写真ですか" : "What is this photo about?"} value={description} onChange={(e) => setDescription(e.target.value)} rows={4}
                      aria-invalid={descOver ? true : undefined}
                      aria-describedby={descOver ? "edit-description-error" : "edit-description-help"}
                      className={POST_AREA_CLASS.replace("resize-none", "resize-y block")} style={POST_FIELD_STYLE} />
        </PostField>
    );
    const placeField = !daily && (
        <PostField id="edit-location" label={isJa ? "撮影地" : "Place"}>
            <div className={ICON_FIELD}>
                <MapPinIcon aria-hidden="true" className="flex-none w-5 h-5 text-text-3" />
                <input id="edit-location" type="text" value={location}
                       // 地名を変えたら候補を捨てる（「福岡」の候補を、「京都」に直したあとに押せてしまう）
                       onChange={(e) => { setLocation(e.target.value); setPlaceResults(null); }}
                       maxLength={LOCATION_MAX} list="own-locations" className={ICON_FIELD_INPUT} style={POST_FIELD_STYLE} />
            </div>
            {/* 前に使った値を候補に出す（選ばずに自由入力もできる） */}
            <datalist id="own-locations">{ownValues.locations.map((v) => <option key={v} value={v} />)}</datalist>
        </PostField>
    );
    const dateField = (
        <PostField id="edit-date" label={isJa ? "撮影日" : "Date taken"}>
            <div className={ICON_FIELD}>
                <CalendarIcon aria-hidden="true" className="flex-none w-5 h-5 text-text-3" />
                {/* カレンダーの選択肢を絞るだけ（打てば範囲外も入る）。断るのはサーバー（`dateWasRejected`） */}
                <input id="edit-date" type="date" min={PHOTO_DATE_MIN} max={todayForDateInput()} value={date}
                       onChange={(e) => setDate(e.target.value)} className={ICON_FIELD_INPUT} style={POST_FIELD_STYLE} />
            </div>
        </PostField>
    );
    const wordsBlock = (
        <section aria-labelledby="edit-words" className={photo.src ? "mt-4 lg:mt-0" : undefined}>
            <FieldHead wide={wide} id="edit-words" eyebrow={isJa ? "写真のこと" : "About the photo"} title={daily ? (isJa ? "ひとことと撮影日" : "Caption and date") : isJa ? "題と説明" : "Title and description"} className="mb-4" />
            <div className="flex flex-col gap-4">
                {wide ? <>{titleField}{descriptionField}<div className="grid gap-4 grid-cols-2 [&>div]:min-w-0">{placeField}{dateField}</div></>
                    : <>{placeField}{titleField}{descriptionField}{dateField}</>}
            </div>
        </section>
    );

    const categoryField = <CategoryField id="edit-category" value={category} onChange={setCategory} own={ownValues.categories} maxLength={CATEGORY_MAX} locale={lang} />;
    const tagsBlock = (
        <section aria-labelledby="edit-find" className="mt-4 lg:mt-16">
            <FieldHead wide={wide} id="edit-find" eyebrow={isJa ? "見つけてもらう" : "Get found"} title={isJa ? "カテゴリとタグ" : "Category and tags"} className="mb-4" />
            <div className="flex flex-col gap-4 lg:gap-6">
                {wide ? categoryField : (
                    <div className="rounded-2xl bg-surface ring-1 ring-inset ring-line">
                        <FoldRow id="edit-details" label={isJa ? "詳しい設定" : "More settings"} value={category.trim() || (isJa ? "カテゴリなし" : "No category")}
                                 open={detailsOpen} onToggle={() => setDetailsOpen((v) => !v)}>
                            <div className="px-4 pb-4">{categoryField}</div>
                        </FoldRow>
                    </div>
                )}
                <TagField id="edit-tags" value={tagsInput} onChange={setTagsInput} max={TAGS_MAX} lenMax={TAG_LEN_MAX} locale={lang}
                          label={isJa ? "タグ" : "Tags"}
                          saved={original?.tags}
                          help={isJa ? <>カンマで区切ります。<br className="lg:hidden" />下の候補は押すと付き、もう一度押すと外れます。</> : "Separate with commas. Tap a suggestion to add it, and again to remove it."} />
            </div>
        </section>
    );

    const linksBlock = (
        <section aria-labelledby="edit-links" className="mt-10 lg:mt-16">
            <SectionHead id="edit-links" eyebrow={isJa ? "つながり" : "Connections"}
                         title={original?.inspiredBy ? (isJa ? "地図と元の写真" : "Map and original photo") : (isJa ? "地図" : "Map")} className="mb-4" />
            {/* 地名は自由入力なので、機械では「福岡」が福岡市か富山県の福岡町か決められない。候補を出して本人に選んでもらう */}
            <p className={FIELD_LABEL_CLASS} id="edit-map-position">{isJa ? "地図に出す位置" : "Location on the map"}</p>
            <div role="group" aria-labelledby="edit-map-position" className={`${CARD} pt-2 pb-4`}>
                <div data-testid="coords-state">
                    <div className="flex items-start gap-2">
                        <MapPinIcon aria-hidden="true" className={`flex-none w-5 h-5 mt-3 ${coords ? "text-accent" : "text-text-3"}`} />
                        <div className="flex-1 min-w-0 pt-[11px] pb-2">
                            <p className="m-0 text-[15px] leading-[22px] font-semibold">
                                {coords ? (isJa ? "設定済み" : "Set") : (isJa ? "未設定" : "Not set")}
                                {coords && <span className="ml-2 text-sm font-normal text-text-3 tabular-nums whitespace-nowrap">{coords.lat}, {coords.lng}</span>}
                            </p>
                            {!coords && <p className="m-0 text-xs leading-4 text-text-3">{isJa ? "地図には出ません。" : "Not shown on the map."}</p>}
                        </div>
                        {coords && (
                            <button type="button" onClick={() => { setCoords(null); setCoordsTouched(true); setPlaceResults(null); }}
                                    className={`flex-none text-sm ${textBtn}`} style={{ touchAction: "manipulation" }}>
                                {isJa ? "地図に出さない" : "Remove from map"}
                            </button>
                        )}
                    </div>
                    {/* 本人が触ったあとは「おおよそ」ではない（保存でサーバーが印を落とす） */}
                    {coords && photo.geoApprox && !coordsTouched && (
                        <p className="m-0 -mt-2 pl-7 text-xs leading-4 text-text-3">{isJa ? "地名から引いた、おおよその位置です。" : "Approximate, from the place name."}</p>
                    )}
                </div>
                <button type="button" onClick={() => void searchPlaces()} disabled={!location.trim() || placeSearching}
                        className={`mt-3 inline-flex items-center justify-center ${BTN_LINE} hover:bg-white/10 transition-colors disabled:opacity-40 ${FOCUS_RING}`}
                        style={{ touchAction: "manipulation" }}>
                    {placeSearching ? (isJa ? "探しています…" : "Searching…") : (isJa ? "撮影地の名前で候補を出す" : "Find from the place name")}
                </button>
                {placeResults && placeResults.length > 0 && (
                    <ul className="list-none m-0 mt-4 p-0 border-t border-line" aria-label={isJa ? "位置の候補" : "Place candidates"}>
                        {placeResults.map((r) => (
                            <li key={`${r.lat},${r.lng},${r.label}`} className="border-b border-line last:border-b-0">
                                <button
                                    type="button"
                                    onClick={() => {
                                        setCoords({ lat: r.lat, lng: r.lng });
                                        setCoordsTouched(true);
                                        setPlaceResults(null);
                                        showToast(isJa ? "位置を選びました（保存すると反映されます）" : "Location chosen (save to apply)", "success");
                                    }}
                                    className={`w-full flex items-center justify-between gap-4 min-h-[60px] py-2 text-left text-sm hover:text-accent-strong transition-colors ${FOCUS_RING}`}
                                    style={{ touchAction: "manipulation" }}
                                >
                                    <span className="min-w-0 break-words">{r.label}</span>
                                    <span className="flex-none font-semibold text-accent">{isJa ? "選ぶ" : "Choose"}</span>
                                </button>
                            </li>
                        ))}
                    </ul>
                )}
                <p className="m-0 mt-3 text-xs leading-4 text-text-3 [word-break:auto-phrase] [text-wrap:pretty]">
                    {isJa ? "位置は約1km の幅に丸めて保存します。街のあたりが分かる程度です。" : "Saved rounded to about 1 km. It shows the neighborhood, not the exact spot."}
                </p>
            </div>
            {/* 付けるのは投稿のとき。編集では外すだけなので、付いている写真にだけ出す */}
            {original?.inspiredBy && (
                <div className="mt-6">
                    <p className={FIELD_LABEL_CLASS} id="edit-inspired">{isJa ? "この写真を見て撮影" : "Inspired by"}</p>
                    <div role="group" aria-labelledby="edit-inspired" className={`${CARD} py-3 flex items-center gap-3`}>
                        <p className="m-0 flex-1 min-w-0 text-sm leading-[18px] text-text-2 [word-break:auto-phrase]" data-testid="inspired-state">
                            {inspiredBy
                                ? (isJa ? "元の写真が公開のあいだ、写真のページに出ます。" : "Shown on the photo page while the original photo is public.")
                                : (isJa ? "外します。保存すると反映されます。" : "Will be removed when you save.")}
                        </p>
                        <button type="button" onClick={() => setInspiredBy(inspiredBy ? null : (original.inspiredBy ?? null))}
                                className={`${INLINE_BTN} ${INLINE_LINE} flex-none`} style={{ ...INLINE_BTN_STYLE, minWidth: "72px", touchAction: "manipulation" }}>
                            {inspiredBy ? (isJa ? "外す" : "Remove") : (isJa ? "元に戻す" : "Undo")}
                        </button>
                    </div>
                </div>
            )}
        </section>
    );

    const StateIcon = isDraft ? LockClosedIcon : EyeIcon;
    const stateBlock = (
        <section aria-labelledby="edit-state" className="mt-10 lg:mt-16">
            <SectionHead id="edit-state" eyebrow={isJa ? "公開" : "Visibility"} title={isJa ? "公開の状態" : "Who can see it"} className="mb-4" />
            <div className={`${CARD} py-4 flex items-center gap-3`}>
                <StateIcon aria-hidden="true" className="flex-none w-5 h-5 text-accent" />
                <div className="flex-1 min-w-0" data-testid="edit-visibility">
                    <p className="m-0 text-[15px] leading-[22px] font-semibold">{isDraft ? (isJa ? "下書き" : "Draft") : (isJa ? "公開中" : "Public")}</p>
                    <p className="m-0 text-xs leading-4 text-text-3 [word-break:auto-phrase]">
                        {isDraft ? (isJa ? "あなただけに見えます。" : "Only you can see it.")
                            : whoSees(readAudience((photo as { audience?: unknown }).audience), daily)[lang]}
                    </p>
                </div>
                {/* 公開中の写真に「下書き保存」とは書かない。保存に見えるボタンで、黙って非公開になっていた */}
                <button type="button" onClick={() => void save(false)} disabled={saving}
                        className={`${INLINE_BTN} ${INLINE_LINE} flex-none`} style={{ ...INLINE_BTN_STYLE, touchAction: "manipulation" }}>
                    {isDraft ? (isJa ? "下書きのまま保存する" : "Save as draft") : (isJa ? "非公開にする" : "Unpublish")}
                </button>
            </div>
            {/* 取り消せない操作は、保存から離して頁のいちばん下に置く */}
            <div className="mt-6 pt-2 border-t border-line">
                <button type="button" onClick={() => setConfirmDelete(true)} disabled={saving || deleting}
                        className={`inline-flex items-center gap-2 min-h-[44px] rounded text-[15px] leading-5 font-semibold text-danger hover:brightness-125 transition disabled:opacity-40 ${FOCUS_RING}`}
                        style={{ touchAction: "manipulation" }}>
                    <TrashIcon aria-hidden="true" className="w-5 h-5" />
                    {isJa ? "この写真を削除する" : "Delete this photo"}
                </button>
            </div>
        </section>
    );

    return (
        <main className="min-h-screen bg-bg text-white pb-16" data-post-bar="">
            {/* 共通の上の帯は流し（globals の `data-post-bar`）、「保存する」の行だけを貼り付ける。
                PC は題の行が画面から出たら、低い1行に替わる */}
            {wide ? (
                <>
                    <div className={PAGE_BOX}>
                        <div className="flex items-center h-16">{backLink}</div>
                        <div ref={headRef} className="flex items-end justify-between gap-6 pb-6 border-b border-line">
                            <div className="min-w-0"><h1 className={POST_H1}>{heading}</h1>{storyLink}</div>
                            {saveButton(true)}
                        </div>
                        {!stuck && saveError}
                    </div>
                    {stuck && (
                        <div className={`${STICKY_ROW} fixed inset-x-0 border-b border-line`} data-testid="edit-stuck-bar">
                            <div className={`${PAGE_BOX} grid grid-cols-[1fr_auto_1fr] items-center gap-4 h-16`}>
                                <div className="flex">{backLink}</div>
                                <p aria-hidden="true" className="m-0 font-serif font-bold text-[17px] leading-6">{heading}</p>
                                <div className="flex justify-end [&>button]:min-w-[120px]">{saveButton(false)}</div>
                            </div>
                            {saveError && <div className={PAGE_BOX}>{saveError}</div>}
                        </div>
                    )}
                </>
            ) : (
                <>
                    <div className={`${STICKY_ROW} sticky border-b border-line`}>
                        <div className="flex items-center justify-between gap-3 h-14 pl-2 pr-4">{backLink}{saveButton(false)}</div>
                        {saveError && <div className="px-4 border-t border-line">{saveError}</div>}
                    </div>
                    <div className={`${PAGE_BOX} pt-5 ${storyLink ? "pb-3" : "pb-5"}`}><h1 className={POST_H1}>{heading}</h1>{storyLink}</div>
                </>
            )}

            <form onSubmit={(e) => { e.preventDefault(); void save(true); }} className={POST_GRID}>
                <div>{photoBlock}{wide && !daily && linksBlock}</div>
                <div className={PHOTO_SIDE}>{wordsBlock}{!daily && tagsBlock}{!wide && !daily && linksBlock}{stateBlock}</div>
            </form>

            {/* 既定は「編集を続ける」——直した内容が消える方に指が乗っていると、聞いた意味が無い */}
            <LeaveUnsavedSheet open={confirmLeave} locale={lang}
                               onLeave={() => { setConfirmLeave(false); router.push(backHref); }} onStay={() => setConfirmLeave(false)} />

            {sourceOpen && sourceStory?.story && userId && (
                <StoryViewer
                    groups={[{ userId, displayName: sourceStory.story.displayName ?? "", items: [sourceStory.story] }]}
                    initialGroupIndex={0}
                    locale={lang}
                    ownUserId={userId}
                    isAuthenticated
                    onSeen={() => undefined}
                    onClose={() => setSourceOpen(false)}
                />
            )}

            {/* 元のストーリーがもう無いなら「写真だけ」を送る（古い動きで残りを巻き込まない）。
                まだあるなら、既定の選び方は無し（どちらを押すかで決める・2026-11-11 判断） */}
            <DeleteConfirmModal
                photo={{ title }}
                isOpen={confirmDelete}
                locale={lang}
                deleting={deleting}
                onClose={() => setConfirmDelete(false)}
                onConfirm={() => void handleDelete(sourceStory ? "0" : undefined)}
                onConfirmWithStory={sourceStory?.story ? () => void handleDelete("1") : undefined}
            />
        </main>
    );
}

/** 公開中の写真を、だれが見られるか。検索の話は全体に公開のときだけ（絞った写真に「だれでも」はうそになる） */
const WHO_SEES: Record<Audience, { ja: string; en: string }> = {
    everyone: { ja: "だれでも見られます。検索にも出ます。", en: "Anyone can see it. It also appears in search." },
    followers: { ja: "フォロワーだけが見られます。", en: "Only your followers can see it." },
    closeFriends: { ja: "親しい友達だけが見られます。", en: "Only your close friends can see it." },
};
const whoSees = (audience: Audience, daily: boolean) => (daily && audience === "everyone"
    ? { ja: "だれでも見られます。検索には出ません。", en: "Anyone can see it. It stays out of search." } : WHO_SEES[audience]);
/** 頭に印の付く欄（撮影地、撮影日） */
const ICON_FIELD = "flex items-center gap-2 min-h-12 px-[14px] rounded-field bg-surface-2 border border-line-strong focus-within:border-white/30 transition-colors";
const ICON_FIELD_INPUT = "flex-1 min-w-0 h-11 bg-transparent text-white focus:outline-none";

export default function UserEditPage() {
    // 事前描画で焼かれるのはこの fallback。JS が走る前に見えるのはここなので、題と写真の形を持たせる
    return (
        <Suspense fallback={<EditBones />}>
            <EditContent />
        </Suspense>
    );
}
