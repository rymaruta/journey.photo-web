import type { Metadata } from "next";
import NotFoundClient from "./NotFoundClient";
import { NOT_FOUND_REDIRECT_CSS, notFoundRedirectScript } from "../lib/utils/notFoundRedirect";

/**
 * 404 の殻。**`metadata` を出すためだけにサーバー側に置く。**
 *
 * 中身（`NotFoundClient`）は `"use client"` で、クライアント部品は
 * `metadata` を export できない。その結果このページは
 * **`robots` を2つ出していた**（実ビルドで確認）:
 *
 *     <meta name="robots" content="noindex"/>        ← Next が 404 に自動で付ける
 *     <meta name="robots" content="index, follow"/>  ← ルートの layout
 *
 * Google は「最も制限の強いもの」を採るので実害は出ていないが、
 * **どちらが意図か次に読む人に分からない**。しかもこのリポジトリは
 * `robots` の差し替えで一度事故を起こしている（`412477e`——
 * `/users/<id>` を index にしたら googlebot の指定が丸ごと消えた）。
 *
 * ここで `robots` を書くと**ルートのオブジェクトごと差し替わる**ので、
 * 意図（索引に入れない・リンクは辿ってよい）が1か所で読めるようになる。
 */
export const metadata: Metadata = {
    robots: { index: false, follow: true },
};

export default function NotFound() {
    return (
        <>
            {/* 2026-12-21 判断: 投稿したての写真や人の頁は、描く前にここで振り替える（JS の束を待つと 404 の文が一瞬見えた）。
                振り替える形のパスでは `<html>` に印を付け、404 の文の代わりに骨組みを出す。JS の無い人には印が付かず、404 の文が見える
                （規則は `lib/utils/notFoundRedirect.ts` の表1つ） */}
            <style dangerouslySetInnerHTML={{ __html: NOT_FOUND_REDIRECT_CSS }} />
            <script dangerouslySetInnerHTML={{ __html: notFoundRedirectScript() }} />
            <NotFoundClient />
        </>
    );
}
