#!/usr/bin/env bash
set -euo pipefail

BASE_URL="${BASE_URL:-http://127.0.0.1:8787}"
EXAM_ID="${EXAM_ID:-exam-mat-a-2026}"
ITEM_ID="${ITEM_ID:-item-mat-3}"

curl --fail --silent --show-error "${BASE_URL}/health" >/dev/null

tmp_dir="$(mktemp -d)"
trap 'rm -rf "${tmp_dir}"' EXIT

claim() {
  local grader_id="$1"
  local output="$2"
  curl --fail --silent --show-error \
    --request POST \
    --header "content-type: application/json" \
    --data "{\"examId\":\"${EXAM_ID}\",\"itemId\":\"${ITEM_ID}\",\"graderId\":\"${grader_id}\"}" \
    "${BASE_URL}/api/grade/claim" >"${output}"
}

claim "grader-mat-1" "${tmp_dir}/first.json" &
first_pid=$!
claim "grader-mat-2" "${tmp_dir}/second.json" &
second_pid=$!
wait "${first_pid}"
wait "${second_pid}"

node --input-type=module - "${tmp_dir}/first.json" "${tmp_dir}/second.json" <<'NODE'
import { readFileSync } from "node:fs";

const [firstPath, secondPath] = process.argv.slice(2);
const first = JSON.parse(readFileSync(firstPath, "utf8")).response;
const second = JSON.parse(readFileSync(secondPath, "utf8")).response;

if (first && second && first.id === second.id) {
  throw new Error(`exclusive claim failed: both graders received ${first.id}`);
}
if (!first && !second) {
  throw new Error("smoke test needs at least one pending response");
}

console.log(`exclusive claim passed: ${first?.id ?? "locked out"} / ${second?.id ?? "locked out"}`);
NODE
