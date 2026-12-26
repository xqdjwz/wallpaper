import type { Album, Photo } from '../types';
import type { SiteSettings } from '../settings';
import { Shell } from './layout';
import { fmtViews, imgPath, money, orientationOf, photoName, posterPath } from '../view';

export interface CatAlbum extends Album {
  cover_id: number | null;
  cover_media?: string | null;
  cover_created_at?: number | null;
  total_views: number;
  photo_count: number;
}

/** 壁纸卡片数据（首页 / 搜索网格用） */
export interface WallCard extends Photo {
  album_slug: string;
  album_title: string;
  album_price: number;
  album_category?: string;
}

/** 卡片方向：壁纸自己的方向优先，其次看所属类目 */
function cardDir(p: WallCard): 'mobile' | 'desktop' {
  if (p.orientation === 'mobile' || p.orientation === 'desktop') return p.orientation;
  return orientationOf({ orientation: p.orientation, category: p.album_category });
}

/** 壁纸卡片（首页类目网格与搜索结果共用）：原比例完整显示，不裁切不留黑边 */
function WallCards(props: { walls: WallCard[]; lazy: boolean }) {
  const { walls, lazy } = props;
  return (
    <>
      {walls.map((p, i) => {
        const dir = cardDir(p);
        const name = p.title || photoName(p.album_title, p.seq, i + 1);
        const href = `/a/${encodeURIComponent(p.album_slug)}?w=${p.id}`;
        const tags = String(p.tags || '')
          .split(',')
          .filter(Boolean)
          .map((t) => '#' + t)
          .join(' ');
        return (
          <a
            class={`wall-item wall-${dir}`}
            href={href}
            title={`${name}${p.w && p.h ? ` · ${p.w}×${p.h}` : ''}${tags ? ' · ' + tags : ''}`}
          >
            {p.media === 'video' ? (
              <>
                <img
                  src={posterPath(p)}
                  alt={name}
                  width={p.w || undefined}
                  height={p.h || undefined}
                  loading={lazy && i > 5 ? 'lazy' : 'eager'}
                  decoding="async"
                  draggable="false"
                />
                <span class="wall-live">动态</span>
              </>
            ) : (
              <img
                src={imgPath(p)}
                alt={name}
                width={p.w || undefined}
                height={p.h || undefined}
                loading={lazy && i > 5 ? 'lazy' : 'eager'}
                decoding="async"
                draggable="false"
              />
            )}
            <span class="wall-info">
              <span class="wall-name">{name}</span>
              <span class="wall-meta">
                {p.w && p.h ? `${p.w}×${p.h}` : ''}
                {p.media === 'video' ? ' · 动态' : ''}
              </span>
            </span>
          </a>
        );
      })}
    </>
  );
}

/** 搜索框（类目页与搜索页共用） */
function SearchBox(props: { q: string; placeholder: string }) {
  return (
    <form class="search cat-search" method="get" action="/search" role="search">
      <svg class="search-icon" viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
        <circle cx="9" cy="9" r="5.6" fill="none" stroke="currentColor" stroke-width="1.5" />
        <path d="M13.2 13.2L17 17" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
      </svg>
      <input
        class="search-input"
        type="search"
        name="q"
        value={props.q}
        placeholder={props.placeholder}
        autocomplete="off"
        aria-label="搜索壁纸"
      />
      <button class="search-btn" type="submit">
        搜索
      </button>
    </form>
  );
}

/**
 * 首页 / 类目页：一次只展示一个类目（手机壁纸 或 电脑壁纸），
 * 置顶菜单栏切换，不再是电脑壁纸下面又堆一段手机壁纸。
 */
