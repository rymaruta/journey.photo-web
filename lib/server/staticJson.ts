/** 静的に書き出す JSON の応答（`.json` は `public, max-age=3600` で配り、デプロイのたびに CDN から消す） */
export function staticJson(json: string): Response {
    return new Response(json, {
        headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "public, max-age=3600" },
    });
}

/** 0件の回に書き出す仮の1件（中身の無い JSON。誰もこの名前を読みに行かない） */
export const placeholderJson = () =>
    new Response("null", { headers: { "Content-Type": "application/json; charset=utf-8" } });
