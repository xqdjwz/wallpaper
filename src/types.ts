export interface Env {
  DB: D1Database;
  BUCKET: R2Bucket;
  ASSETS: Fetcher;
  ADMIN_PASSWORD?: string;
  SESSION_SECRET?: string;
}

export interface Album {
  id: number;
  slug: string;
  title: string;
  description: string;
  cover_key: string | null;
  kind: string;
  category: string;
  tags: string;
  price: number;
  views: number;
  sort: number;
  visible: number;
  created_at: number;
  photo_count?: number;
}

export interface Photo {
  id: number;
  album_id: number;
  hash: string | null;
  w: number;
  h: number;
  size: number;
  orig_key: string | null;
  disp_key: string | null;
  poster_key: string;
  title: string;
  mime: string;
  media: string;
  orientation: string;
  tags: string;
  duration: number;
  source: string;
  ext_url: string | null;
  tg_chat: string | null;
  tg_msg: number | null;
  tg_file: string | null;
  views: number;
  downloads: number;
  favs: number;
  sort: number;
  seq: number;
  visible: number;
  created_at: number;
}

export interface Order {
  id: number;
  out_trade_no: string;
  album_id: number | null;
  channel: string;
  subject: string;
  amount: number;
  currency: string;
  status: string;
  buyer: string | null;
  txn_id: string | null;
  raw: string | null;
  created_at: number;
  paid_at: number | null;
}
