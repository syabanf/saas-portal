---
title: PRD Reddie Portal (account.reddie.id + admin.reddie.id)
created: 2026-12-07
status: draft v1 (menunggu persetujuan owner)
owner: WIT.ID / Reddie
design: docs/superpowers/specs/2026-12-07-reddie-paas-portal-design.md
---

# PRD: Reddie Portal

## 1. Ringkasan

Reddie Portal adalah satu pintu untuk membeli, mencoba, membayar, dan membuka semua produk Reddie.
Pelanggan cukup punya satu akun Reddie. Dari portal ia mengelola organisasi, anggota tim, langganan,
add-on, invoice, dan pembayaran, lalu membuka Reddie Agent atau Reddie OS ERP tanpa login ulang. Tim WIT
memakai konsol admin untuk mengatur katalog, harga, pelanggan, dan penagihan.

Dasar keputusan teknis ada di dokumen desain (lihat frontmatter). PRD ini menjelaskan **apa** yang
dibangun dan untuk siapa. Desain menjelaskan **bagaimana** sistemnya tersambung.

## 2. Masalah

1. Tiap produk punya pendaftaran, trial, dan akun sendiri, jadi pelanggan yang memakai Agent dan ERP harus
   mengelola dua akun.
2. Ada dua daftar harga yang bertabrakan (reddie.id vs wizard ERP di Agentic), sehingga calon pelanggan
   bingung dan sales harus menjelaskan manual.
3. Belum ada penagihan otomatis: invoice, pengingat, suspend, dan perpanjangan masih manual.
4. Menambah produk baru (Finance, PM, BI) berarti membangun ulang pendaftaran dan penagihan.

## 3. Tujuan dan ukuran sukses

| Tujuan | Ukuran (target 3 bulan setelah fase 1 rilis) |
|---|---|
| Pelanggan bisa daftar sampai bayar tanpa tim WIT | ≥ 80% langganan Starter/Pro dibuat tanpa campur tangan admin |
| Satu akun untuk semua app | 100% login Agent dan ERP pelanggan baru lewat portal |
| Penagihan otomatis | 0 invoice reguler dibuat manual; dunning berjalan tanpa operator |
| Trial menjadi pelanggan | Konversi trial → bayar terukur per app (baseline diukur bulan pertama) |
| Tidak mengganggu yang sudah jalan | 0 insiden production erpos/Agentic akibat integrasi portal |

## 4. Pengguna

| Persona | Siapa | Kebutuhan utama |
|---|---|---|
| **Owner organisasi** | Pemilik bisnis yang mendaftar | Coba produk, pilih paket, bayar, lihat invoice, tambah add-on |
| **Admin organisasi** | Orang kepercayaan owner (finance/IT) | Undang anggota, atur akses per app, kelola tagihan |
| **Member** | Karyawan pelanggan | Login sekali, buka app yang diizinkan, tahu siapa yang harus dihubungi kalau app terkunci |
| **Admin platform (WIT)** | Tim ops/finance/sales WIT | Atur katalog dan harga, buat penawaran custom, pantau pembayaran, tangani pelanggan bermasalah |
| **Sales WIT** | Tim penjualan | Buat penawaran Enterprise/Bundle dengan harga khusus |

Di luar scope: HG Chat Center (agents.herrygunawan.com) dan semua penggunanya.

## 5. Scope per fase

| Fase | Isi | Selesai bila |
|---|---|---|
| **1. Portal + billing + Agent** | Backend `apps/api`, login (email + Google), organisasi, member, katalog, trial, checkout Xendit, invoice + PPN, dunning, konsol admin, Reddie Agent tersambung (SSO, provisioning, kuota) | Pelanggan baru bisa daftar → trial Agent → bayar Starter/Pro → pakai Agent dengan satu login |
| **2. ERP** | Reddie OS ERP tersambung (SSO, provisioning holding/company, modul + kuota dari paket) | Pelanggan bisa trial dan beli paket ERP dari portal |
| **3. Bundle + migrasi** | Bundle Agent + ERP via sales, migrasi akun trial dan pelanggan berbayar lama, login lama dimatikan bertahap | Semua pelanggan aktif dikelola dari portal |

