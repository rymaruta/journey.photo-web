/**
 * **書く頁（写真の投稿、写真の編集）の形**（板 Upload_post、Mypage_edit）。
 * 主の操作は上の行に置き、送ると貼り付く。写真のある画面なので主のボタンは白
 */
export const FOCUS_RING = "focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent";
/** 題（スマホ 26/32、PC 32/38） */
export const POST_H1 = "m-0 font-serif font-bold text-white text-[26px] leading-8 lg:text-[32px] lg:leading-[38px]";
/** 上の行の左の「閉じる」「戻る」 */
export const BACK_BTN = `inline-flex items-center gap-1.5 min-h-[44px] px-2 lg:-ml-2 rounded-full text-[15px] leading-5 text-white hover:bg-white/10 transition-colors ${FOCUS_RING}`;
const WHITE = `flex-none inline-flex items-center justify-center rounded-full font-semibold bg-primary text-ink hover:brightness-110 active:scale-[0.98] transition disabled:opacity-40 disabled:cursor-not-allowed ${FOCUS_RING}`;
/** 主の操作（スマホの上の行、PC の貼り付いた行） */
export const WHITE_BTN = `${WHITE} min-h-[44px] px-5 text-[15px]`;
/** 主の操作（スマホの下の帯。幅いっぱい、高さ 50） */
export const WHITE_BTN_BAR = `${WHITE} w-full min-h-[50px] px-6 text-[16px]`;
/** 主の操作（PC の題の行） */
export const WHITE_BTN_WIDE = `${WHITE} min-h-[50px] min-w-[160px] px-6 text-[16px]`;
/** 貼り付く行。上の塗りは、ホーム画面から開いたときの時計のぶん */
export const STICKY_ROW = "top-[env(safe-area-inset-top,0px)] z-40 bg-bg before:absolute before:inset-x-0 before:bottom-full before:h-[env(safe-area-inset-top,0px)] before:bg-bg before:content-['']";
/** 左に写真、右に欄 480（スマホは1列） */
export const POST_GRID = "lg:mx-auto lg:mt-10 lg:grid lg:max-w-[1184px] lg:grid-cols-[minmax(0,1fr)_480px] lg:items-start lg:gap-16 lg:px-8";
/** 左の列の、写真より下の余白（PC は列の幅いっぱい） */
export const PHOTO_SIDE = "px-4 sm:px-6 lg:px-0";
export const CARD = "rounded-2xl bg-surface ring-1 ring-inset ring-line px-4";
