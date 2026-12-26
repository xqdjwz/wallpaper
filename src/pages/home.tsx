import type { Album, Photo } from '../types';
import type { SiteSettings } from '../settings';
import { Shell } from './layout';
import { fmtDate, fmtViews, imgPath, money, orientationOf, photoName, posterPath } from '../view';

export interface HomeAlbum extends Album {
  cover_id: number | null;
  cover_media?: string | null;
  cover_created_at?: number | null;
  total_views: number;
  has_video?: number;
  video_count?: number;
}

/** 首页：手机壁纸 / 电脑壁纸 两个类目，每个类目直接铺开该方向的壁纸（原比例完整显示，不裁切、不漏黑边） */
export function HomePage(props: {
  settings: SiteSettings;
  albums: HomeAlbum[];
  previews: Record<number, Photo[]>;
  q: string;
  page: number;
  totalPages: number;
  total: number;
}) {
  const { settings, albums, previews, q, page, totalPages, total } = props;

  const groups = [
    { key: 'desktop', title: '电脑壁纸', sub: '横屏高清大图 · 16:9', empty: '还没有电脑壁纸' },
    { key: 'mobile', title: '手机壁纸', sub: '竖屏全屏适配 · 9:16', empty: '还没有手机壁纸' },
  ]
    .map((g) => ({
      ...g,
      albums: albums.filter((a) => orientationOf(a) === g.key),
    }))
    .filter((g) => g.albums.length > 0 || !q);

  const pageHref = (p: number) => {
    const sp = new URLSearchParams();
    if (q) sp.set('q', q);
    if (p > 1) sp.set('page', String(p));
    const qs = sp.toString();
    return qs ? `/?${qs}` : '/';
  };

  return (
    <Shell settings={settings} meta={{ title: settings.siteName, description: settings.siteDesc, bodyClass: 'page-home' }}>
      <main class="home">
        <section class="hero">
          <h1 class="hero-title">{settings.siteName}</h1>
          <p class="hero-sub">{settings.siteDesc}</p>

          <form class="search" method="get" action="/" role="search">
            <svg class="search-icon" viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
              <circle cx="9" cy="9" r="5.6" fill="none" stroke="currentColor" stroke-width="1.5" />
              <path d="M13.2 13.2L17 17" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
            </svg>
            <input
              class="search-input"
              type="search"
              name="q"
              value={q}
              placeholder="搜索壁纸、类目名…"
              autocomplete="off"
              aria-label="搜索"
            />
            <button class="search-btn" type="submit">
              搜索
            </button>
          </form>

          {q ? (
            <p class="search-result">
              搜索「{q}」· {total} 个结果
              <a class="search-clear" href="/">
                清空
              </a>
            </p>
          ) : null}
        </section>

        {albums.length === 0 && !q ? (
          <div class="empty">
            <p>
              还没有壁纸类目，去 <a href="/admin">后台</a> 创建一个吧。
            </p>
          </div>
        ) : albums.length === 0 ? (
          <div class="empty">
            <p>没有找到「{q}」相关的壁纸类目，换个词试试。</p>
          </div>
        ) : (
          groups.map((g) => (
            <section id={`cat-${g.key}`} class={`cat-group cat-${g.key}`} data-cat={g.key}>
              {g.albums.map((a) => {
                const dir = orientationOf(a);
                const list = previews[a.id] ?? [];
                const more = (a.photo_count ?? list.length) > list.length;
                return (
                  <div class="cat-block">
                    <div class="cat-head">
                      <div class="cat-head-text">
                        <h2 class="cat-title">
                          {a.title}
                          <span class="cat-count">{a.photo_count ?? list.length} 张</span>
                        </h2>
                        <p class="cat-sub">
                          {g.sub}
                          <span class="dot">·</span>
                          {fmtDate(a.created_at)}
                          <span class="dot">·</span>
                          {fmtViews(a.total_views)} 浏览
                        </p>
                      </div>
                      <a class="cat-more" href={`/a/${encodeURIComponent(a.slug)}`}>
                        {a.price > 0 ? (
                          <span class="cat-price">{money(a.price)} 解锁全部</span>
                        ) : (
                          <span class="cat-price free">免费下载</span>
                        )}
                        <span class="cat-more-link">查看全部 →</span>
                      </a>
                    </div>

                    {a.description ? <p class="cat-desc">{a.description}</p> : null}

                    {list.length === 0 ? (
                      <p class="empty-soft">
                        {(a.photo_count ?? 0) > 0
                          ? `共 ${a.photo_count} 张，付费解锁后查看全部。`
                          : '这个类目还没有壁纸，去后台「上传壁纸」加一些吧。'}
                      </p>
                    ) : (
                      <div class={`wall-grid wall-${dir}`}>
                        {list.map((p, i) => (
                          <a
                            class={`wall-item wall-${dir}`}
                            href={`/a/${encodeURIComponent(a.slug)}#p${p.id}`}
                            title={`${p.title || photoName(a.title, p.seq, i + 1)}${p.w && p.h ? ` · ${p.w}×${p.h}` : ''}`}
                          >
                            {p.media === 'video' ? (
                              <>
                                <img
                                  src={posterPath(p)}
                                  alt={p.title || photoName(a.title, p.seq, i + 1)}
                                  width={p.w || undefined}
                                  height={p.h || undefined}
                                  loading={settings.lazy && i > 5 ? 'lazy' : 'eager'}
                                  decoding="async"
                                  draggable="false"
                                />
                                <span class="wall-live">动态</span>
                              </>
                            ) : (
                              <img
                                src={imgPath(p)}
                                alt={p.title || photoName(a.title, p.seq, i + 1)}
                                width={p.w || undefined}
                                height={p.h || undefined}
                                loading={settings.lazy && i > 5 ? 'lazy' : 'eager'}
                                decoding="async"
                                draggable="false"
                              />
                            )}
                          </a>
                        ))}
                        {more ? (
                          <a class="wall-more" href={`/a/${encodeURIComponent(a.slug)}`}>
                            <span class="wall-more-num">{a.photo_count}</span>
                            <span class="wall-more-text">张壁纸</span>
                            <span class="wall-more-link">查看全部 →</span>
                          </a>
                        ) : null}
                      </div>
                    )}
                  </div>
                );
              })}
              {g.albums.length === 0 ? (
                <div class="cat-block">
                  <div class="cat-head">
                    <div class="cat-head-text">
                      <h2 class="cat-title">{g.title}</h2>
                      <p class="cat-sub">{g.sub}</p>
                    </div>
                  </div>
                  <p class="empty-soft">{g.empty}</p>
                </div>
              ) : null}
            </section>
          ))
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