## 6. User stories dan acceptance criteria

Format: **ID - cerita**, lalu kriteria terima. Fase ditulis di tanda kurung.

### 6.1 Akun dan login
- **US-01 (1) - Daftar.** Sebagai calon pelanggan, saya daftar dengan nama, email, nomor HP, dan nama
  bisnis, atau dengan Google, supaya bisa langsung mencoba.
  - Email harus diverifikasi sebelum organisasi dibuat. Link verifikasi berlaku 24 jam.
  - Email yang sudah terdaftar diarahkan ke login, tidak membuat akun ganda.
  - Formulir di reddie.id mengirim ke portal. Batas 10 pendaftaran per jam per IP.
- **US-02 (1) - Login sekali.** Sebagai member, saya login di portal lalu membuka Agent/ERP tanpa login lagi.
  - Klik kartu app di launcher langsung membuka app dalam keadaan sudah login.
  - Logout di portal mengakhiri sesi di semua app paling lambat 15 menit, atau langsung lewat webhook.
- **US-03 (1/2) - Tautkan akun lama.** Sebagai pengguna lama Agent/ERP, saya menautkan akun lama ke akun
  Reddie dengan membuktikan login lama sekali.
  - Tautan hanya dibuat bila email sudah terverifikasi **dan** login lama berhasil.
  - Email yang punya beberapa company erpos memilih company saat menautkan.
- **US-04 (1) - Lupa password, ganti password, ganti email.** Alur standar dengan verifikasi email.

### 6.2 Organisasi dan anggota
- **US-10 (1) - Profil organisasi.** Owner mengisi nama legal, NPWP, alamat penagihan, dan email finance.
  Data ini tercetak di invoice.
- **US-11 (1) - Undang anggota.** Admin mengundang lewat email, memilih peran (owner/admin/member) dan app
  yang boleh dibuka.
  - Undangan berlaku 7 hari, bisa diperbarui (link lama jadi tidak berlaku).
  - Jumlah anggota yang punya akses app tidak boleh melebihi kuota user app itu. Tombol undang menampilkan
    sisa kuota dan tawaran add-on bila penuh.
- **US-12 (1) - Atur akses.** Admin mencabut atau memberi akses app per anggota. Pencabutan berlaku langsung
  (webhook `member.access_revoked`).
- **US-13 (1) - App terkunci.** Member yang tidak punya akses, atau app-nya suspended, melihat alasannya dan
  kontak admin organisasinya.

### 6.3 Katalog, trial, dan langganan
- **US-20 (1) - Lihat harga.** Calon pelanggan melihat paket per app dan bundle, dengan pilihan
  bulanan/tahunan (label "hemat s.d. 20%").
  - Paket custom (Agent Enterprise, Bundle) menampilkan "Hubungi Sales".
- **US-21 (1) - Trial.** Owner memulai trial 7 hari per app tanpa pembayaran.
  - Satu kali trial per app per organisasi.
  - Batas trial Agent: 50 pesan/hari, 3 agent.
  - Invoice pertama terbit di hari ke-5 trial. Kalau belum dibayar saat trial berakhir: hanya-baca 7 hari,
    lalu expired.
- **US-22 (1) - Berlangganan.** Owner memilih paket + periode, melihat ringkasan (harga, PPN 11%, total,
  tanggal tagihan berikutnya), lalu membayar.
- **US-23 (1) - Naik paket.** Berlaku langsung, dengan tagihan selisih prorata (harga harian × sisa hari).
- **US-24 (1) - Turun paket / ganti periode.** Terjadwal di akhir periode, bisa dibatalkan sebelum invoice
  periode berikutnya terbit. Data di atas kuota baru tetap terlihat, hanya penambahan baru yang diblokir.
