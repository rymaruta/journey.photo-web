"use client";

import React, { useEffect, useRef, useState } from "react";
import { CheckIcon, ExclamationTriangleIcon, PhotoIcon, XMarkIcon } from "@heroicons/react/24/outline";
import { ROUTES } from "../../lib/routes";
import { useLocale } from "../i18n/context";
import { BTN_FILL, BTN_LINE } from "../components/buttonStyles";
import { CHIP_HIT, CHIP_OFF, CHIP_ON, CHIP_ROW, CHIP_SIZE } from "../components/chipStyles";
import { CollectionCrumbs } from "../components/CollectionHead";
import SectionHead from "../components/SectionHead";
import { SPOT_H1, SPOT_MAIN } from "../components/spotListShape";
import { BASIC_COUNT, GUIDES, GuideLines, VARIANTS, type GuideId } from "./guides";

const HOME = [{ href: ROUTES.HOME, name: "ホーム", nameEn: "Home" }];
const FOCUS = "focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent";
const LINE = `${BTN_LINE} inline-flex items-center justify-center gap-2 transition hover:bg-white/5 active:scale-[0.98] ${FOCUS}`;
/** 写真を入れる前の見本の縦横の比 */
const SAMPLE_RATIO = 3 / 4;

type Photo = { url: string; ratio: number };

/**
 * 構図ガイド（2026-12-26 の板 Collections_composition）。写真は端末の中だけで使う。
 * スマホは 題 → 見本と道具 → 一覧。PC は左に題と一覧、右 400 に見本と道具
 */
