#!/bin/sh
# Downloads open speech model files only. No credentials or audio are sent.
set -eu
here=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
usage() { printf 'Usage: %s [--verify-only] [--voice default|british|ryan|joe] [models-directory]\n' "${0##*/}"; }
verify_only=0
case ${1-} in
  --help) usage; exit 0 ;;
  --verify-only) verify_only=1; shift ;;
esac
voice=default
if [ "${1-}" = '--voice' ]; then
  if [ "$#" -lt 2 ]; then usage >&2; exit 2; fi
  voice=$2
  shift 2
fi
case $voice in default|british|ryan|joe) ;; *) usage >&2; exit 2 ;; esac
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
case $voice in
 default)
  fetch en_US-ljspeech-medium.onnx 6f52a751e2349abe7a76735eb09dc1875298c77ea2342ffd2fef79ff81b87f22 https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_US/ljspeech/medium/en_US-ljspeech-medium.onnx
  fetch en_US-ljspeech-medium.onnx.json 141d612cc0a95ed7efc1ca936b845c2364967f2e9217c5dbfcf69fc4d6c65860 https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_US/ljspeech/medium/en_US-ljspeech-medium.onnx.json
  ;;
 british)
  fetch en_GB-northern_english_male-medium.onnx 57a219ae8e638873db7d18893304be5069c42868f392bb95c3ff17f0690d0689 https://huggingface.co/rhasspy/piper-voices/resolve/v1.0.0/en/en_GB/northern_english_male/medium/en_GB-northern_english_male-medium.onnx
  fetch en_GB-northern_english_male-medium.onnx.json 69557ed3d974463453e9b0c09dd99a7ed0e52b8b87b64b357dbeeb2540a97d47 https://huggingface.co/rhasspy/piper-voices/resolve/v1.0.0/en/en_GB/northern_english_male/medium/en_GB-northern_english_male-medium.onnx.json
  ;;
 ryan)
  fetch en_US-ryan-medium.onnx abf4c274862564ed647ba0d2c47f8ee7c9b717d27bdad9219100eb310db4047a https://huggingface.co/rhasspy/piper-voices/resolve/v1.0.0/en/en_US/ryan/medium/en_US-ryan-medium.onnx
  fetch en_US-ryan-medium.onnx.json 44034c056cb15681b2ad494307c7f3f2e4499d1253c700c711fa0a4607ffe78d https://huggingface.co/rhasspy/piper-voices/resolve/v1.0.0/en/en_US/ryan/medium/en_US-ryan-medium.onnx.json
  ;;
 joe)
  fetch en_US-joe-medium.onnx 58afce0321b8d9c46d7cdf9c16500cc55a793b4220212dba6b70fb788b3baf06 https://huggingface.co/rhasspy/piper-voices/resolve/v1.0.0/en/en_US/joe/medium/en_US-joe-medium.onnx
  fetch en_US-joe-medium.onnx.json 3d6d5410b3795cb1950595247ef8f06190719e6fdbfa3a2356d8ec368e1aad33 https://huggingface.co/rhasspy/piper-voices/resolve/v1.0.0/en/en_US/joe/medium/en_US-joe-medium.onnx.json
  ;;
esac

if [ "$failed" != 0 ]; then exit 1; fi