- **US-25 (1) - Add-on.** Owner membeli add-on (+1 agent, +10 user ERP, +100 GB, +outlet/cabang, paket
  pesan AI). Add-on mengikuti periode langganan utama dan ditagih prorata di periode berjalan.
- **US-26 (1) - Batal.** Owner membatalkan perpanjangan. App tetap aktif sampai akhir periode, tanpa refund.
- **US-27 (1) - Pemakaian.** Owner melihat pemakaian vs kuota per app (user, agent, pesan, storage, cabang).
  Bila ≥ 80%, muncul tawaran add-on.

### 6.4 Tagihan dan pembayaran
- **US-30 (1) - Invoice.** Invoice terbit H-7 sebelum periode habis, berisi baris langganan + add-on yang
  jatuh tempo pada tanggal sama, DPP, PPN 11%, total. Penerbit PT WIT (WIT.ID). Bisa diunduh PDF.
- **US-31 (1) - Bayar.** Owner/admin membayar lewat Xendit (VA, QRIS, e-wallet, retail). Halaman instruksi
  menampilkan status live. Setelah lunas, langganan aktif atau diperpanjang dalam ≤ 1 menit setelah
  callback Xendit.
- **US-32 (1) - Telat bayar.** Lewat jatuh tempo → past_due (app jalan, email pengingat); H+3 → grace
  (banner di portal dan di app); H+7 → suspended (hanya-baca; Agent berhenti membalas di semua channel);
  H+30 → expired. Setelah expired 60 hari: data Agent dihapus permanen, data ERP diarsipkan (tidak dihapus).
  Bayar kapan pun sebelum expired langsung memulihkan akses.
- **US-33 (1) - Riwayat.** Daftar invoice dan pembayaran dengan filter status, beserta bukti bayar.
- **US-34 (1) - Notifikasi.** Email (dan WhatsApp bila nomor tersedia) untuk: invoice terbit, H-1 jatuh
  tempo, lunas, past_due, grace, suspended, trial berakhir.

### 6.5 Konsol admin (WIT)
- **US-40 (1) - Katalog.** Admin mengatur app, paket, harga bulanan, diskon tahunan, kuota, add-on, dan
  trial days tanpa deploy. Perubahan harga hanya berlaku untuk periode baru, tidak untuk langganan
  berjalan.
- **US-41 (1) - Pelanggan.** Admin mencari organisasi, melihat langganan, invoice, pembayaran, anggota,
  pemakaian, dan status provisioning per app.
- **US-42 (1) - Tindakan manual.** Admin dapat memperpanjang trial, memberi kredit/diskon, menandai invoice
  lunas manual (dengan alasan), menangguhkan/memulihkan, dan mengulang provisioning yang gagal. Semua masuk
  audit log.
- **US-43 (3) - Penawaran custom.** Sales membuat penawaran Enterprise/Bundle dengan harga khusus per
  organisasi. Setelah diterima, sistem membuat langganan + invoice.
- **US-44 (1) - Aturan dunning.** Admin mengubah angka H-7/H+3/H+7/H+30/60 hari.
- **US-45 (1) - Pantauan.** Dashboard MRR, langganan aktif/trial/past_due, konversi trial, invoice
  belum dibayar, kegagalan webhook/provisioning.
- **US-46 (1) - Integrasi app.** Admin mendaftarkan app baru (nama, URL callback, URL provisioning, secret
  webhook) supaya Finance/PM/BI nanti tinggal ditambahkan.

### 6.6 Integrasi app (Agent fase 1, ERP fase 2)
- **US-50 - Provisioning.** Trial/beli app membuat tenant di app secara otomatis (Agent: workspace di Hermes
  bersama, atau container sendiri untuk Enterprise; ERP: holding + company). Gagal = retry otomatis dan
  terlihat di admin.
- **US-51 - Kuota di app.** App menolak penambahan di atas kuota dengan pesan yang menautkan ke halaman
  add-on portal. App melapor pemakaian ke portal.
- **US-52 - Tetap jalan saat portal down.** User yang sudah login tetap bisa bekerja dengan status
  terakhir yang tersimpan.
