#!/usr/bin/env bash
#
# stack-status.sh — CloudFormation のスタックが何を待っているかを**読むだけ**で確かめる
# （2026-12-01・Deploy API Lambdas が apple-signin のスタックで毎回 20 分止まった件。Maintenance の `stack-status`）。
#
# スタックごとに出すもの:
#   1. スタックの状態（StackStatus・理由・最後の更新の時刻）
#      🔴 --query の鍵は ASCII だけ（JMESPath は日本語の鍵を読めず、1回目の本番の回で全部空振りした）
#   2. 終わっていない部品（*_IN_PROGRESS・*_FAILED）と、その理由
#   3. 最近のイベント（新しい順・理由つき）
#   4. スタックの Lambda の状態（ランタイム・State・LastUpdateStatus・理由・最後の更新の時刻）
#      🔴 環境変数は出さない（鍵や秘密が入る。--query で欄を選ぶ）
#   5. カスタムリソースの Lambda の最近の失敗のログ（`error`・`Task timed out` などの行だけ。署名つきの URL は伏せる）
#
# 書き込みは一切しない（describe / list / get / filter-log-events だけ。`scripts/__tests__/stackStatus.test.ts` が見張る）。
# アカウントの番号は `::add-mask::` で伏せる（公開のリポジトリの Actions のログに残る）。
#
#     使い方:  STACKS="photo-gallery-apple-signin-prod photo-gallery-user-api-prod" bash scripts/stack-status.sh
#     環境変数: STACKS（空白かカンマ区切り）, EVENTS（イベントの件数・既定 40）, LOG_HOURS（ログを見る時間・既定 6）, AWS_REGION
set -uo pipefail

REGION="${AWS_REGION:-ap-northeast-1}"
STACKS="${STACKS:?STACKS を渡してください（スタックの名前。空白かカンマ区切り）}"
EVENTS="${EVENTS:-40}"
LOG_HOURS="${LOG_HOURS:-6}"

account="$(aws sts get-caller-identity --query Account --output text 2>/dev/null || true)"
if [ -n "$account" ]; then echo "::add-mask::$account"; fi

section() { echo ""; echo "──────── $1 ────────"; }

# 署名つきの URL（カスタムリソースの返事先）と、アカウントの番号を伏せる
scrub() { sed -E 's#https://[^ "]*X-Amz-[^ "]*#<署名つきの URL>#g; s#(cloudformation-custom-resource-response-[a-z0-9-]+)/[^ "]*#\1/<略>#g'; }

for stack in ${STACKS//,/ }; do
    # 名前の形だけ受ける（入力をそのままコマンドに渡さない）
    if ! [[ "$stack" =~ ^[A-Za-z][A-Za-z0-9-]{0,127}$ ]]; then
        echo "::warning::スタックの名前の形が違うので飛ばします: $stack"
        continue
    fi

    section "$stack"
    if ! aws cloudformation describe-stacks --region "$REGION" --stack-name "$stack" \
        --query 'Stacks[0].{Status:StackStatus,Reason:StackStatusReason,Created:CreationTime,LastUpdated:LastUpdatedTime,Drift:DriftInformation.StackDriftStatus}' \
        --output table; then
        echo "（スタックが読めません。名前か権限を確かめてください）"
        continue
    fi

    echo ""
    echo "▼ 終わっていない部品（*_IN_PROGRESS・*_FAILED）"
    aws cloudformation list-stack-resources --region "$REGION" --stack-name "$stack" \
        --query "StackResourceSummaries[?contains(ResourceStatus, 'IN_PROGRESS') || contains(ResourceStatus, 'FAILED')].[LogicalResourceId, ResourceType, ResourceStatus, LastUpdatedTimestamp, ResourceStatusReason]" \
        --output text | scrub || true

    echo ""
    echo "▼ 最近のイベント（新しい順・${EVENTS} 件）"
    aws cloudformation describe-stack-events --region "$REGION" --stack-name "$stack" \
        --max-items "$EVENTS" \
        --query 'StackEvents[].[Timestamp, LogicalResourceId, ResourceType, ResourceStatus, ResourceStatusReason]' \
        --output text | scrub || true

    echo ""
    echo "▼ Lambda の状態"
    fns="$(aws cloudformation list-stack-resources --region "$REGION" --stack-name "$stack" \
        --query "StackResourceSummaries[?ResourceType=='AWS::Lambda::Function'].PhysicalResourceId" --output text 2>/dev/null || true)"
    for fn in $fns; do
        [ "$fn" = "None" ] && continue
        # 🔴 Environment（鍵）を出さないよう、欄を選ぶ
        aws lambda get-function-configuration --region "$REGION" --function-name "$fn" \
            --query '[FunctionName, Runtime, State, StateReasonCode, LastUpdateStatus, LastUpdateStatusReasonCode, LastModified]' \
            --output text || true
    done

    echo ""
    echo "▼ カスタムリソースの Lambda の最近の失敗（直近 ${LOG_HOURS} 時間・error・timed out などの行だけ）"
    start_ms=$(( ( $(date +%s) - LOG_HOURS * 3600 ) * 1000 ))
    for fn in $fns; do
        case "$fn" in *custom-resource*) ;; *) continue ;; esac
        echo "[$fn]"
        aws logs filter-log-events --region "$REGION" --log-group-name "/aws/lambda/$fn" \
            --start-time "$start_ms" --max-items 60 \
            --filter-pattern '?error ?Error ?ERROR ?"timed out" ?"Runtime." ?FAILED ?Status ?Responding' \
            --query 'events[].[timestamp, message]' --output text 2>/dev/null \
            | cut -c1-400 | scrub || echo "（ログが読めません）"
    done
done

echo ""
echo "書き込みはしていません（読むだけ）。"
