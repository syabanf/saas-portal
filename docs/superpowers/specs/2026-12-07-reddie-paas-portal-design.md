---
title: Reddie PaaS Portal (SaaS Gate) design
created: 2026-12-07
status: final draft (menunggu persetujuan owner)
owner: WIT.ID / Reddie
---

# Reddie PaaS Portal: design

## 1. Intent dan alasan

WIT menjual beberapa produk Reddie: **Reddie Agent** (repo `reddieagentic`, console AI agent di
`agenticreddie.reddie.id`) dan **Reddie OS ERP** (repo `erpos`). Saat ini tiap produk punya
pendaftaran, trial, akun, dan status tenant sendiri, dan ada dua daftar harga yang bertabrakan
(reddie.id: Starter/Pro/Enterprise untuk Agent; wizard ERP di Agentic: Basic/Standard/Pro/Beast).

Repo `saas-portal` ("SaaS Gate") akan dikembangkan menjadi **satu portal pusat** yang:

- menjual produk Reddie ke pelanggan luar secara **self-service**, dari daftar sampai bayar;
- menjadi **sumber kebenaran tunggal** untuk user, organisasi, member, langganan, invoice,
  pembayaran, dan kuota;
- menyiapkan produk baru (Reddie Finance, Project Management, BI) agar tinggal didaftarkan sebagai
  aplikasi baru.

Sukses = pelanggan baru bisa daftar di reddie.id, trial, bayar via Xendit, dan memakai Agent dan/atau
ERP dengan satu login, tanpa campur tangan tim WIT; pelanggan dan fungsi yang sudah ada tidak terganggu.

## 2. Goals, non-goals, anti-goals

**Goals**
- Login sekali (SSO) untuk semua aplikasi Reddie.
- Katalog harga per aplikasi + bundle, flat per tier + add-on, bulanan/tahunan.
- Trial 7 hari per aplikasi, billing Xendit + PPN 11%, siklus telat bayar otomatis.
- Provisioning otomatis: portal memerintahkan app membuat/menangguhkan tenant.
- Admin internal WIT mengelola katalog, harga, organisasi, langganan, invoice.

**Non-goals (versi pertama)**
- Reddie Finance, Project Management, BI (desain disiapkan, tidak dihubungkan).
- Integrasi e-Faktur (faktur pajak dibuat manual oleh finance).
- Auto-debit kartu / recurring charge; perpanjangan lewat invoice per periode.
- Billing per pemakaian otomatis (metered); kelebihan kuota dibeli sebagai add-on.
- RBAC detail di dalam app (kasir, HR, approval) tetap di app masing-masing.

**Anti-goals (gagal walau "jalan")**
- Mengganggu fungsi production yang sudah ada di erpos atau Agentic.
- **Menyentuh HG Chat Center (agents.herrygunawan.com)**: langganan terpisah, di luar scope.
- Portal menjadi titik gagal tunggal yang mematikan ERP saat portal down.
- Satu database fisik untuk semua app (migrasi satu app merusak yang lain).

## 3. Kondisi sekarang (hasil recon 2026-12-07)

| Repo | Stack | Yang relevan |
|---|---|---|
| `saas-portal` | pnpm + turbo, Vite/React, `apps/admin`, `apps/portal`, `packages/{types,fixtures,integration,ui}` | **Frontend saja, mock di browser.** Domain model sudah lengkap: Application, Subscription (draft → trial → active → past_due → grace_period → suspended → expired / cancelled), Invoice, Payment gaya Xendit, TenantMember.applicationIds, mode integrasi `verify`/`gateway`, perubahan periode terjadwal. Kontrak `ControlPlaneApi` dengan adapter mock + http. |
| `erpos` | Next.js + Postgres (`pg`), auth custom (bcrypt + cookie), schema per domain | Tenant = `configuration.companies` (`company_id`, holding, branch). Sudah ada `trial_signups` + provisioning (`src/lib/trial/provisioning-server.ts`), `companies.status` (`active/trial/suspended`), `trial_ends_at`, `company_modules` (saklar modul), Xendit. |
| `reddieagentic` | Node ≥22, tanpa dependency npm, SQLite | Akun trial (`trial_accounts`: 7 hari, 50 pesan/hari, maks 3 agent), container `hermes-trial`, signup + Google SSO, switcher ERP + wizard upgrade (paket Basic–Beast). |

Deploy: semua di **REDDIE-SERVER** (192.168.11.14, 24 core, 31 GB RAM): container `erpos`, `erp-os`,
`agenticreddie-*`, dan demo `saas-portal-app` (5173-5174). Akses publik via Cloudflare Tunnel.

## 4. Keputusan owner (grilling 2026-12-07)

