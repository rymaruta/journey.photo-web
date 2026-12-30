#!/usr/bin/env bash
# AI の呼び出しの記録（Bedrock の設定。入れると、入力と出力がまるごと残る。既定は切）が入っていないことを見る。
# プライバシーポリシー9節の「写真と答えを残しません」の前提。読むだけで、設定の中身（置き場の名前など）は出さない。
# 入っていれば 1 で終わる。権限が無くて読めないときは、確かめられなかったと書いて続ける。
set -uo pipefail
if ! out=$(aws bedrock get-model-invocation-logging-configuration --query 'loggingConfig != `null`' --output text 2>/dev/null); then
    echo "::warning::AI の呼び出しの記録の設定を読めませんでした。入っていないことは確かめられていません"
    exit 0
fi
if [ "${out,,}" != "false" ]; then
    echo "::error::AI の呼び出しの記録が入っています。写真が残るので、切るまで撮影地を探す口を出さないでください"
    exit 1
fi
echo "AI の呼び出しの記録: 入っていません"
