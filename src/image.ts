/**
 * 从图片字节里读出宽高（JPEG / PNG / WebP / GIF），不用解码整张图。
 * AVIF 结构复杂，读不出时返回 null，前端会退回站点标准比例。
 */
export function imageSize(b: Uint8Array): { w: number; h: number } | null {
  if (b.length < 24) return null;

  // PNG
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) {
    const w = ((b[16] << 24) | (b[17] << 16) | (b[18] << 8) | b[19]) >>> 0;
    const h = ((b[20] << 24) | (b[21] << 16) | (b[22] << 8) | b[23]) >>> 0;
    return w > 0 && h > 0 ? { w, h } : null;
  }

  // GIF
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) {
    const w = b[6] | (b[7] << 8);
    const h = b[8] | (b[9] << 8);
    return w > 0 && h > 0 ? { w, h } : null;
  }

  // WebP
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45) {
    const fmt = String.fromCharCode(b[12], b[13], b[14], b[15]);
    if (fmt === 'VP8 ' && b[23] === 0x9d && b[24] === 0x01 && b[25] === 0x2a) {
      const w = (b[26] | (b[27] << 8)) & 0x3fff;
      const h = (b[28] | (b[29] << 8)) & 0x3fff;
      return w > 0 && h > 0 ? { w, h } : null;
    }
    if (fmt === 'VP8L' && b[20] === 0x2f) {
      const b0 = b[21];
      const b1 = b[22];
      const b2 = b[23];
      const b3 = b[24];
      const w = 1 + (((b1 & 0x3f) << 8) | b0);
      const h = 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6));
      return { w, h };
    }
    if (fmt === 'VP8X') {
      const w = 1 + (b[24] | (b[25] << 8) | (b[26] << 16));
      const h = 1 + (b[27] | (b[28] << 8) | (b[29] << 16));
      return { w, h };
    }
  }

  // JPEG
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i < b.length - 9) {
      if (b[i] !== 0xff) {
        i++;
        continue;
      }
      const marker = b[i + 1];
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        i += 2;
        continue;
      }
      const len = (b[i + 2] << 8) | b[i + 3];
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        const h = (b[i + 5] << 8) | b[i + 6];
        const w = (b[i + 7] << 8) | b[i + 8];
        return w > 0 && h > 0 ? { w, h } : null;
      }
      if (len <= 0) break;
      i += 2 + len;
    }
  }

  return null;
}

/** 远程图片：只取前 128KB 就够读到尺寸了 */
export async function remoteImageSize(url: string): Promise<{ w: number; h: number } | null> {
  try {
    const res = await fetch(url, { headers: { range: 'bytes=0-131071' } });
    if (!res.ok && res.status !== 206) return null;
    const buf = new Uint8Array(await res.arrayBuffer());
    return imageSize(buf.subarray(0, 262144));
  } catch {
    return null;
  }
}

/** 抓图时的请求头：带上来源页 referer，绕开常见防盗链 */
export function downloadHeaders(url: string): Record<string, string> {
  let origin = '';
  try {
    origin = new URL(url).origin;
  } catch {
    /* ignore */
  }
  return {
    'user-agent':
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36',
    accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
    referer: origin ? origin + '/' : '',
    'accept-language': 'zh-CN,zh;q=0.9,en;q=0.8',
  };
}