| # | Keputusan |
|---|---|
| Q1 | Tujuan: jual self-service ke pelanggan luar + siap tambah produk. |
| Q2/Q8 | Katalog = tier per aplikasi + bundle diskon. "Includes Reddie OS ERP" di Enterprise Agent dan paket "Beast" dipindah menjadi **Bundle Agent + ERP**. Angka pasti belum ada: pakai angka sementara, bisa diubah di admin tanpa deploy. |
| Q3/Q13 | Flat per tier + kuota. Add-on flat per bulan, ikut periode langganan utama: +1 AI agent, +10 user ERP, +100 GB storage, +outlet/cabang POS, paket pesan AI. |
| Q4 | Portal = pusat login. App menerima login dari portal. |
| Q5 | Daftar, trial, suspend, stop dipegang portal. App menjalankan perintah dan melapor balik. |
| Q6 | Xendit + PPN 11%. Perpanjangan lewat invoice per periode. |
| Q7 | HG Chat Center di luar scope, jangan disentuh. |
| Q9 | Tahunan: diskon per paket (default 20%), bayar di depan 12 bulan. |
| Q10 | Trial 7 hari per aplikasi, tanpa pembayaran di depan, satu kali per app per organisasi. Batas trial Agent tetap (50 pesan/hari, 3 agent). |
| Q11 | Invoice terbit H-7 sebelum periode habis. Lewat jatuh tempo → `past_due` (app jalan); H+3 → `grace_period` (banner); H+7 → `suspended` (baca saja); H+30 → `expired`; data dihapus 60 hari setelah expired. Semua angka default, bisa diubah di admin. |
| Q12 | Upgrade langsung + tagihan selisih prorata. Downgrade di akhir periode. Batal = tidak diperpanjang, tanpa refund. |
| Q14 | `account.reddie.id` (tenant) + `admin.reddie.id` (internal WIT). Login Google + email. |
| Q15/Q25 | Akun trial Agentic dan company trial erpos dimigrasi otomatis, semulus mungkin. Company internal Aapex tidak ikut. Login lama tetap hidup sampai semua akun app terhubung ke portal. |
| Q16 | Backend baru `apps/api` di monorepo saas-portal (TypeScript + Postgres). Frontend tukar adapter mock → http. |
| Q17 | Penerbit invoice: PT WIT (WIT.ID). Simpan NPWP pelanggan. e-Faktur manual. |
| Q18 | 1 organisasi portal = 1 holding di erpos. Jumlah company/cabang mengikuti kuota paket (multi company hanya di bundle). |
| Q19 | Portal mengatur siapa boleh masuk app mana (owner/admin/member + akses per app). Peran di dalam app tetap di app. |
| Q20 | **Token bertanda tangan berisi hak akses + webhook.** |
| Q21 | Kuota ditegakkan di dalam app. Portal mengirim batas, app melapor pemakaian. |
| Q22 | Server yang sama (REDDIE-SERVER). Identitas + langganan digabung di satu DB portal (Postgres). Data bisnis tiap app tetap di DB masing-masing. |
| Q23 | Rilis bertahap: (1) portal + billing + Agent, (2) ERP, (3) bundle + migrasi akun lama. |
| Q26 | Finance/PM/BI belum, tapi desain siap. |
| Q28 | Paket custom (Agent Enterprise, Bundle) lewat sales: tombol "Hubungi Sales"; admin membuat penawaran + langganan dengan harga khusus per org dan menerbitkan invoice-nya. |
| Q29 | Agent Starter/Pro = workspace di container Hermes bersama (data dipisah per org, memperluas pola `workspace`/`owner_id` trial). Enterprise = container Hermes sendiri. |
| Q30 | Pelanggan berbayar lama dimigrasi dengan harga dan tanggal tagihan lama dipertahankan (harga khusus per langganan). **Daftar pelanggan menunggu konfirmasi owner**; migrasi berbayar tidak jalan sebelum daftar itu ada. |
| Q31 | 60 hari setelah expired: akses ditutup. Data ERP **diarsipkan, tidak dihapus** (retensi pajak 10 tahun); hapus permanen hanya atas permintaan tertulis. Data Agent (chat, file) boleh dihapus permanen. |
| Q32 | Akun Xendit **kemungkinan sama** dengan erpos (belum pasti). Lihat 6.5: portal harus aman di kedua kemungkinan. |

## 5. Approaches yang dipertimbangkan

**Cara app mengecek langganan (Q20)**