- **US-53 - Login lama.** Login lama di Agent dan ERP tetap berfungsi sampai semua akunnya tertaut (fase 3).

### 6.7 Migrasi (fase 3)
- **US-60** Akun trial Agentic dan company trial erpos pindah ke portal, dengan sisa hari trial tetap.
- **US-61** Pelanggan berbayar lama pindah dengan harga dan tanggal tagihan lama (daftar dari owner).
- **US-62** Company internal Aapex dan semua data HG tidak ikut. Script punya dry-run dan bisa diulang aman.

## 7. Katalog awal (angka sementara, diubah di admin)

| App | Paket | Bulanan | Kuota kunci |
|---|---|---|---|
| Reddie Agent | Starter | Rp1.000.000 | 1 agent |
| Reddie Agent | Pro | Rp2.000.000 | 5 agent, integrasi API/Telegram |
| Reddie Agent | Enterprise | Hubungi Sales | 10+ agent, SSO, SLA, container sendiri |
| Reddie OS ERP | Basic | Rp499.000 | 10 user, modul Lite, 50 GB |
| Reddie OS ERP | Standard | Rp1.999.000 | 50 user, Finance/CRM/HR/Inventory/Procurement, 500 GB |
| Reddie OS ERP | Pro | Rp5.999.000 | 250 user, Full ERP, multi branch, API |
| Bundle | Agent + ERP | Hubungi Sales (mulai Rp24.999.000) | unlimited user, multi company, white label |

Tahunan = 12 × bulanan × (1 − diskon paket, default 20%). Harga belum termasuk PPN 11%.

## 8. UI dan desain

### 8.1 Bahasa desain: WIT console v2
Portal dan admin memakai **WIT house style v2** (skill `wit-code-agent-2`). Pilihan versi 2 adalah
keputusan planner, karena v2 dibuat untuk konsol finance/operasional seperti ini. Ringkasnya:
- Palet WIT.id: merah `#ED1C24` sebagai **satu-satunya aksen per area** (aksi utama, item aktif, badge
  overdue), ink `#101112` untuk struktur, kanvas `#F1F0F1`, biru lembut `#83B3EE` untuk callout. Light default
  dengan dark theme lewat token yang sama.
- Font DM Sans. Judul halaman diakhiri titik merah (`Langganan.`). Kode/ID memakai JetBrains Mono
  (`INV-2026-0001`).
- Sidebar putih menempel di kiri: logo Reddie, pemilih organisasi, pencarian, grup menu, kartu promo (upgrade
  atau add-on), dan footer berisi akun + toggle tema. Di HP sidebar menjadi drawer.
- Kartu `rounded-[24px]`, semua kontrol berbentuk pill, angka tabular, setiap tabel punya filter.
- Semua warna lewat token semantik (`canvas`, `card`, `accent`, `info`, `success`...), tanpa hex di komponen.

### 8.2 Sumber komponen: Kokonut UI → BoardUI → devl
Komponen **tidak dibuat dari nol**. Urutan pencarian (aturan owner, 2026-12-07):

1. **Kokonut UI** (kokonutui.com)
2. kalau tidak ada: **BoardUI** (boardui.com, versi gratis)
3. kalau tidak ada: **devl** (devl.dev)
4. kalau ketiganya tidak punya: shadcn/ui, lalu komponen sendiri sebagai jalan terakhir (keputusan planner)

Fakta yang perlu diketahui (dicek 2026-12-07):
- Ketiganya memakai skema registry shadcn, Tailwind v4, dan React. Semuanya dipasang sebagai **source** ke
  repo (bukan paket npm), lewat `shadcn` CLI:
  - Kokonut: `pnpm dlx shadcn@latest add @kokonutui/<nama> -c ./packages/ui`
  - BoardUI: `npx boardui@latest add <nama> --yes`, atau `https://www.boardui.com/r/<nama>.json`
  - devl: `pnpm dlx shadcn@latest add https://devl.dev/r/<slug>.json`
