#!/bin/sh
# Chạy mọi bộ kiểm thử song song, in tóm tắt; mã thoát khác 0 nếu có bộ nào hỏng.
cd "$(dirname "$0")" || exit 1
out=$(mktemp -d)
.venv/bin/python -m pytest -q -p no:cacheprovider -n auto tests > "$out/py" 2>&1 &
node --test --test-reporter=tap tests/js/ extension/ > "$out/js" 2>&1 &
wait
grep -HE "^(FAILED|ERROR)|passed|failed|^not ok|^# (pass|fail)" "$out"/* | sed "s|$out/||"
! grep -qE "^(FAILED|ERROR)|^not ok|no tests ran" "$out"/*
