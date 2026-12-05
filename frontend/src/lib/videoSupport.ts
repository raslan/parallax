/**
 * Whether this browser can play HEVC tagged `hev1` in an MP4. Apple's play only the `hvc1` tag, so
 * the server converts such a file for them. The answer changes nothing else: audio or a container
 * a browser cannot play is converted for every browser.
 */
export function playsHev1(): boolean {
  const type = 'video/mp4; codecs="hev1.2.4.L120.B0"';
  return document.createElement("video").canPlayType(type) !== "";
}