- Ketiganya juga punya server MCP, jadi worker AI bisa mencari dan memasang komponen langsung.
- **Primitive dasarnya berbeda.** Kokonut memakai shadcn/Radix (sama dengan `packages/ui` sekarang), BoardUI
  memakai React Aria, dan devl memakai coss ui (Base UI). Supaya tidak ada tiga gaya di satu layar:
  - Satu jenis kontrol diambil dari **satu sumber saja** untuk seluruh portal. Contohnya, semua select
    diambil dari BoardUI, bukan sebagian Kokonut dan sebagian devl.
  - Token warna, radius, dan font ketiga library dipetakan ke token WIT di satu file tema.
- Kokonut gratis tidak punya tabel, form, sidebar, atau select. Kekosongan itu diisi BoardUI gratis (Data
  Table, Sidebar, Select, Modal, Settings Modal, Auth Card, Stat Cards). Blok khusus billing diambil dari devl
  (Billing Overview, Pricing Table, Members & Roles, Settings & Plans).
- Akibatnya, **Kokonut UI Pro tidak diperlukan**. Q-PRD-1 tertutup.
- Kokonut kadang memakai `next/link`. Portal memakai Vite + React Router, jadi import itu diganti saat
  pemasangan.

Setiap komponen yang dipasang diberi **re-skin WIT**:
- warna diganti ke token WIT;
- radius dan bentuk pill mengikuti v2;
- animasi dibatasi, dan `prefers-reduced-motion` mematikan semuanya;
- efek dekoratif yang melawan "satu merah per area" dibuang, misalnya gradient warna-warni.

Komponen dipasang ke `packages/ui` supaya dipakai bersama oleh `apps/portal` dan `apps/admin`, lalu
menggantikan komponen lama secara bertahap. Komponen lama yang sudah sesuai domain (`invoice-document`,
`receipt-document`, `stepper`) tetap dipakai.

### 8.3 Peta komponen per layar

| Kebutuhan | Komponen | Sumber |
|---|---|---|
| Pencarian global ⌘K (org, invoice, member) | Command Palette (`action-search-bar`) | Kokonut |
| Menu akun + ganti organisasi + tema | Account Menu (`profile-dropdown`) | Kokonut |
| Toggle tema | Switch Button | Kokonut |
| Tab (Langganan / Invoice / Pembayaran) | Swipe Tabs (`smooth-tab`) | Kokonut |
| Pengaturan bertingkat di HP | Stack Panel | Kokonut |
| Checkout di HP (ringkasan total) | Smooth Drawer | Kokonut |
| Kartu KPI admin (MRR, aktif, overdue) | Metric Card | Kokonut |
| Status integrasi app / webhook 90 hari | Uptime Card | Kokonut |
| Jumlah kursi saat beli add-on user | Team Selector | Kokonut |
| Aksi berbahaya (suspend, hapus member, batal) | Hold Button | Kokonut |
| Konfirmasi bayar | Slide to Confirm | Kokonut |
| Aksi async (simpan, undang, ulang provisioning) | Particle Button (partikel dimatikan) | Kokonut |
| Toast proses (bayar, provisioning) | Promise Toast | Kokonut |
| Error yang bisa dicoba ulang | Inline Alert | Kokonut |
| Daftar kosong | Empty State | Kokonut |
| Notifikasi | Notification Stack | Kokonut |
| Upload logo / dokumen NPWP | File Upload | Kokonut |
| Background halaman daftar/login | Dot Field / Background Paths (monokrom) | Kokonut |
| Sidebar menempel | Sidebar | BoardUI |
| Tabel (invoice, member, org, audit) | Data Table (TanStack) + Table | BoardUI |
| Form: input, select, checkbox, radio, switch, OTP | Input, Select, Checkbox, Radio Card, Switch, Input OTP | BoardUI |
| Dialog, drawer, popover, tooltip | Modal, Drawer, Popover, Tooltip | BoardUI |
| Badge status, status dot, breadcrumb, pagination | Badge, Status Dot, Breadcrumb, Pagination | BoardUI |
| Toggle bulanan/tahunan | Segmented Control | BoardUI |
| Meteran kuota | Meter / Progress | BoardUI |
| Kartu login/daftar | Auth Card | BoardUI |
| Pengaturan akun/organisasi | Settings Modal | BoardUI |
| Baris KPI portal | Stat Cards | BoardUI |
| Pemilih tanggal (filter invoice) | Date Range Picker | BoardUI |
| Ringkasan tagihan + pemakaian | Billing Overview | devl |
| Halaman harga | Pricing Table, Versus Table (bandingkan paket) | devl |
| Ringkasan checkout | Checkout Summary, Checkout | devl |
| Paket & pengaturan langganan | Settings & Plans | devl |
| Anggota & peran, undang tim | Members & Roles, Invite Teammates | devl |
| Kuota habis / bayar gagal | Limit Reached, Payment Failed, Quota Ring | devl |
| Verifikasi email, lupa password | Verify Email, Forgot Password | devl |
| Kupon/kode promo | Coupon Field | devl |
| Input rupiah dan nomor HP | Money Input, Phone Field | devl |
| Admin: pengguna admin, API key & webhook, log webhook | Admin Users, API Keys & Webhooks, Webhook Inspector | devl |
| Admin: filter tabel, simpan tampilan | Filter Bar, Saved Views | devl |
| Grafik admin (MRR, funnel trial → bayar) | Revenue Area, Checkout Funnel (bklit) | devl |
| Dokumen invoice/kwitansi, stepper onboarding | `invoice-document`, `receipt-document`, `stepper` | sudah ada |

