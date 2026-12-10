#!/usr/bin/env bash
# 通報を運営の窓口へメールで知らせる設定（札 journey.photo-ios#850・`api-user/src/reportNotice.ts`）を、serverless の
# `--param` にして1行に1つずつ出す。`deploy-api.yml` の user API と別スタックの段が使う。
#
#   bash ../scripts/report-notice-params.sh <環境名>
#
# - 宛先は、Web の配る設定（`.github/workflows/deploy.yml` の config の `contactEmail`）から読む。規約とプライバシーの頁の
#   連絡先と同じ窓口で、アプリも同じ宛先へ通報のメールを送っていた。🔴 宛先をここや serverless の設定に書き写さない
#   （置き場を1つに保つ）。読めない、形が違うときは止める（壊れた宛先で配らない）
# - 送り元は、サインインの知らせと同じ SES の送り元（リポジトリの変数 `SIGNIN_EMAIL_ENABLED` と `SIGNIN_EMAIL_FROM`）。
#   SES を作っていない環境は何も出さない（送らない）
# - 本番だけ送る（2026-12-10 判断）。staging の試しの通報で運営の窓口を鳴らさない
# - 宛先はログに出さない（出すのは「送る」「送らない」だけ）
set -euo pipefail

env_name="${1:?環境名を渡してください}"
if [ "$env_name" != "prod" ]; then
  echo "通報の知らせ: $env_name は送らない（本番だけ）" >&2
  exit 0
fi
if [ "${SIGNIN_EMAIL_ENABLED:-}" != "true" ]; then
  echo "通報の知らせ: SES の送り元が無いので送らない（変数 SIGNIN_EMAIL_ENABLED）" >&2
  exit 0
fi

root="$(cd "$(dirname "$0")/.." && pwd)"
found="$(sed -n 's/^[[:space:]]*contactEmail=\([^[:space:]]*\)[[:space:]]*$/\1/p' "$root/.github/workflows/deploy.yml")"
if [ -z "$found" ] || [ "$(printf '%s\n' "$found" | wc -l)" -ne 1 ]; then
  echo "::error::deploy.yml の contactEmail を1つに決められません（通報の知らせの宛先）" >&2
  exit 1
fi
if ! printf '%s' "$found" | grep -Eq '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$'; then
  echo "::error::deploy.yml の contactEmail がメールアドレスの形ではありません（通報の知らせの宛先）" >&2
  exit 1
fi

from="${SIGNIN_EMAIL_FROM:-no-reply@journey-photo.com}"
printf '%s\n' --param "reportNoticeTo=$found" --param "reportNoticeFrom=$from" --param "reportNoticeDomain=${from#*@}"
echo "通報の知らせ: 送る（宛先は Web の配る設定の問い合わせ先・送り元 $from）" >&2
