import type { Album, Photo } from '../types';
import type { SiteSettings } from '../settings';
import { Shell } from './layout';
import { imgPath, orientationOf, photoName, splitTags } from '../view';

export interface CatAlbum extends Album {
  cover_id: number | null;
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

export interface CategorySet extends CatAlbum {
  walls: WallCard[];
}

/** 卡片方向：壁纸自己的方向优先，其次看所属类目 */
function cardDir(p: WallCard): 'mobile' | 'desktop' {
  if (p.orientation === 'mobile' || p.orientation === 'desktop') return p.orientation;
  return orientationOf({ orientation: p.orientation, category: p.album_category });
}

/** 壁纸卡片：始终完整显示原比例图片 */
function WallCards(props: { walls: WallCard[]; lazy: boolean }) {
  const { walls, lazy } = props;
  return (
    <>
      {walls.map((p, i) => {
        const dir = cardDir(p);
        const name = photoName(p.album_title, p.seq, i + 1);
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
            title={`${p.title || name}${p.w && p.h ? ` · ${p.w}×${p.h}` : ''}${tags ? ' · ' + tags : ''}`}
          >
            <img
              src={imgPath(p)}
              alt={name}
              width={p.w || undefined}
              height={p.h || undefined}
              loading={lazy && i > 5 ? 'lazy' : 'eager'}
              decoding="async"
              draggable="false"
            />
            <span class="wall-info">
              <span class="wall-name">{name}</span>
              <span class="wall-meta">{p.w && p.h ? `${p.w}×${p.h}` : ''}</span>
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
  sets: CategorySet[];
  q: string;
  page: number;
  totalPages: number;
  total: number;
}) {
  const { settings, cat, sets, q, page, totalPages, total } = props;
  const catText = cat === 'desktop' ? '电脑壁纸' : '手机壁纸';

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
        description: `${settings.siteName} · ${catText}`,
        bodyClass: `page-home page-cat-${cat}`,
        cat,
      }}
    >
      <main class="home cat-home">
        <section class="cat-hero">
          <h1 class="cat-hero-title">{catText}</h1>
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

        {sets.length === 0 ? (
          <div class="empty">
            {q ? (
              <p>没有找到「{q}」相关的{catText}，换个词试试。</p>
            ) : (
              <p>
                还没有{catText}套集，去 <a href="/admin">后台</a> 创建一个吧。
              </p>
            )}
          </div>
        ) : (
          <div class="wall-sets">
            {sets.map((set) => {
              const href = `/a/${encodeURIComponent(set.slug)}`;
              const tags = splitTags(set.tags);
              return (
                <section class="wall-set">
                  <header class="wall-set-head">
                    <div class="wall-set-copy">
                      <h2 class="wall-set-title">{set.title}</h2>
                      {tags.length ? (
                        <div class="wall-set-tags">
                          {tags.map((tag) => (
                            <a class="wall-tag tag" href={`/search?q=${encodeURIComponent(tag)}`}>
                              #{tag}
                            </a>
                          ))}
                        </div>
                      ) : null}
                      {set.description ? <p class="wall-set-desc">{set.description}</p> : null}
                    </div>
                    <a class="wall-set-link" href={href}>查看套集</a>
                  </header>
                  <div class={`wall-grid wall-${cat}`}>
                    <WallCards walls={set.walls} lazy={settings.lazy} />
                  </div>
                </section>
              );
            })}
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
