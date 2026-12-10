import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { isAdmin, jsonError, type JsonResponse } from "../../api-user/src/http";

// `cognito:groups` の読み方と管理者の判定は api-user と1つにする（`api-user/src/http.ts`）。
// 前はここに写しがあり、2つが食い違っても気づけなかった
export { isAdmin, parseGroupsClaim } from "../../api-user/src/http";

export function getCallerUserId(event: APIGatewayProxyEventV2WithJWTAuthorizer): string {
    // sub 欠落は "" を返す（対の api-user/src/http.ts と同趣旨。あちらは
    // String(sub ?? "") で、非文字列の sub の扱いだけ僅かに違う——こちらが安全側）。
    // 以前は "unknown" を返していて、savePhoto が userId:"unknown" の
    // 写真を作れた——そのIDの持ち主は存在せず、本人画面から消せない。
    // 呼び出し側は "" を見て 401 に倒す（見ずに進まない）。
    const sub = event.requestContext.authorizer.jwt.claims.sub;
    return typeof sub === "string" ? sub : "";
}

/** 管理者でなければ 403 の応答を返す（管理者なら null） */
export function requireAdmin(event: APIGatewayProxyEventV2WithJWTAuthorizer): JsonResponse | null {
    return isAdmin(event) ? null : jsonError(403, "管理者権限が必要です");
}