export function HomePage(props: {
  settings: SiteSettings;
  cat: 'mobile' | 'desktop';
  album: CatAlbum | null;
  walls: WallCard[];
  q: string;
  page: number;
  totalPages: number;
  total: number;
}) {
  const { settings, cat, album, walls, q, page, totalPages, total } = props;
  const catText = cat === 'desktop' ? '电脑壁纸' : '手机壁纸';
  const catSub = cat === 'desktop' ? '横屏高清 · 4K / 2K 大图' : '竖屏全屏 · 高清适配';

  const pageHref = (p: number) => {
    const sp = new URLSearchParams();
    if (q) sp.set('q', q);
    if (p > 1) sp.set('page', String(p));
    const qs = sp.toString();
    const base = cat === 'desktop' ? '/desktop' : '/';
    return qs ? `${base}?${qs}` : base;
  };

  return (
    <Shell
      settings={settings}
      meta={{
        title: catText,
        description: `${settings.siteName} · ${catSub}`,
        bodyClass: `page-home page-cat-${cat}`,
        cat,
      }}
    >
      <main class="home cat-home">
        <section class="cat-hero">
          <div class="cat-hero-text">
            <p class="cat-kicker">{catSub}</p>
            <h1 class="cat-hero-title">{album?.title || catText}</h1>
            <p class="cat-hero-meta">
              {album ? (
                <>
                  {album.photo_count} 张
                  <span class="dot">·</span>
                  {fmtViews(album.total_views)} 浏览
                  <span class="dot">·</span>
                  {album.price > 0 ? (
                    <span class="cat-price">{money(album.price)} 解锁全部</span>
                  ) : (
                    <span class="cat-price free">免费下载</span>
                  )}
                </>
              ) : (
                catSub
              )}
            </p>
            {album?.description ? <p class="cat-hero-desc">{album.description}</p> : null}
          </div>

          <SearchBox q={q} placeholder={`搜索${catText}的名称、标题、标签…`} />
        </section>

        {q ? (
          <p class="search-result">
            搜索「{q}」· {total} 个结果
            <a class="search-clear" href={cat === 'desktop' ? '/desktop' : '/'}>
              清空
            </a>
          </p>
        ) : null}

        {walls.length === 0 ? (
          <div class="empty">
            {q ? (
              <p>没有找到「{q}」相关的{catText}，换个词试试。</p>
            ) : album && album.photo_count > 0 ? (
              <>
                <p>
                  共 {album.photo_count} 张{catText}，付费解锁后查看全部。
                </p>
                <a class="btn" href={`/a/${encodeURIComponent(album.slug)}`}>
                  去解锁
                </a>
              </>
            ) : (
              <p>
                还没有{catText}，去 <a href="/admin">后台</a> 上传一些吧。
              </p>
            )}
          </div>
        ) : (
          <div class={`wall-grid wall-${cat}`}>
            <WallCards walls={walls} lazy={settings.lazy} />
          </div>
        )}

        {totalPages > 1 ? (
          <nav class="page-nav">
            {page > 1 ? (
              <a class="btn ghost" href={pageHref(page - 1)}>
                ← 上一页
              </a>
            ) : (
              <span class="btn ghost disabled">← 上一页</span>
            )}
            <span class="page-nav-info">
              第 {page} / {totalPages} 页
            </span>
            {page < totalPages ? (
              <a class="btn ghost" href={pageHref(page + 1)}>
                下一页 →
              </a>
            ) : (
              <span class="btn ghost disabled">下一页 →</span>
            )}
          </nav>
        ) : null}
      </main>
    </Shell>
  );
}

/** 全站搜索结果页：按壁纸名称、标题、标签搜索，手机壁纸与电脑壁纸都会出现 */
export function SearchPage(props: { settings: SiteSettings; q: string; walls: WallCard[]; total: number }) {
  const { settings, q, walls, total } = props;
  return (
    <Shell
      settings={settings}
      meta={{
        title: q ? `搜索 ${q}` : '搜索',
        description: `${settings.siteName} 壁纸搜索`,
        bodyClass: 'page-home page-search',
        noindex: true,
      }}
    >
      <main class="home cat-home">
        <section class="cat-hero">
          <div class="cat-hero-text">
            <p class="cat-kicker">全站搜索</p>
            <h1 class="cat-hero-title">{q ? `「${q}」` : '搜索壁纸'}</h1>
            <p class="cat-hero-meta">
              {q ? (
                <>
                  共 {total} 张壁纸
                  <span class="dot">·</span>
                  按名称、标题、标签匹配
                </>
              ) : (
                '输入关键词，支持壁纸名称、标题与标签'
              )}
            </p>
          </div>
          <SearchBox q={q} placeholder="搜索名称、标题、标签…" />
        </section>

        {q && walls.length === 0 ? (
          <div class="empty">
            <p>没有找到「{q}」相关的壁纸，换个关键词或标签试试。</p>
          </div>
        ) : walls.length === 0 ? (
          <div class="empty">
            <p>输入关键词开始搜索，例如「星空」「二次元」「4K」。</p>
          </div>
        ) : (
          <>
            <div class="wall-grid wall-search">
              <WallCards walls={walls} lazy={settings.lazy} />
            </div>
            {total > walls.length ? (
              <p class="search-more">
                共 {total} 张，只显示前 {walls.length} 张，换个更精确的关键词试试。
              </p>
            ) : null}
          </>
        )}
      </main>
    </Shell>
  );
}
