#!/bin/sh
# Rebuilds the sample files next to this script, all of them generated. From the repo root:
#   docker run --rm -u "$(id -u):$(id -g)" -v "$PWD/backend/tests/samples":/s --tmpfs /tmp \
#     --entrypoint sh parallax-tests /s/make.sh
set -e
cd "$(dirname "$0")"
t=$(mktemp -d)
ff() { ffmpeg -v error -nostdin -y "$@"; }
tone() { echo "sine=f=$1:d=$2:r=${3:-44100}"; }
h264="-c:v libx264 -pix_fmt yuv420p"

printf '1\n00:00:01,000 --> 00:00:02,000\nhi\n' >"$t/s.srt"
printf '1\n00:00:00,000 --> 00:00:01,000\nhi\n\n2\n00:00:06,000 --> 00:00:07,000\nho\n' >"$t/early-late.srt"
cat >"$t/chapters.txt" <<'EOF'
;FFMETADATA1
title=Source title
[CHAPTER]
TIMEBASE=1/1000
START=0
END=2000
title=One
[CHAPTER]
TIMEBASE=1/1000
START=2000
END=4000
title=Two
EOF
printf 'not really a font' >"$t/f.ttf"
ff -f lavfi -i color=red:s=64x48 -frames:v 1 "$t/cover.jpg"

# Two audio tracks, a subtitle and chapters.
two="-f lavfi -i testsrc=d=4:s=160x120:r=10 -f lavfi -i $(tone 440 4) -f lavfi -i $(tone 880 4)
  -i $t/s.srt -i $t/chapters.txt -map 0:v -map 1:a -map 2:a -map 3:s -map_metadata 4 -map_chapters 4"
for ext in mp4 mov; do
  ff $two $h264 -c:a aac -c:s mov_text -metadata:s:a:1 language=eng \
    -disposition:a:0 default -disposition:a:1 0 two-tracks.$ext
done

# The same with a font and a cover: a jpn track, then an eng one that is default and forced.
flags="-disposition:a:0 0 -disposition:a:1 default+forced"
ff $two $h264 -c:a:0 aac -c:a:1 libopus -c:s srt \
  -metadata:s:a:0 language=jpn -metadata:s:a:1 language=eng $flags "$t/plain.mkv"
ff -i "$t/plain.mkv" -map 0 -c copy $flags \
  -attach "$t/f.ttf" -metadata:s:t:0 mimetype=application/x-truetype-font \
  -attach "$t/cover.jpg" -metadata:s:t:1 mimetype=image/jpeg -metadata:s:t:1 filename=cover.jpg \
  rich.mkv

# Three tones, one per track.
ff -f lavfi -i testsrc=d=3:s=160x120:r=10 -f lavfi -i "$(tone 440 3 48000)" \
  -f lavfi -i "$(tone 880 3 48000)" -f lavfi -i "$(tone 1320 3 48000)" \
  -map 0 -map 1 -map 2 -map 3 $h264 -c:a aac three-tones.mkv

# Ten seconds with a keyframe every two.
for ext in mkv mp4; do
  [ $ext = mkv ] && subs=srt || subs=mov_text
  ff -f lavfi -i testsrc=d=10:s=320x240:r=24 -f lavfi -i "$(tone 440 10)" -i "$t/early-late.srt" \
    $h264 -g 48 -keyint_min 48 -sc_threshold 0 -c:a aac -c:s $subs \
    -metadata title="Source title" ten-seconds.$ext
done

# Splice partners: one second each, different sizes.
for size in 320x240 160x120; do
  ff -f lavfi -i "testsrc=duration=1:size=$size:rate=25" -f lavfi -i "$(tone 440 1 48000)" \
    $h264 -c:a aac -shortest clip-$size.mp4
done

# Every frame's brightness is its number: 8 + 2 * N, ten a second, a keyframe every two seconds.
numbered="-f lavfi -i color=black:s=64x64:r=10:d=12,format=yuv420p,geq=lum='8+2*N':cb=128:cr=128
  -f lavfi -i anoisesrc=d=12:seed=5 -g 20 -keyint_min 20 -b:a 32k"
ff $numbered -sc_threshold 0 -c:v libx264 -crf 10 -bf 0 -c:a aac numbered.mkv
ff $numbered -sc_threshold 0 -c:v libx264 -crf 10 -bf 2 -c:a aac numbered-bframes.mkv
ff $numbered -c:v libvpx-vp9 -crf 10 -b:v 0 -c:a libopus numbered.webm
ff $numbered -sc_threshold 1000000000 -c:v mpeg4 -q:v 2 -c:a libmp3lame numbered.avi
ff $numbered -sc_threshold 1000000000 -c:v mpeg4 -q:v 2 -bf 2 -c:a libmp3lame numbered-bframes.avi

# Every second's brightness is its number: 16 + 4 * second. A keyframe every 2 or 10 seconds.
for gop in 2 10; do
  ff -f lavfi -i "color=black:s=64x48:r=25:d=50,geq=lum='16+floor(T)*4':cb=128:cr=128" \
    -f lavfi -i "$(tone 440 50)" $h264 -g $((25 * gop)) -c:a aac -b:a 32k seconds-gop$gop.mkv
done

# No stated length: 6 loud seconds at a high bitrate, then 24 at a low one.
part() { ff -f lavfi -i "$1" -b:a "$2" $3 "$t/part"; cat "$t/part"; }
loud="anoisesrc=d=6:r=44100:seed=1"
mp3="-c:a libmp3lame -write_xing 0 -id3v2_version 0 -f mp3"
{ part "$loud" 160k "$mp3"; part "$(tone 440 24)" 32k "$mp3"; } >headerless.mp3
aac="-c:a aac -f adts"
{ part "$loud" 160k "$aac"; part "$(tone 440 24)" 24k "$aac"; } >headerless.aac

# One per audio type.
audio() { ff -f lavfi -i "$(tone 440 4)" -ac 2 "$@"; }
audio -c:a libmp3lame sound.mp3
audio -c:a aac sound.m4a
audio -c:a flac sound.flac
audio -c:a libopus sound.opus
audio -c:a libvorbis sound.ogg
audio -ar 16000 -c:a pcm_s16le sound.wav
audio -ar 16000 -c:a pcm_s16be sound.aiff
audio -c:a aac -f adts sound.aac
audio -c:a wmav2 sound.wma

# One per video type the files above do not cover.
video() { ff -f lavfi -i testsrc=d=2:s=128x96:r=25 -f lavfi -i "$(tone 440 2)" "$@"; }
video $h264 -c:a ac3 -b:a 64k picture.ts
video $h264 -c:a ac3 -b:a 64k picture.m2ts
video $h264 -c:a aac picture.m4v
video $h264 -c:a aac picture.3gp
video -c:v mpeg2video -c:a mp2 -b:a 64k picture.vob
video -c:v wmv2 -c:a wmav2 picture.wmv
video -c:v flv1 -c:a libmp3lame picture.flv
rm -r "$t"