| Opsi | Trade-off | Status |
|---|---|---|
| A. Verify + webhook | Ringan, tahan portal down; tetap butuh panggilan ke portal | Ditolak demi B |
| **B. Token hak akses + webhook** | Satu mekanisme untuk SSO + entitlement; app hanya cek tanda tangan; perubahan instan via webhook | **Dipilih** |
| C. Gateway | App tak berubah, tapi portal jadi titik gagal tunggal dan memperlambat ERP | Ditolak |
| D. DB bersama | Tanpa API, tapi kopling erat dan migrasi saling merusak | Ditolak |

**Backend portal (Q16)**: (1) `apps/api` baru di monorepo, memakai `packages/types` dan kontrak
`packages/integration` yang sudah ada (**dipilih**); (2) menumpang di erpos (terikat siklus rilis
ERP, ditolak); (3) layanan billing pihak ketiga, misalnya Chargebee/Lago (tidak cocok Xendit + PPN +
provisioning ke app internal, ditolak).

**Penggabungan data (Q22)**: satu DB portal untuk identitas + komersial; app menyimpan salinan user
ringan (`portal_user_id`, nama, email) untuk relasi internal. Satu DB fisik untuk semua ditolak (anti-goal).

## 6. Desain

### 6.1 Komponen

```
reddie.id (landing) ──signup──▶ account.reddie.id (apps/portal)
                                      │
admin.reddie.id (apps/admin) ────────▶│  apps/api  (TypeScript, Postgres "portal")
                                      │   - identity/OIDC issuer, sesi, Google login
                                      │   - org, member, akses per app
                                      │   - katalog, langganan, add-on, kuota
                                      │   - invoice, Xendit, PPN, dunning job
                                      │   - provisioning + webhook keluar (outbox)
                     token + webhook  ▼
             ┌────────────────────────┴───────────────────────┐
     Reddie Agent (reddieagentic)                     Reddie OS ERP (erpos)
     SQLite app data, enforce kuota agent/pesan       Postgres app data, enforce user/cabang/modul
```

### 6.2 Data inti (DB portal)
Mulai dari entitas `packages/types` yang sudah ada, ditambah:
- `plans` (per aplikasi atau bundle; harga bulanan, diskon tahunan, kuota JSON, trial days),
  `addons` (harga, satuan kuota), `bundle_items`.
- `subscriptions` (org × plan, status mesin di atas, periode, perubahan terjadwal),
  `subscription_addons`.
- `entitlements` (hasil hitung kuota efektif per org × app = tier + add-on), dengan versi.
- `usage_reports` (dilaporkan app).
- `app_tenants` (org × app → id tenant di app: `company_id`/holding erpos, workspace Agentic) dan
  status provisioning.
- `outbox_events` + `webhook_deliveries` (sudah dimodelkan di fixtures).
- `organizations.npwp`, alamat penagihan.

### 6.3 Token dan SSO
- Portal adalah issuer OIDC. App jadi relying party (authorization code + PKCE).
- Access token JWT bertanda tangan (asimetris, JWKS dipublikasikan), umur ±15 menit, berisi
  `sub` (portal user id), `org`, `app`, `role`, `plan`, `status`, `quota`, `entitlement_version`.
- App memverifikasi tanda tangan secara lokal. Kalau portal down, token valid tetap diterima sampai
  kedaluwarsa, dan app memakai status terakhir yang tersimpan (tidak memblokir).
- Webhook bertanda tangan HMAC (dengan idempotency key) untuk `subscription.status_changed`,
  `entitlement.updated`, `member.access_revoked`, `tenant.provision`, `tenant.suspend`,
  `tenant.delete`. App yang menerima `status_changed` ke suspended memaksa sesi ke mode baca saja.

### 6.4 Provisioning
- Trial/beli app → portal membuat `app_tenants` → memanggil endpoint provisioning app (pakai
  logika yang sudah ada: `provisioning-server.ts` di erpos, `trial-accounts.js` di Agentic) →
  app membalas id tenant → status `provisioned`. Gagal = retry dari outbox, terlihat di admin.
- Suspend/expired/hapus data dikirim lewat webhook yang sama.

### 6.5 Billing
- Invoice per org per periode; baris per langganan + add-on; PPN 11% di atas DPP; penerbit PT WIT.
- Xendit Invoice/Payment Request (VA, QRIS, e-wallet, retail); callback PAID → invoice lunas →
  langganan aktif/diperpanjang. Callback diverifikasi token Xendit + idempoten.
- Job harian: terbitkan invoice H-7, jalankan transisi dunning (Q11), terapkan perubahan terjadwal.
- Prorata upgrade: selisih harga harian × sisa hari periode berjalan.
- **Siklus per langganan** (keputusan planner): tiap langganan punya periode sendiri karena trial per app;
  satu invoice berisi baris langganan yang jatuh tempo pada tanggal yang sama. Bundle menggantikan
  (membatalkan prorata) langganan per app yang dicakupnya.
