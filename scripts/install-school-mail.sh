#!/usr/bin/env bash
# Installs Schola's function "school-mail" in a Supabase project, from Termux or any terminal.
# docs/SUPABASE-SETUP.md, Part 4b, step C.
#
#   bash install-school-mail.sh YOUR-PROJECT-REF [version of Schola on GitHub, "main" if left out]
#
# It asks for a Supabase access token, uses it once and keeps it nowhere. Nothing is sent to anybody by
# installing the function: an administrator switches that on in Schola.
set -u

ref=${1:-}
version=${2:-main}
if ! [[ $ref =~ ^[a-z0-9]{20}$ ]]; then
  echo "Give the project's reference: the 20 letters before .supabase.co in the Project URL."
  echo "For example: bash install-school-mail.sh abcdefghijklmnopqrst"
  exit 1
fi

work=$(mktemp -d) || exit 1
trap 'rm -rf "$work"' EXIT

echo "1. Fetching the function from GitHub..."
if ! curl -fsSL -o "$work/index.ts" "https://raw.githubusercontent.com/socrtwo/Schola/$version/supabase/functions/school-mail/index.ts"; then
  echo "It could not be fetched. Nothing was changed."
  exit 1
fi

echo "2. Now copy the access token on the Supabase page."
token=
while :; do
  printf '   Paste it here and press Enter (nothing shows): '
  IFS= read -rs text || { [ -n "$text" ] || { echo; echo "No token. Nothing was changed."; exit 1; }; }
  # Whatever else was on the clipboard: taken in as well, so that it is not run as commands afterwards.
  while more=; IFS= read -rs -t 1 more || [ -n "$more" ]; do text+=$'\n'$more; done
  echo
  token=$(printf '%s' "$text" | grep -oE 'sbp_[A-Za-z0-9]{40}' | tail -n 1)
  if [ -z "$token" ]; then
    echo "   That was something else (${#text} characters). A token starts with sbp_ and has 44 characters."
    echo "   Press Copy beside the token on the Supabase page, come back, and paste again. Ctrl+C stops."
    continue
  fi

  echo "3. Installing..."
  status=$(printf 'header = "Authorization: Bearer %s"\n' "$token" | curl -sS -K - -o "$work/answer" -w '%{http_code}' -X POST \
    "https://api.supabase.com/v1/projects/$ref/functions/deploy?slug=school-mail" \
    -F 'metadata={"name":"school-mail","entrypoint_path":"index.ts","verify_jwt":false}' -F "file=@$work/index.ts")
  case $status in
    2??) break ;;
    403) echo "   This token may not install functions. Make a new one with the permission"
         echo "   Edge Functions: Read and write (or use \"Create legacy token\"), and paste that one." ;;
    401) echo "   Supabase does not know this token. It may have been deleted, or it is not complete." ;;
    *)   echo "   Supabase answered ($status): $(head -c 600 "$work/answer" 2>/dev/null)"
         echo "   Nothing was installed."
         exit 1 ;;
  esac
done
token=

echo "4. Checking..."
for wait in 3 5 10; do
  sleep "$wait"
  answer=$(curl -sS "https://$ref.supabase.co/functions/v1/school-mail" 2>&1)
  case $answer in
    *'Use POST.'*)
      echo "DONE. The function school-mail is installed and answers."
      echo "Now delete the token on the Supabase page. Then open Settings -> Email in Schola."
      exit 0 ;;
    *[Aa]uthorization*|*JWT*)
      echo "ALMOST. It is installed, but Supabase asks for a sign-in first."
      echo "In Supabase open Edge Functions -> school-mail -> Details, switch Verify JWT off, and save."
      exit 0 ;;
  esac
done
echo "It was installed, but it does not answer as expected: $(printf '%s' "$answer" | head -c 600)"
exit 1