export default function CompositionGuidePage() {
    const { locale } = useLocale();
    const en = locale === "en";
    const [active, setActive] = useState<GuideId>("thirds");
    const [variant, setVariant] = useState(0);
    const [showLines, setShowLines] = useState(true);
    const [opacity, setOpacity] = useState(0.35);
    const [rotation, setRotation] = useState(0);
    const [flipped, setFlipped] = useState(false);
    const [photo, setPhoto] = useState<Photo | null>(null);
    const [failed, setFailed] = useState(false);
    const tool = useRef<HTMLElement>(null);
    const input = useRef<HTMLInputElement>(null);
    /** 続けて選んだとき、あとから選んだ方だけを使う */
    const picking = useRef(0);
    useEffect(() => () => { if (photo) URL.revokeObjectURL(photo.url); }, [photo]);
    useEffect(() => () => { picking.current = -1; }, []);

    const guide = GUIDES.find((g) => g.id === active)!;
    const variants = VARIANTS[active];

    const choose = (id: GuideId) => {
        setActive(id);
        setVariant(0);
        // スマホは見本が一覧の上にあるので、見える所まで戻す（PC は横に付いてくる）
        if (window.matchMedia?.("(min-width: 64rem)").matches) return;
        const calm = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
        tool.current?.scrollIntoView?.({ block: "start", behavior: calm ? "auto" : "smooth" });
    };

    const pick = (file: File) => {
        const turn = ++picking.current;
        const url = URL.createObjectURL(file);
        const img = new Image();
        const fail = () => {
            URL.revokeObjectURL(url);
            if (turn === picking.current) setFailed(true);
        };
        img.onload = () => {
            if (!img.naturalWidth || !img.naturalHeight) return fail();
            if (turn !== picking.current) return URL.revokeObjectURL(url);
            setFailed(false);
            setPhoto({ url, ratio: img.naturalWidth / img.naturalHeight });
        };
        img.onerror = fail;
        img.src = url;
    };

    const ratio = photo?.ratio ?? SAMPLE_RATIO;
    const openPicker = () => input.current?.click();
    const pickLabel = photo || failed ? (en ? "Choose another photo" : "別の写真を選ぶ") : (en ? "Choose your photo" : "自分の写真を選ぶ");
    const kinds = en
        ? `${GUIDES.length} compositions, each with the subjects it suits and a tip for framing.`
        : `三分割、日の丸、黄金螺旋、対角線など、${GUIDES.length}種類の構図を並べています。それぞれに向いている被写体と、構えるときのコツを添えました。`;

    return (
        <main className={SPOT_MAIN}>
            <CollectionCrumbs items={HOME} current="構図ガイド" currentEn="Composition guide" />

            <div className="lg:mt-3 lg:grid lg:grid-cols-[minmax(0,1fr)_400px] lg:grid-rows-[auto_1fr] lg:gap-x-10">
                <header>
                    <p aria-hidden="true" className="m-0 mt-1 eyebrow text-accent lg:mt-0">{en ? "SHOOTING GUIDE" : "撮影ガイド"}</p>
                    <h1 className={`${SPOT_H1} mt-2 lg:mt-3`}>{en ? "Composition guide" : "構図一覧"}</h1>
                    <p className="m-0 mt-2 max-w-[40rem] text-base text-text-2 lg:mt-3">
                        {en ? "Choose a composition and preview guide lines over your own photo." : "構図を選び、自分の写真にガイド線を重ねて確認できます。"}
                        <span className="max-lg:hidden">{en && " "}{kinds}</span>
                    </p>
                </header>

                <aside ref={tool} aria-label={en ? "Preview the chosen composition" : "選んだ構図を確かめる"} data-testid="composition-tool"
                       className="scroll-mt-[calc(var(--header-h)+16px)] mt-4 flex flex-col lg:col-start-2 lg:row-start-1 lg:row-span-2 lg:mt-0 lg:self-start lg:rounded-2xl lg:bg-surface lg:p-5 lg:ring-1 lg:ring-inset lg:ring-line lg:[@media(min-height:800px)]:sticky lg:[@media(min-height:800px)]:top-[calc(var(--header-h)+12px)]">
                    <div className="order-2 lg:order-none">
                        <p aria-hidden="true" className="m-0 mt-4 eyebrow text-accent lg:mt-0">{en ? "SELECTED" : "選んでいる構図"}</p>
                        <h2 className="m-0 mt-1 font-serif text-2xl font-bold text-white lg:mt-2">{en ? guide.en : guide.ja}</h2>
                        <p data-testid="composition-tip" className="m-0 mt-1 text-sm leading-5 text-balance text-text-2 [word-break:auto-phrase]">{en ? guide.tipEn : guide.tipJa}</p>
                        {variants && (
                            <div className="mt-3">
                                <p id="composition-variant" className="m-0 text-xs font-semibold text-text-3">{en ? "Guide variant" : "構図の向きと比率"}</p>
                                <div role="group" aria-labelledby="composition-variant" className={`${CHIP_ROW} mt-2`}>
                                    {variants.map((v, i) => (
                                        <button key={v.ja} type="button" onClick={() => setVariant(i)} aria-pressed={variant === i}
                                                className={`${CHIP_HIT} inline-flex items-center justify-center rounded-full whitespace-nowrap transition-colors ${variant === i ? CHIP_ON : CHIP_OFF}`} style={CHIP_SIZE}>
                                            {en ? v.en : v.ja}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>

                    {/* 枠は写真の縦横の比。スマホは端から端まで（縦に長い写真は画面に収まる高さまで）、PC は 360×240 まで */}
                    <div data-testid="composition-frame" style={{ "--r": ratio, aspectRatio: String(ratio) } as React.CSSProperties}
                         className={`relative mx-auto shrink-0 overflow-hidden lg:mt-4 lg:rounded-xl ${photo
                             ? "max-lg:-mx-4 max-lg:self-center w-[min(100vw,calc(75svh*var(--r)))] lg:w-[min(360px,calc(240px*var(--r)))]"
                             : "w-[210px] rounded-xl bg-surface-4 ring-1 ring-inset ring-line lg:w-[180px]"}`}>
                        {photo && <img src={photo.url} alt={en ? "Your photo" : "選んだ写真"} className="absolute inset-0 h-full w-full" />}
                        {showLines && <GuideLines id={active} variant={variant} ratio={ratio} rotation={rotation} flipped={flipped} opacity={opacity} label={en ? "Composition guidelines" : "構図ガイド線"} />}
                    </div>

                    <div className="order-3 mt-4 lg:order-none">
                        <div role="alert">
                            {failed && (
                                <p className="m-0 mb-3 flex items-start gap-2 text-sm text-danger [word-break:auto-phrase]">
                                    <ExclamationTriangleIcon aria-hidden="true" className="mt-px h-4 w-4 shrink-0" />
                                    {en ? "This photo couldn’t be opened. Choose a JPEG, PNG or similar photo." : "この写真は開けませんでした。JPEG や PNG などの写真を選んでください。"}
                                </p>
                            )}
                        </div>
                        <input ref={input} type="file" accept="image/*" className="hidden" aria-label={pickLabel}
                               onChange={(e) => { const file = e.currentTarget.files?.[0]; e.currentTarget.value = ""; if (file) pick(file); }} />
                        {photo ? (
                            <div className="grid grid-cols-2 gap-2">
                                <button type="button" onClick={openPicker} className={`${LINE} px-2!`}><PhotoIcon aria-hidden="true" className="h-5 w-5 shrink-0" />{pickLabel}</button>
                                <button type="button" onClick={() => { picking.current++; setPhoto(null); setFailed(false); }} className={`${LINE} px-2!`}><XMarkIcon aria-hidden="true" className="h-5 w-5 shrink-0" />{en ? "Remove photo" : "写真を取り除く"}</button>
                            </div>
                        ) : (
                            <button type="button" onClick={openPicker}
                                    className={`${BTN_FILL} flex w-full items-center justify-center gap-2 bg-accent-fill text-ink transition hover:brightness-110 active:scale-[0.98] focus:outline-hidden focus-visible:ring-2 focus-visible:ring-white`}>
                                <PhotoIcon aria-hidden="true" className="h-5 w-5" />{pickLabel}
                            </button>
                        )}
                        <p className="m-0 mt-2 text-center text-xs text-text-3">{en ? "Your photo stays on this device and is not uploaded." : "写真は端末内だけで表示し、アップロードしません。"}</p>

                        <button type="button" role="switch" aria-checked={showLines} onClick={() => setShowLines((v) => !v)}
                                className={`mt-4 flex min-h-[52px] w-full items-center justify-between gap-3 border-y border-line text-left text-base text-white lg:mt-3 lg:min-h-11 ${FOCUS}`}>
                            {en ? "Show guide lines" : "ガイド線を表示"}
                            <span aria-hidden="true" className={`relative h-[31px] w-[51px] shrink-0 rounded-full transition-colors ${showLines ? "bg-accent-deep" : "bg-surface-5"}`}>
                                <span className={`absolute left-[2px] top-[2px] h-[27px] w-[27px] rounded-full bg-white transition-transform ${showLines ? "translate-x-5" : ""}`} />
                            </span>
                        </button>

                        <div className="mt-3 flex flex-wrap items-center gap-x-4 lg:mt-1 lg:flex-nowrap">
                            <label htmlFor="composition-opacity" className="shrink-0 text-base text-white max-lg:flex-1">{en ? "Line strength" : "ガイド線の濃さ"}</label>
                            <span className="text-sm text-text-2 tabular-nums lg:order-last">{Math.round(opacity * 100)}%</span>
                            <input id="composition-opacity" type="range" min="0.15" max="0.7" step="0.05" value={opacity} aria-valuetext={`${Math.round(opacity * 100)}%`}
                                   onChange={(e) => setOpacity(Number(e.target.value))} className="range-dial min-w-0 max-lg:basis-full"
                                   style={{ "--at": (opacity - 0.15) / 0.55 } as React.CSSProperties} />
                        </div>

                        <div role="group" aria-label={en ? "Guide orientation" : "ガイド線の向き"} className="mt-1 grid grid-cols-3 gap-2 lg:mt-2">
                            <button type="button" onClick={() => setRotation((v) => (v + 90) % 360)} className={`${LINE} px-1! text-sm!`}>{en ? "Rotate 90°" : "右へ90°回転"}</button>
                            <button type="button" onClick={() => setFlipped((v) => !v)} aria-pressed={flipped} className={`${LINE} px-1! text-sm! aria-pressed:text-accent aria-pressed:ring-accent`}>{en ? "Flip" : "左右反転"}</button>
                            <button type="button" onClick={() => { setRotation(0); setFlipped(false); }} className={`${LINE} px-1! text-sm!`}>{en ? "Reset" : "向きをリセット"}</button>
                        </div>
                    </div>
                </aside>

                <div className="mt-10">
                    <section aria-labelledby="composition-basic">
                        <SectionHead id="composition-basic" eyebrow={en ? "CHOOSE A COMPOSITION" : "構図を選ぶ"} title={<Counted title={en ? "Basic compositions" : "基本の構図"} count={BASIC_COUNT} en={en} />} />
                        <p className="m-0 -mt-1 mb-2 text-sm text-text-2 lg:hidden">{kinds}{en ? " Tap one to change the lines on the preview above." : "選ぶと、上の見本のガイド線が替わります。"}</p>
                        <ul className="m-0 list-none border-t border-line p-0 lg:grid lg:grid-cols-2 lg:gap-x-10">
                            {GUIDES.slice(0, BASIC_COUNT).map((g) => (
                                <li key={g.id} className="border-b border-line">
                                    <button type="button" onClick={() => choose(g.id)} aria-pressed={active === g.id} className={`flex min-h-14 w-full items-center gap-3 py-2 text-left ${FOCUS}`}>
                                        <span className="min-w-0 flex-1">
                                            <strong className={`block text-base font-semibold ${active === g.id ? "text-accent" : "text-white"}`}>{en ? g.en : g.ja}</strong>
                                            <span className="mt-0.5 block text-xs text-text-3">{en ? g.sceneEn : g.sceneJa}</span>
                                        </span>
                                        {active === g.id && <CheckIcon aria-hidden="true" className="h-[18px] w-[18px] shrink-0 text-accent" />}
                                    </button>
                                </li>
                            ))}
                        </ul>
                    </section>

                    <section aria-labelledby="composition-more" className="mt-12 lg:mt-16">
                        <SectionHead id="composition-more" eyebrow={en ? "SHAPES AND RATIOS" : "形と比率"} title={<Counted title={en ? "More guide lines" : "そのほかのガイド線"} count={GUIDES.length - BASIC_COUNT} en={en} />} />
                        <ul className="m-0 grid list-none grid-cols-2 gap-2 p-0 lg:grid-cols-3">
                            {GUIDES.slice(BASIC_COUNT).map((g) => (
                                <li key={g.id} className="flex">
                                    <button type="button" onClick={() => choose(g.id)} aria-pressed={active === g.id}
                                            className={`flex min-h-12 w-full min-w-0 flex-col justify-center rounded-xl bg-surface px-3.5 py-2 text-left ring-1 ring-inset transition-colors ${active === g.id ? "ring-accent" : "ring-line hover:bg-surface-2"} ${FOCUS}`}>
                                        <span className="block w-full">
                                            <strong className={`block text-sm font-semibold wrap-anywhere [word-break:keep-all] ${active === g.id ? "text-accent" : "text-white"}`}>{en ? g.en : g.id === "dynamicSymmetry" ? <>ダイナミック<wbr />シンメトリー</> : g.ja}</strong>
                                            <span className="mt-0.5 block text-xs text-text-3 wrap-anywhere [word-break:keep-all]">{en ? g.sceneEn : g.sceneJa}</span>
                                        </span>
                                    </button>
                                </li>
                            ))}
                        </ul>
                    </section>
                </div>
            </div>
        </main>
    );
}

/** 見出しと、そのすぐ右の数（灰色の小さい字） */
function Counted({ title, count, en }: { title: string; count: number; en: boolean }) {
    return <>{title}<span className="ml-2 inline-block font-sans text-sm font-normal text-text-3 tabular-nums">{en ? `${count} kinds` : `${count}種類`}</span></>;
}