- **Trial habis** (keputusan planner): invoice pertama terbit di hari ke-5 trial; tidak dibayar saat trial
  berakhir → baca saja 7 hari → `expired`.
- **Xendit (Q32, belum pasti apakah satu akun dengan erpos)**: portal memakai `external_id` berprefiks
  `rp-` dan URL callback sendiri. Bila satu akun dan Xendit hanya mengizinkan satu URL callback per
  produk, handler callback erpos yang ada **hanya ditambah** penerusan prefiks `rp-` ke portal (tanpa
  mengubah alur POS/table-order), diuji di dev dulu. Verifikasi konfigurasi akun sebelum fase 1 rilis.

### 6.6 Perubahan per app (minimal, di belakang feature flag)
- **Akun yang sudah ada** (keputusan planner): user portal ditautkan ke akun app hanya bila email terverifikasi
  **dan** user membuktikan sekali dengan login lama. Email dengan banyak company erpos memilih company saat menautkan.
- **Turun paket/lewat kuota** (keputusan planner): data tetap terlihat, hanya penambahan baru di atas batas yang diblokir.
- **Suspend Agent** (keputusan planner): agent berhenti membalas di semua channel (WA/Telegram/API), langsung via webhook
  (daftar suspend lokal), tidak menunggu token kedaluwarsa.
- **reddieagentic**: login via portal (OIDC) di samping login lama; mapping `portal_user_id`;
  endpoint provisioning + webhook; baca kuota dari token, bukan konstanta trial; ganti modal/wizard
  harga dengan link ke portal. **HG tidak disentuh.**
- **erpos**: login via portal di samping auth lama; mapping user portal ↔ `auth.users`; endpoint
  provisioning (holding + company) memakai provisioning yang ada; webhook mengisi
  `companies.status` dan `company_modules` dari entitlement; enforce kuota user/cabang.

### 6.7 Migrasi (fase 3)
Pelanggan berbayar: setelah daftar dikonfirmasi owner (Q30), harga + tanggal lama jadi harga khusus.
Script satu kali, idempoten, dengan dry-run: akun trial Agentic dan company trial erpos → organisasi
+ user portal + langganan trial (sisa hari dipertahankan) + `app_tenants`. Company internal Aapex dan
semua data HG dikecualikan. Login lama dimatikan per app hanya setelah semua akunnya terhubung.

### 6.8 Deploy
REDDIE-SERVER, container `reddie-portal-api` + `reddie-portal-web` + `reddie-portal-db`
(Postgres 17), via Cloudflare Tunnel untuk `account.reddie.id` dan `admin.reddie.id`. Demo
`saas-portal-app` diganti setelah fase 1. Cek kapasitas RAM sebelum deploy.

### 6.9 Fase rilis
1. **Portal + billing + Agent**: `apps/api`, DB, SSO, katalog, langganan, Xendit, dunning, admin;
   Agentic tersambung (flag).
2. **ERP**: erpos tersambung (SSO, provisioning, entitlement → modul/kuota).
3. **Bundle + migrasi**: bundle Agent + ERP, script migrasi, pematian login lama bertahap.

## 7. Katalog sementara (angka placeholder, diubah di admin)

| Aplikasi | Tier | Harga/bulan | Kuota kunci |
|---|---|---|---|
| Reddie Agent | Starter | Rp1.000.000 | 1 agent |
| Reddie Agent | Pro | Rp2.000.000 | 5 agent, integrasi API/Telegram |
| Reddie Agent | Enterprise | custom (Rp5.000.000+) | 10+ agent, SSO, SLA |
| Reddie OS ERP | Basic | Rp499.000 | 10 user, modul Lite, 50 GB |
| Reddie OS ERP | Standard | Rp1.999.000 | 50 user, Finance/CRM/HR/Inventory/Procurement, 500 GB |
| Reddie OS ERP | Pro | Rp5.999.000 | 250 user, Full ERP, multi branch, API |
| Bundle | Agent + ERP | custom (Rp24.999.000+) | unlimited user, multi company, white label |

Tahunan = 12 × bulanan × (1 − 20%). Kuota pesan AI per tier diisi owner.

## 8. Diserahkan ke builder
Pilihan framework HTTP dan ORM, library OIDC, struktur tabel detail, format nomor invoice, desain UI
detail (pakai `packages/ui` yang ada), pemetaan tier ERP ke `module_key` di `company_modules` (dari daftar modul erpos + fitur tier di §7, dikonfirmasi owner sebelum fase 2), strategi test (wajib: mesin status, dunning, prorata,
webhook idempoten, migrasi dry-run).
