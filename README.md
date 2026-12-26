# 星河壁纸 · Cloudflare 壁纸发卡网站

基于 Photobook 改造，跑在 Cloudflare Workers 上的壁纸站：**手机壁纸 / 电脑壁纸** 两个类目、后台批量上传、原比例完整展示（不裁切、上下不漏黑边）、一键下载原图、可选付费解锁与订单管理。

技术栈：Hono + Workers + D1 + R2 + Workers Assets，无前端框架、无构建工具，零依赖打包。

---

## 功能对照

| 需求 | 实现 |
| --- | --- |
| 手机壁纸 / 电脑壁纸 2 个类目 | `albums.category = mobile / desktop`，首页固定按两大类目分组；类目页 `/a/:slug` 列出该类目全部壁纸 |
| 壁纸完美呈现，上下不漏黑边 | 每张壁纸按自身宽高 `width/height` + `width:100%; height:auto` 铺满容器，原比例完整显示，不再用 `100dvh` 固定高度，壁纸外没有任何黑框 |
| 手机壁纸（竖屏） | 详情页居中显示、宽度上限 560px，圆角卡片；图片本身不裁切 |
| 电脑壁纸（横屏） | 详情页全宽铺满，原比例完整显示 |
| 上传时自动归类 | 后台「上传壁纸」按图片实际宽高自动分到手机 / 电脑类目（竖图→手机，横图→电脑）；类目不存在时自动创建；也可在「壁纸管理」里手动「改方向」 |
| 上传时打水印（文字 + 位置） | 浏览器 canvas 烧录，9 个位置、透明度、字号、颜色、阴影可调（默认关闭，壁纸站一般不需要） |
| 照片去重 | 原图 SHA-256 唯一索引 + 视觉指纹，重复的返回 `duplicate` 跳过 |
| 压缩格式 | WebP / JPEG / AVIF + 质量 + 最大宽度，浏览器端压缩后再上传 |
| 一键下载原图 | 每张壁纸右下角下载按钮 → `/w/:id/:token`（带 `Content-Disposition: attachment`） |
| 付费类目 / 发卡 | 类目价格 > 0 即付费：免费试看 N 张，支付宝当面付 / 彩虹易支付 / HashPay 扫码解锁，订单后台管理 |
| 防复制 / 防下载 | 禁右键、禁拖拽、禁选择、页面叠水印、可开防盗链（默认关闭，壁纸站允许下载） |
| 懒加载 | 原生 `loading="lazy"`，首屏前 6 张 eager；后台可关 |
| 图片采集 | `/api/admin/scrape` 解析页面（`og:image`、`<img>`、`data-src`），经 Worker 代理下载后走同一压缩流程 |
| 外链 / R2 / Telegram 三种来源 | 后台上传 / 采集外链 / 频道发图自动入库 |
| 首页搜索 / 浏览量 / 分页 | `/?q=关键词`；卡片显示浏览量（`/api/v/:slug` 上报）；`paging.photoPageSize`、`paging.albumPageSize` 可配 |
| 日夜模式 | 页面右侧悬浮按钮：切换日 / 夜主题（记住选择）+ 回到顶部 + 到底部 |
| 后台 | `/admin`：壁纸分类、壁纸管理、上传壁纸、壁纸采集、订单、支付配置、Telegram、备份、站点设置 |

---

## 一、部署到 Cloudflare

```bash
npm install
npx wrangler login          # 浏览器里登录 Cloudflare

# 1) 建 R2 桶与 D1 数据库
npx wrangler r2 bucket create wallpaper
npx wrangler d1 create wallpaper
#   把输出的 database_id 填进 wrangler.jsonc 的 d1_databases[0].database_id

# 2) 建表（单文件全量，新建库一次即可）
npm run db:remote

# 3) 部署
npm run deploy
```

首次访问 `https://<你的域名>/admin`，默认账号 **admin / admin123**，登录后立刻在「站点设置」里改密码。

> 建议给 Worker 绑定自定义域名（`wrangler.jsonc` 里的 `routes` 注释处），支付回调必须是 https 域名。
> **不要把 R2 桶开成公共访问**：所有壁纸都经 `/i/:id` 代理输出，源站 key 不会暴露。

### 推送到 GitHub

仓库地址：`https://github.com/Museumss/wallpaper`（首次推送前先在 GitHub 建同名仓库）

```bash
git remote add origin https://github.com/Museumss/wallpaper.git
git add -A && git commit -m "Wallpaper site"
git push -u origin main
```

### 本地开发

```bash
cp .dev.vars.example .dev.vars
npm run db:local
npm run dev           # http://127.0.0.1:8788
```

---

## 二、壁纸从哪来

**1. 本地上传 / 拖拽**：后台「上传壁纸」，一次几十张，浏览器先压缩 / 打水印（如开启）再上传；按图片方向自动分到手机 / 电脑类目。

**2. 外链**：采集时选「仅存外链」，不占 R2 存储；壁纸经 Worker 代理输出（隐藏源地址、可防盗链）。

**3. Telegram 频道 / 群**：
1. @BotFather 建机器人拿 Token；
2. 把机器人拉进频道，设为管理员（给「删除消息」权限）；
3. 后台「Telegram」填 Token 与频道 ID（`-100...` 或 `@channel`），保存后点「注册 webhook」；
4. 往频道发图即自动入库。配图说明写 `#类目别名` 指定类目，写 `#ignore` 跳过。

---

## 三、目录结构

```
src/
  index.tsx          Worker 入口、路由装配、后台页面、cron
  routes/site.tsx    首页、类目页、壁纸输出 /i/:id、下载 /w/:id、浏览量、sitemap
  routes/admin.ts    后台 API：类目 / 壁纸 / 上传 / 采集 / 设置 / 订单 / Telegram
  routes/pay.ts      下单、轮询、三种支付通知与返回
  routes/tg.ts       Telegram webhook（频道发图 → 入库）
  pay/               alipay.ts / epay.ts / hashpay.ts
  photos.ts          删除同步、R2/Telegram 核对
  pages/             layout / home / album / admin（服务端渲染）
  settings.ts        站点设置（默认值 + 深合并 + 存 D1）
  view.ts            壁纸地址、方向判断、格式化工具
  util.ts            WebCrypto：SHA-256、HMAC、MD5、RSA 签名验签、Base64
public/
  styles.css         前台样式（壁纸网格、类目页、下载按钮）
  admin.css          后台样式
  admin.js           后台单页逻辑（含浏览器端压缩 / 水印 / 自动归类）
  pay.js             付费页下单与二维码轮询
  vendor/qrcode.js   二维码生成（MIT）
migrations/0001_init.sql（全量）
```

## 四、注意事项

- 单张上传上限 25MB（Workers 请求体限制内）。
- 「保留原图」关掉后只存压缩图，就不能再重做水印；默认开启。
- 壁纸方向：上传时按图片宽高判断并存进 `photos.orientation`；首页按类目的 `category` 分组，类目页里的每张壁纸仍按自身宽高比例显示，混着传也不会变形。
- 付费类目未解锁时，`/i/` 与 `/w/` 只放行前 `pay.freeCount` 张试看，其余直链返回 404。
- 防复制只能提高门槛，浏览器端没有任何方案能真正阻止截图。
