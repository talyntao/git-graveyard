#!/bin/bash
# make-fixture.sh — build a deterministic fixture git repo for testing.
# Usage: ./make-fixture.sh [target_dir]   (default: /tmp/gg-fixture)
#
# Shell port of the validated prototype make_test_repo.py. Produces the
# DESIGN.md §5 acceptance #2 case exactly:
#   - 12 commits, 2 authors (Ada Grave, Bob Tomb), branches main + feature
#   - 1 merge commit (feature -> main, 2024-01-10)
#   - exactly 4 ghosts with lifespans 1, 2, 4, 11 days:
#       temp.txt (2d), legacy.py (4d), src/login.py (11d, buried by Bob Tomb),
#       phoenix.py 1st life (1d)
#   - phoenix.py is deleted then re-added and alive at HEAD (exactly one
#     ghost for its earlier life)
#   - src/feature.py arrives via the merge (must NEVER produce a ghost)
#   - src/main.py touched most by Ada Grave (2 vs 1)
#   - oldest commit: 2024-01-01 init by Ada Grave
# Fully deterministic: fixed author/committer names, emails, and dates
# (both GIT_AUTHOR_DATE and GIT_COMMITTER_DATE) on every commit.

set -eu

TARGET_DIR="${1:-/tmp/gg-fixture}"

rm -rf "$TARGET_DIR"
mkdir -p "$TARGET_DIR"
cd "$TARGET_DIR"

git init -q -b main
git config commit.gpgsign false

ADA_NAME="Ada Grave"
ADA_EMAIL="ada@example.com"
BOB_NAME="Bob Tomb"
BOB_EMAIL="bob@example.com"

# commit <name> <email> <date YYYY-MM-DD> <message>
commit() {
  local name="$1" email="$2" date="$3" msg="$4"
  GIT_AUTHOR_NAME="$name" GIT_AUTHOR_EMAIL="$email" \
  GIT_COMMITTER_NAME="$name" GIT_COMMITTER_EMAIL="$email" \
  GIT_AUTHOR_DATE="${date}T12:00:00+00:00" \
  GIT_COMMITTER_DATE="${date}T12:00:00+00:00" \
  git commit -q -m "$msg"
}

w() { # w <path> <content...> — write file (mkdir -p as needed)
  local path="$1"; shift
  mkdir -p "$(dirname "$path")"
  printf '%s\n' "$@" > "$path"
}

# 1. init (2024-01-01, Ada)
w README.md "# test repo"
w src/main.py "print('main v1')"
w src/login.py "def login():" "    return True"
git add README.md src/main.py src/login.py
commit "$ADA_NAME" "$ADA_EMAIL" "2024-01-01" "init: raise the first stones"

# 2. util + temp note (2024-01-03, Ada)
w src/util.py "def util():" "    return 1"
w temp.txt "scratch"
git add src/util.py temp.txt
commit "$ADA_NAME" "$ADA_EMAIL" "2024-01-03" "add util and a temp note"

# 3. tweak main, sweep temp (2024-01-05, Bob) — temp.txt dies, 2 days
w src/main.py "print('main v2')"
git add src/main.py
git rm -q temp.txt
commit "$BOB_NAME" "$BOB_EMAIL" "2024-01-05" "tweak main, sweep the temp note"

# Branch off for feature work
git checkout -q -b feature

# 4. feature stone (2024-01-06, Bob)
w src/feature.py "def feature():" "    return 'new'"
git add src/feature.py
commit "$BOB_NAME" "$BOB_EMAIL" "2024-01-06" "feature: plant a new stone"

# 5. feature polish (2024-01-07, Ada)
w src/feature.py "def feature():" "    return 'polished'"
git add src/feature.py
commit "$ADA_NAME" "$ADA_EMAIL" "2024-01-07" "feature: polish"

# Back to main
git checkout -q main

# 6. legacy module (2024-01-08, Ada)
w legacy.py "# old code"
git add legacy.py
commit "$ADA_NAME" "$ADA_EMAIL" "2024-01-08" "add legacy module"

# 7. merge feature into main (2024-01-10, Bob) — the merge commit
GIT_AUTHOR_NAME="$BOB_NAME" GIT_AUTHOR_EMAIL="$BOB_EMAIL" \
GIT_COMMITTER_NAME="$BOB_NAME" GIT_COMMITTER_EMAIL="$BOB_EMAIL" \
GIT_AUTHOR_DATE="2024-01-10T12:00:00+00:00" \
GIT_COMMITTER_DATE="2024-01-10T12:00:00+00:00" \
git merge -q --no-ff feature -m "merge feature into main"

# 8. bury login and legacy (2024-01-12, Bob) — login 11d, legacy 4d
git rm -q src/login.py legacy.py
commit "$BOB_NAME" "$BOB_EMAIL" "2024-01-12" "bury login and legacy"

# 9. phoenix rises (2024-01-15, Ada)
w phoenix.py "# rises"
git add phoenix.py
commit "$ADA_NAME" "$ADA_EMAIL" "2024-01-15" "a phoenix rises"

# 10. phoenix falls (2024-01-16, Bob) — phoenix 1st life dies, 1 day
git rm -q phoenix.py
commit "$BOB_NAME" "$BOB_EMAIL" "2024-01-16" "phoenix falls"

# 11. phoenix rises again (2024-01-17, Ada) — alive at HEAD
w phoenix.py "# rises again"
git add phoenix.py
commit "$ADA_NAME" "$ADA_EMAIL" "2024-01-17" "phoenix rises again"

# 12. final touch (2024-01-20, Ada)
w src/main.py "print('main v3')"
git add src/main.py
commit "$ADA_NAME" "$ADA_EMAIL" "2024-01-20" "main: final touch"

echo "Fixture repo created at: $TARGET_DIR"
echo "Commit count: $(git rev-list --all --count)"
echo "Branches: $(git branch --format='%(refname:short)' | tr '\n' ' ')"