### 8.4 Layar utama

**Portal (account.reddie.id)**
1. Daftar / Login / Verifikasi email / Terima undangan
2. Onboarding: profil bisnis → pilih app untuk trial → selesai (checklist)
3. **Beranda/Launcher**: kartu per app (aktif, trial sisa X hari, terkunci + alasan), banner tagihan
4. Harga & Paket: per app + bundle, toggle bulanan/tahunan
5. Checkout: ringkasan → metode bayar → instruksi + status live
6. Langganan: per app (paket, periode, perubahan terjadwal, naik/turun, batal) + add-on
7. Pemakaian: meteran kuota per app
8. Tagihan: daftar invoice, detail, unduh PDF, bayar
9. Anggota: daftar, undang, atur peran dan akses app
10. Organisasi: profil legal, NPWP, alamat, email finance
11. Akun saya: profil, password, akun yang ditautkan

**Admin (admin.reddie.id)**
1. Dashboard (MRR, langganan, konversi, overdue, kesehatan integrasi)
2. Organisasi (daftar + detail lengkap + tindakan manual)
3. Katalog: App, Paket, Add-on, Bundle
4. Langganan, Invoice, Pembayaran
5. Penawaran custom (fase 3)
6. Integrasi app: endpoint, secret, log webhook, provisioning
7. Aturan: dunning, pajak, penerbit invoice
8. Audit log, Pengguna admin (peran: superadmin, finance, sales, support)

Sketsa launcher:
```
┌ sidebar ──────────┐┌──────────────────────────────────────────────┐
│ ◆ Reddie.         ││ Beranda / Launcher                            │
│ [PT Alpha ▾]      ││ Halo, Andi.                                    │
│ 🔍 Cari  ⌘K       ││ ┌ banner info ─ Invoice INV-0012 jatuh tempo 3 hari [Bayar] ┐
│ WORKSPACE         ││ ┌──────────────┐ ┌──────────────┐ ┌──────────┐ │
│ ▌Beranda          ││ │ Reddie Agent │ │ Reddie OS ERP│ │ + App    │ │
│  Langganan        ││ │ Pro · aktif  │ │ Trial 4 hari │ │ lainnya  │ │
│  Tagihan  (1)     ││ │ [Buka →]     │ │ [Buka][Beli] │ │          │ │
│  Anggota          ││ └──────────────┘ └──────────────┘ └──────────┘ │
│ ┌ promo: add-on ┐ ││ Pemakaian: agent 4/5 ███████░ pesan 62% ██████  │
│ ⚙ Settings ◐ Tema ││                                                 │
│ (A) Andi ▾        ││                                                 │
└───────────────────┘└──────────────────────────────────────────────┘
```

