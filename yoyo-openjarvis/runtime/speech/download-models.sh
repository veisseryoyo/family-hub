#!/bin/sh
# Downloads open speech model files only. No credentials or audio are sent.
set -eu
here=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
usage() { printf 'Usage: %s [--verify-only] [models-directory]\n' "${0##*/}"; }
verify_only=0
case ${1-} in
  --help) usage; exit 0 ;;
  --verify-only) verify_only=1; shift ;;
esac
if [ "$#" -gt 1 ]; then usage >&2; exit 2; fi
case ${1-} in --*) usage >&2; exit 2 ;; esac
models=${1:-"$here/../models"}
if [ "$verify_only" = 0 ]; then mkdir -p -- "$models"; fi
failed=0
verified() {
  [ -f "$1" ] && [ -r "$1" ] || return 1
  sum=$(sha256sum < "$1") || return 1
  [ "${sum%% *}" = "$2" ]
}
fetch() {
  dest="$models/$1"
  if [ -L "$dest" ] || { [ -e "$dest" ] && [ ! -f "$dest" ]; }; then
    printf '%s: expected an ordinary model file. Existing path left alone.\n' "$1" >&2
    if [ "$verify_only" = 0 ]; then exit 1; fi
    failed=1
    return
  fi
  if verified "$dest" "$2"; then printf '%s: checksum verified.\n' "$1"; return; fi
  if [ "$verify_only" = 1 ]; then
    printf '%s: missing, unreadable, or checksum mismatch.\n' "$1" >&2
    failed=1
    return
  fi
  tmp=$(mktemp "$models/.download.XXXXXXXX")
  trap 'rm -f -- "$tmp"' EXIT
  trap 'exit 1' HUP INT TERM
  printf '%s: downloading and checking checksum.\n' "$1"
  curl -q --fail --silent --show-error --location --proto '=https' --proto-redir '=https' --max-time 180 "$3" -o "$tmp"
  if ! verified "$tmp" "$2"; then
    printf '%s: downloaded checksum did not match. Existing file left alone.\n' "$1" >&2
    exit 1
  fi
  chmod 644 "$tmp"
  mv -fT -- "$tmp" "$dest"
  printf '%s: installed and checksum verified.\n' "$1"
  trap - EXIT HUP INT TERM
}
fetch ggml-tiny.en.bin 921e4cf8686fdd993dcd081a5da5b6c365bfde1162e72b08d75ac75289920b1f https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-tiny.en.bin
fetch en_US-ljspeech-medium.onnx 6f52a751e2349abe7a76735eb09dc1875298c77ea2342ffd2fef79ff81b87f22 https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_US/ljspeech/medium/en_US-ljspeech-medium.onnx
fetch en_US-ljspeech-medium.onnx.json 141d612cc0a95ed7efc1ca936b845c2364967f2e9217c5dbfcf69fc4d6c65860 https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_US/ljspeech/medium/en_US-ljspeech-medium.onnx.json

if [ "$failed" != 0 ]; then exit 1; fi