### 8.5 Bahasa dan aksesibilitas
- UI dalam Bahasa Indonesia (default) dan Inggris, memakai `packages/i18n` yang sudah ada.
- WCAG 2.2 AA: kontras token sudah AA, fokus terlihat (outline merah), semua aksi bisa lewat keyboard, dan
  animasi mati saat `prefers-reduced-motion`.
- Responsif di 375 / 768 / 1440 px, light + dark.

## 9. Kebutuhan non-fungsional

| Area | Kebutuhan |
|---|---|
| Keamanan | Password bcrypt/argon2, rate limit login/daftar, CSRF, token JWT asimetris 15 menit + JWKS, webhook HMAC + idempotency, callback Xendit diverifikasi, secret tidak pernah di repo, audit log untuk tindakan admin dan uang |
| Keandalan | App tetap jalan saat portal down; outbox + retry untuk webhook/provisioning; job harian idempoten |
| Kinerja | Halaman portal p95 < 1,5 detik; verifikasi token di app tanpa panggilan jaringan |
| Data | Backup harian DB portal; retensi data ERP 10 tahun (arsip); data Agent dihapus 60 hari setelah expired |
| Pajak | PPN 11% di atas DPP, NPWP pelanggan tersimpan, nomor invoice berurutan tanpa celah, e-Faktur manual |
| Operasional | Deploy di REDDIE-SERVER via Cloudflare Tunnel, log terpusat, alarm untuk callback Xendit gagal dan provisioning gagal |
| Tidak mengganggu | Semua perubahan di erpos/Agentic di belakang feature flag, login lama tetap hidup, HG tidak disentuh |

## 10. Dependensi dan risiko

| Risiko | Dampak | Mitigasi |
|---|---|---|
| Akun Xendit sama dengan erpos (Q32 belum pasti) | Callback salah alamat, pembayaran POS terganggu | Prefiks `rp-`, penerusan dari handler erpos hanya ditambah (tidak diubah), uji di dev, verifikasi akun sebelum fase 1 rilis |
| Harga final belum ada | Halaman harga tidak bisa dipublikasikan | Semua harga di admin; rilis publik menunggu angka owner |
| Pemetaan modul ERP per paket belum ada | Fase 2 tertahan | Owner konfirmasi sebelum fase 2 |
| Komponen Kokonut berat animasi | Konsol terasa ramai, kinerja HP turun | Re-skin WIT, matikan efek dekoratif, hormati reduced-motion |
| Kokonut memakai `next/link` | Gagal build di Vite | Ganti ke React Router saat pemasangan |
| Tiga library dengan primitive berbeda (Radix, React Aria, Base UI) | Bundle membesar, gaya dan perilaku keyboard tidak konsisten | Satu jenis kontrol dari satu sumber saja, satu file pemetaan token WIT, audit ukuran bundle per fase |
| RAM REDDIE-SERVER (18/31 GB terpakai) | Container Enterprise per tenant menekan RAM | Hitung kapasitas sebelum menjual Enterprise; container bersama untuk Starter/Pro |

## 11. Pertanyaan terbuka

- ~~Q-PRD-1 - Kokonut UI Pro~~: tertutup. Kebutuhan billing/pricing sudah dipenuhi BoardUI dan devl gratis.
- **Q30** - daftar pelanggan berbayar lama (fase 3).
- **Q32** - kepastian akun Xendit.
- Harga final dan kuota pesan AI per paket.
- Pemetaan modul ERP per paket (sebelum fase 2).

## 12. Di luar scope
HG Chat Center; Reddie Finance/PM/BI (hanya disiapkan); e-Faktur otomatis; auto-debit kartu; billing
per pemakaian otomatis; RBAC di dalam app; aplikasi mobile native portal.
