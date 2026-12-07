(() => {
  const isAdminPath = () => window.location.pathname.includes('/admin/');

  const portalNav = [
    ['Beranda', 'launcher.html', 'layout-dashboard', 'WORKSPACE'],
    ['Langganan', 'subscriptions.html', 'layers', 'WORKSPACE'],
    ['Pemakaian', 'usage.html', 'chart-no-axes-column-increasing', 'WORKSPACE'],
    ['Tagihan', 'invoices.html', 'receipt', 'WORKSPACE', '1'],
    ['Anggota', 'members.html', 'users', 'WORKSPACE'],
    ['Organisasi', 'organization.html', 'building-2', 'PENGATURAN'],
    ['Akun', 'account.html', 'circle-user', 'PENGATURAN']
  ];

  const adminNav = [
    ['Dashboard', 'dashboard.html', 'gauge', 'OPERASI'],
    ['Organisasi', 'organizations.html', 'building-2', 'OPERASI'],
    ['Katalog', 'catalog.html', 'package', 'OPERASI'],
    ['Langganan', 'subscriptions.html', 'layers', 'OPERASI'],
    ['Invoice', 'invoices.html', 'file-text', 'OPERASI', '3'],
    ['Pembayaran', 'payments.html', 'credit-card', 'OPERASI'],
    ['Integrasi app', 'integrations.html', 'webhook', 'SISTEM'],
    ['Aturan billing', 'billing-rules.html', 'sliders-horizontal', 'SISTEM'],
    ['Audit log', 'audit-log.html', 'history', 'SISTEM'],
    ['Pengguna admin', 'admin-users.html', 'shield-check', 'SISTEM']
  ];

  const portalScreens = [
    ['Beranda / Launcher', 'launcher.html'],
    ['Harga & paket', 'pricing.html'],
    ['Checkout', 'checkout.html'],
    ['Status pembayaran', 'payment-status.html'],
    ['Langganan', 'subscriptions.html'],
    ['Pemakaian', 'usage.html'],
    ['Tagihan', 'invoices.html'],
    ['Detail invoice', 'invoice-detail.html'],
    ['Anggota', 'members.html'],
    ['Organisasi', 'organization.html'],
    ['Akun saya', 'account.html'],
    ['Aplikasi terkunci', 'locked-app.html'],
    ['Masuk', 'login.html'],
    ['Daftar', 'signup.html'],
    ['Verifikasi email', 'verify-email.html'],
    ['Lupa kata sandi', 'forgot-password.html'],
    ['Terima undangan', 'accept-invite.html'],
    ['Onboarding', 'onboarding.html']
  ];

  const adminScreens = [
    ['Admin · Dashboard', 'dashboard.html'],
    ['Admin · Organisasi', 'organizations.html'],
    ['Admin · Katalog & Harga', 'catalog.html'],
    ['Admin · Langganan', 'subscriptions.html'],
    ['Admin · Invoice', 'invoices.html'],
    ['Admin · Pembayaran', 'payments.html'],
    ['Admin · Integrasi app', 'integrations.html'],
    ['Admin · Aturan billing', 'billing-rules.html'],
    ['Admin · Audit log', 'audit-log.html'],
    ['Admin · Pengguna admin', 'admin-users.html']
  ];

  const ORGS = [
    {
      id: 'alpha',
      name: 'PT Alpha Nusantara',
      initials: 'AN',
      planBadge: 'Agent Pro · Aktif',
      email: 'halo@alpha.co.id',
      financeEmail: 'finance@alpha.co.id',
      npwp: '01.234.567.8-012.000',
      address: 'Jl. Jenderal Sudirman No. 10, Jakarta Selatan 12190',
      phone: '+62 21 555 0190',
      website: 'https://alpha.co.id',
      legalForm: 'Perseroan Terbatas'
    },
    {
      id: 'sinar',
      name: 'CV Sinar Niaga',
      initials: 'SN',
      planBadge: 'ERP Trial · 5 hari',
      email: 'admin@sinarniaga.id',
      financeEmail: 'billing@sinarniaga.id',
      npwp: '02.441.889.1-405.000',
      address: 'Jl. Asia Afrika No. 88, Bandung 40112',
      phone: '+62 22 420 8810',
      website: 'https://sinarniaga.id',
      legalForm: 'Persekutuan Komanditer'
    }
  ];

  const PLANS = {
    'agent-starter': { slug: 'agent-starter', app: 'Reddie Agent', name: 'Starter', monthly: 1000000, discount: 20, quota: '1 agent · automasi dasar' },
    'agent-pro': { slug: 'agent-pro', app: 'Reddie Agent', name: 'Pro', monthly: 2000000, discount: 20, quota: '5 agent · API & Telegram' },
    'erp-basic': { slug: 'erp-basic', app: 'Reddie OS ERP', name: 'Basic', monthly: 499000, discount: 20, quota: '10 user · modul Lite · 50 GB' },
    'erp-standard': { slug: 'erp-standard', app: 'Reddie OS ERP', name: 'Standard', monthly: 1999000, discount: 20, quota: '50 user · Finance, CRM, HR · 500 GB' },
    'erp-pro': { slug: 'erp-pro', app: 'Reddie OS ERP', name: 'Pro', monthly: 5999000, discount: 20, quota: '250 user · Full ERP · multi branch' }
  };

  const INVOICES = {
    'INV-2026-0012': {
      id: 'INV-2026-0012',
      date: '1 Des 2026',
      due: '10 Des 2026',
      period: 'Desember 2026',
      status: 'due',
      statusLabel: 'BELUM DIBAYAR',
      items: [{ desc: 'Reddie Agent Pro · Desember 2026', qty: 1, price: 2000000 }],
      dpp: 2000000,
      ppn: 220000,
      total: 2220000,
      method: 'BCA Virtual Account',
      ref: 'rp-inv-2026-0012'
    },
    'INV-2026-0011': {
      id: 'INV-2026-0011',
      date: '1 Nov 2026',
      due: '10 Nov 2026',
      period: 'November 2026',
      status: 'paid',
      statusLabel: 'LUNAS',
      paidAt: '3 Nov 2026, 14:22 WIB',
      items: [{ desc: 'Reddie Agent Pro · November 2026', qty: 1, price: 2000000 }],
      dpp: 2000000,
      ppn: 220000,
      total: 2220000,
      method: 'QRIS Xendit',
      ref: 'rp-pay-884120'
    },
    'INV-2026-0009': {
      id: 'INV-2026-0009',
      date: '1 Okt 2026',
      due: '10 Okt 2026',
      period: 'Oktober 2026',
      status: 'paid',
      statusLabel: 'LUNAS',
      paidAt: '2 Okt 2026, 09:41 WIB',
      items: [{ desc: 'Reddie Agent Pro · Oktober 2026', qty: 1, price: 2000000 }],
      dpp: 2000000,
      ppn: 220000,
      total: 2220000,
      method: 'Mandiri Virtual Account',
      ref: 'rp-pay-879012'
    },
    'INV-2026-0008': {
      id: 'INV-2026-0008',
      date: '1 Sep 2026',
      due: '10 Sep 2026',
      period: 'September 2026',
      status: 'late',
      statusLabel: 'TERLAMBAT (H+7)',
      items: [{ desc: 'Reddie Agent Starter · September 2026', qty: 1, price: 1000000 }],
      dpp: 1000000,
      ppn: 110000,
      total: 1110000,
      method: 'BCA Virtual Account',
      ref: 'rp-inv-2026-0008'
    }
  };

  window.REDDIE_DATA = { ORGS, PLANS, INVOICES };
  window.formatIDR = (n) => 'Rp' + Number(n || 0).toLocaleString('id-ID');

  const icon = (name, cls = '') => `<i data-lucide="${name}" class="${cls}"></i>`;
  const refreshIcons = () => { if (window.lucide) window.lucide.createIcons(); };
  window.refreshIcons = refreshIcons;

  function getActiveOrg() {
    let id = 'alpha';
    try { id = localStorage.getItem('reddie-active-org') || 'alpha'; } catch {}
    return ORGS.find((o) => o.id === id) || ORGS[0];
  }

  function ensureToastStack() {
    let stack = document.getElementById('toastStack');
    if (!stack) {
      stack = document.createElement('div');
      stack.id = 'toastStack';
      stack.className = 'toast-stack';
      stack.setAttribute('aria-live', 'polite');
      document.body.appendChild(stack);
    }
    return stack;
  }

  window.reddieToast = function reddieToast(title, detail = '', tone = 'info') {
    const stack = ensureToastStack();
    const icons = {
      success: ['check-circle-2', 'text-success'],
      danger: ['alert-circle', 'text-accent'],
      warning: ['alert-triangle', 'text-warning'],
      info: ['info', 'text-info']
    };
    const [ic, colorCls] = icons[tone] || icons.info;
    const el = document.createElement('div');
    el.className = 'toast';
    el.innerHTML = `
      <span class="mt-0.5 ${colorCls}">${icon(ic)}</span>
      <div class="min-w-0 flex-1">
        <div class="text-sm font-bold leading-snug">${title}</div>
        ${detail ? `<div class="text-xs text-muted mt-0.5 leading-snug">${detail}</div>` : ''}
      </div>
      <button type="button" class="btn-ghost rounded-lg p-1 text-muted" aria-label="Tutup notifikasi">${icon('x')}</button>
    `;
    el.querySelector('button').addEventListener('click', () => el.remove());
    stack.appendChild(el);
    refreshIcons();
    setTimeout(() => el.remove(), 4000);
  };

  function resolveHref(area, file) {
    const admin = isAdminPath();
    if (area === 'admin') return admin ? file : `../admin/${file}`;
    return admin ? `../portal/${file}` : file;
  }

  function buildNavGroup(items, active, label) {
    const filtered = items.filter((item) => item[3] === label);
    return `
      <div class="eyebrow mt-6 first:mt-0 mb-2 px-2">${label}</div>
      <nav class="space-y-1" aria-label="${label}">
        ${filtered.map(([name, url, ic, , badge]) => `
          <a class="nav-link ${active === name ? 'active' : ''}" href="${url}">
            ${icon(ic)}
            <span>${name}</span>
            ${badge ? `<span class="ml-auto tag !bg-accent !text-white !px-2">${badge}</span>` : ''}
          </a>
        `).join('')}
      </nav>
    `;
  }

  function buildCommandItems() {
    const pItems = portalScreens.map(([n, u]) => ({ label: n, href: resolveHref('portal', u), group: 'Portal Pelanggan' }));
    const aItems = adminScreens.map(([n, u]) => ({ label: n, href: resolveHref('admin', u), group: 'Admin Console WIT' }));
    return isAdminPath() ? [...aItems, ...pItems] : [...pItems, ...aItems];
  }

  function renderShell() {
    const root = document.querySelector('[data-shell]');
    if (!root) return;
    const mode = root.dataset.shell === 'admin' ? 'admin' : 'portal';
    const active = document.body.dataset.active || '';
    const title = root.dataset.title || active || 'Beranda';
    const activeOrg = getActiveOrg();

    const brandMark = `
      <svg viewBox="0 0 32 32" class="w-7 h-7 shrink-0" aria-hidden="true">
        <path d="M16 4C9.37 4 4 9.37 4 16s5.37 12 12 12V4z" fill="currentColor"></path>
        <path d="M16 4c6.63 0 12 5.37 12 12s-5.37 12-12 12V4z" fill="#ED1C24"></path>
      </svg>
    `;

    const topSwitcher = mode === 'admin'
      ? `
        <div class="mb-4 rounded-2xl border border-line bg-raised p-2.5 flex items-center gap-2.5">
          <div class="w-9 h-9 rounded-xl bg-accent text-white font-bold grid place-items-center shadow-glow shrink-0">W</div>
          <div class="min-w-0 flex-1">
            <div class="text-xs font-bold truncate">WIT Console</div>
            <div class="text-[11px] text-muted truncate">Admin · admin.reddie.id</div>
          </div>
          <a href="../portal/launcher.html" class="tag !bg-card border border-line shrink-0" title="Buka portal pelanggan">Portal ↗</a>
        </div>
      `
      : `
        <div class="popover-wrap mb-4">
          <button type="button" class="input !rounded-2xl !py-2.5 text-left flex justify-between items-center gap-2" id="orgSwitcher" aria-expanded="false" aria-haspopup="menu">
            <span class="min-w-0">
              <span class="block text-[10px] uppercase tracking-wider font-bold text-muted">Organisasi</span>
              <span class="text-sm font-bold truncate block" id="activeOrgName">${activeOrg.name}</span>
            </span>
            <span class="text-muted shrink-0">${icon('chevrons-up-down')}</span>
          </button>
          <div class="popover-menu bottom" id="orgPopover" role="menu">
            ${ORGS.map((org) => `
              <button type="button" class="popover-item" data-switch-org="${org.id}" role="menuitem">
                <span class="w-7 h-7 rounded-lg bg-canvas grid place-items-center text-xs font-bold shrink-0">${org.initials}</span>
                <span class="min-w-0 flex-1">
                  <span class="block text-sm font-bold truncate">${org.name}</span>
                  <span class="block text-[11px] text-muted">${org.planBadge}</span>
                </span>
                ${org.id === activeOrg.id ? `<span class="text-accent">${icon('check')}</span>` : ''}
              </button>
            `).join('')}
            <div class="border-t border-line my-1"></div>
            <button type="button" class="popover-item" id="btnNewOrgModal" role="menuitem">
              ${icon('plus-circle')}
              <span>Buat organisasi baru</span>
            </button>
          </div>
        </div>
      `;

    const navHtml = mode === 'admin'
      ? buildNavGroup(adminNav, active, 'OPERASI') + buildNavGroup(adminNav, active, 'SISTEM')
      : buildNavGroup(portalNav, active, 'WORKSPACE') + buildNavGroup(portalNav, active, 'PENGATURAN');

    const promoCard = mode === 'admin'
      ? `
        <a href="${resolveHref('admin', 'integrations.html')}" class="mt-auto mb-4 rounded-[22px] pop-blue-card p-4 block">
          <div class="flex items-center justify-between">
            <span class="text-[11px] font-bold uppercase tracking-wider opacity-80">Outbox & Webhook</span>
            <span class="w-2 h-2 rounded-full bg-ink"></span>
          </div>
          <div class="text-sm font-bold mt-1">99,4% pengiriman sehat</div>
          <div class="mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full btn-ink text-xs font-bold">Pantau integrasi ${icon('arrow-right')}</div>
        </a>
      `
      : `
        <a href="${resolveHref('portal', 'pricing.html')}" class="mt-auto mb-4 rounded-[22px] pop-blue-card p-4 block">
          <div class="text-sm font-bold">Tambah agent & kuota</div>
          <div class="text-xs opacity-80 mt-0.5">Perluas kapasitas tim AI & ERP Anda</div>
          <div class="mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full btn-ink text-xs font-bold">Lihat paket ${icon('arrow-right')}</div>
        </a>
      `;

    const profileSection = mode === 'admin'
      ? `
        <div class="popover-wrap border-t border-line pt-4">
          <button type="button" class="w-full flex items-center gap-3 text-left rounded-xl p-1.5 hover:bg-canvas transition" id="profileMenuBtn" aria-expanded="false">
            <div class="w-9 h-9 rounded-full bg-ink text-card grid place-items-center font-bold shrink-0">R</div>
            <div class="min-w-0 flex-1">
              <div class="font-bold text-sm truncate">Rijal</div>
              <div class="text-xs text-muted truncate">Superadmin WIT</div>
            </div>
            <span class="text-muted">${icon('chevron-up')}</span>
          </button>
          <div class="popover-menu top" id="profilePopover" role="menu">
            <a href="${resolveHref('admin', 'admin-users.html')}" class="popover-item" role="menuitem">${icon('shield-check')}<span>Pengguna admin</span></a>
            <a href="${resolveHref('admin', 'audit-log.html')}" class="popover-item" role="menuitem">${icon('history')}<span>Audit log</span></a>
            <a href="../portal/launcher.html" class="popover-item" role="menuitem">${icon('external-link')}<span>Lihat Portal Pelanggan</span></a>
            <a href="../index.html" class="popover-item" role="menuitem">${icon('layout-grid')}<span>Hub Prototipe</span></a>
            <div class="border-t border-line my-1"></div>
            <a href="../portal/login.html" class="popover-item danger" role="menuitem">${icon('log-out')}<span>Keluar</span></a>
          </div>
        </div>
      `
      : `
        <div class="popover-wrap border-t border-line pt-4">
          <button type="button" class="w-full flex items-center gap-3 text-left rounded-xl p-1.5 hover:bg-canvas transition" id="profileMenuBtn" aria-expanded="false">
            <div class="w-9 h-9 rounded-full bg-canvas border border-line grid place-items-center font-bold shrink-0">AP</div>
            <div class="min-w-0 flex-1">
              <div class="font-bold text-sm truncate">Andi Pratama</div>
              <div class="text-xs text-muted truncate">Pemilik organisasi</div>
            </div>
            <span class="text-muted">${icon('chevron-up')}</span>
          </button>
          <div class="popover-menu top" id="profilePopover" role="menu">
            <a href="${resolveHref('portal', 'account.html')}" class="popover-item" role="menuitem">${icon('circle-user')}<span>Akun saya</span></a>
            <a href="${resolveHref('portal', 'organization.html')}" class="popover-item" role="menuitem">${icon('building-2')}<span>Organisasi</span></a>
            <a href="../admin/dashboard.html" class="popover-item" role="menuitem">${icon('shield')}<span>Buka Admin Console</span></a>
            <a href="../index.html" class="popover-item" role="menuitem">${icon('layout-grid')}<span>Hub Prototipe</span></a>
            <div class="border-t border-line my-1"></div>
            <a href="${resolveHref('portal', 'login.html')}" class="popover-item danger" role="menuitem">${icon('log-out')}<span>Keluar</span></a>
          </div>
        </div>
      `;

    const cmdItems = buildCommandItems();
    const breadcrumbRoot = mode === 'admin' ? 'Admin' : 'Portal';
    const bellItems = mode === 'admin'
      ? [
          ['Provisioning ERP 502 · PT Mitra Logistik', 'Integrasi & Outbox', resolveHref('admin', 'integrations.html')],
          ['Terlambat H+10 · UD Berkah Jaya', 'Suspended · INV-2026-0007', resolveHref('admin', 'organizations.html')],
          ['Jatuh tempo 3 hari · PT Alpha Nusantara', 'INV-2026-0012 · Rp2.220.000', resolveHref('admin', 'invoices.html')]
        ]
      : [
          ['Tagihan INV-2026-0012 jatuh tempo', '10 Des 2026 · Rp2.220.000', resolveHref('portal', 'invoice-detail.html?id=INV-2026-0012')],
          ['Kuota ERP & Agent mencapai ≥ 80%', 'Tambah kuota add-on', resolveHref('portal', 'usage.html')]
        ];

    root.innerHTML = `
      <div class="drawer-backdrop" id="drawerBackdrop"></div>
      <aside class="sidebar h-screen w-64 fixed top-0 left-0 flex flex-col px-5 py-6" id="sidebar">
        <div class="flex items-center justify-between mb-5">
          <a href="../index.html" class="flex items-center gap-2.5 text-[23px] font-bold tracking-[-.04em]">${brandMark}<span>Reddie<span class="text-accent">.</span></span></a>
          ${mode === 'admin' ? '<span class="tag !bg-accent !text-white !text-[10px] tracking-wider">ADMIN</span>' : ''}
        </div>
        ${topSwitcher}
        <button type="button" class="input !rounded-2xl !py-2.5 text-left flex justify-between items-center mb-6" id="openCommand">
          <span class="text-muted text-sm flex items-center gap-2">${icon('search')}<span>Cari layar…</span></span>
          <kbd class="text-[11px] font-mono bg-canvas border border-line rounded-lg px-2 py-0.5 text-muted">⌘K</kbd>
        </button>
        ${navHtml}
        ${promoCard}
        <div class="flex items-center justify-between mb-3 px-1">
          <span class="text-sm font-semibold flex items-center gap-2">${icon('moon')}<span>Tema gelap</span></span>
          <button type="button" class="btn btn-sm !px-3" id="themeToggle" aria-label="Ganti tema">Ganti</button>
        </div>
        ${profileSection}
      </aside>
      <div class="main-shell ml-64 min-h-screen flex flex-col">
        <header class="mobile-top items-center gap-3 px-4 py-3">
          <button type="button" class="btn btn-sm !p-2" id="openDrawer" aria-label="Buka menu">${icon('menu')}</button>
          <a class="font-bold text-lg tracking-tight flex items-center gap-2" href="../index.html">${brandMark}<span>Reddie<span class="text-accent">.</span></span>${mode === 'admin' ? '<span class="tag ml-1 !bg-accent !text-white !text-[10px]">ADMIN</span>' : ''}</a>
          <button type="button" class="btn btn-sm !p-2 ml-auto" id="openCommandMobile" aria-label="Pencarian cepat">${icon('search')}</button>
        </header>
        <main class="page-content p-6 lg:p-10 max-w-[1440px] w-full mx-auto flex-1 flex flex-col">
          <div class="mb-7">
            <div class="text-xs text-muted mb-2 font-medium">${breadcrumbRoot} <span class="mx-1">/</span> ${active || title}</div>
            <div class="flex items-center justify-between gap-3 flex-wrap">
              <h1 class="page-title">${title}<span class="period">.</span></h1>
              <div class="desktop-only flex items-center gap-2.5">
                ${mode === 'portal' ? `<span class="h-10 inline-flex items-center rounded-full border border-line bg-card px-4 text-xs font-semibold text-muted" id="headerOrgName">${activeOrg.name} · IDR</span>` : ''}
                <span class="h-10 inline-flex items-center gap-2 rounded-full border border-line bg-card px-4 text-xs font-semibold">
                  ${icon('calendar')}<span>Sen, 7 Des 2026</span>
                </span>
                <div class="popover-wrap">
                  <button type="button" id="bellBtn" class="relative w-10 h-10 rounded-full border border-line bg-card grid place-items-center hover:border-muted transition" aria-label="Notifikasi perlu perhatian" aria-expanded="false">
                    ${icon('bell')}
                    <span class="absolute top-2 right-2.5 w-2 h-2 rounded-full bg-accent"></span>
                  </button>
                  <div class="popover-menu bottom right !w-80 p-3" id="bellPopover" role="menu">
                    <div class="flex items-center justify-between px-2 pb-2 mb-1 border-b border-line">
                      <span class="text-xs font-bold uppercase tracking-wider text-muted">Perlu perhatian</span>
                      <span class="tag badge-danger !text-[11px]">${bellItems.length}</span>
                    </div>
                    ${bellItems.map(([t, sub, href]) => `
                      <a href="${href}" class="popover-item !items-start" role="menuitem">
                        <span class="w-2 h-2 rounded-full bg-accent mt-1.5 shrink-0"></span>
                        <span class="min-w-0 flex-1">
                          <span class="block text-xs font-bold leading-snug">${t}</span>
                          <span class="block text-[11px] text-muted mt-0.5">${sub}</span>
                        </span>
                      </a>
                    `).join('')}
                  </div>
                </div>
              </div>
            </div>
          </div>
          <div id="page-content" class="flex-1">${root.innerHTML}</div>
          <div id="state-overlay" hidden></div>
          <div class="state-bar no-print" id="stateBar">
            <div class="flex items-center gap-2">
              <span class="font-semibold">Simulasi UI:</span>
              <span class="text-xs">Uji tampilan normal, memuat, kosong, dan error.</span>
            </div>
            <div class="inline-flex rounded-full border border-line bg-card p-1 gap-1" role="group" aria-label="Simulasi state halaman">
              <button type="button" class="tab-btn active !py-1 !px-3 !text-xs" data-sim-state="normal">Normal</button>
              <button type="button" class="tab-btn !py-1 !px-3 !text-xs" data-sim-state="loading">Memuat</button>
              <button type="button" class="tab-btn !py-1 !px-3 !text-xs" data-sim-state="empty">Kosong</button>
              <button type="button" class="tab-btn !py-1 !px-3 !text-xs" data-sim-state="error">Error</button>
            </div>
          </div>
        </main>
      </div>
      <div class="command" id="command" role="dialog" aria-modal="true" aria-label="Pencarian layar cepat">
        <div class="command-box">
          <div class="flex gap-2 items-center border-b border-line pb-2">
            <span class="text-muted pl-2">${icon('search')}</span>
            <input class="input !border-0 !shadow-none !p-2" id="commandInput" placeholder="Cari layar portal atau admin…">
            <button type="button" class="tag shrink-0" id="closeCommand">ESC</button>
          </div>
          <div class="mt-2 max-h-[55vh] overflow-y-auto space-y-0.5" id="commandList">
            ${cmdItems.map((item) => `
              <a href="${item.href}" class="flex justify-between items-center p-2.5 rounded-xl hover:bg-canvas transition" data-cmd-item>
                <span>
                  <span class="font-semibold text-sm block">${item.label}</span>
                  <span class="text-[11px] text-muted">${item.group}</span>
                </span>
                <span class="text-muted">${icon('corner-down-left')}</span>
              </a>
            `).join('')}
            <div class="empty-state !py-8" id="commandEmpty" hidden>
              <div class="empty-icon !w-10 !h-10 !mb-2">${icon('search-x')}</div>
              <div class="font-bold text-sm">Layar tidak ditemukan</div>
              <p class="text-xs text-muted mt-1">Coba kata kunci lain seperti "invoice", "katalog", atau "anggota".</p>
              <button type="button" class="btn btn-sm mt-3" id="commandReset">Reset pencarian</button>
            </div>
          </div>
        </div>
      </div>
      <div class="modal" id="newOrgModal" role="dialog" aria-modal="true" aria-label="Buat organisasi baru">
        <div class="modal-box">
          <div class="flex justify-between items-start gap-3">
            <div>
              <div class="eyebrow">ORGANISASI BARU</div>
              <h2 class="text-xl font-bold mt-1">Tambah entitas bisnis</h2>
            </div>
            <button type="button" class="tag" data-modal-close aria-label="Tutup">✕</button>
          </div>
          <form id="newOrgForm" class="space-y-4 mt-5">
            <label class="block text-sm font-semibold">Nama organisasi / PT
              <input class="input mt-1.5" id="newOrgInput" placeholder="Contoh: PT Maju Bersama" required>
            </label>
            <label class="block text-sm font-semibold">Email finance
              <input class="input mt-1.5" type="email" placeholder="finance@perusahaan.id" required>
            </label>
            <div class="flex justify-end gap-2 pt-2">
              <button type="button" class="btn" data-modal-close>Batal</button>
              <button type="submit" class="btn btn-primary">Buat organisasi →</button>
            </div>
          </form>
        </div>
      </div>
    `;
  }

  function setupStateSimulator() {
    const pageContent = document.getElementById('page-content');
    const overlay = document.getElementById('state-overlay');
    const stateBtns = document.querySelectorAll('[data-sim-state]');
    if (!pageContent || !overlay || !stateBtns.length) return;

    const applyState = (state) => {
      stateBtns.forEach((b) => b.classList.toggle('active', b.dataset.simState === state));
      if (state === 'normal') {
        pageContent.hidden = false;
        overlay.hidden = true;
        overlay.innerHTML = '';
        return;
      }
      pageContent.hidden = true;
      overlay.hidden = false;

      if (state === 'loading') {
        overlay.innerHTML = `
          <div class="space-y-4">
            <div class="grid sm:grid-cols-3 gap-4">
              <div class="card p-5 space-y-3"><div class="skeleton h-3 w-24"></div><div class="skeleton h-7 w-32"></div><div class="skeleton h-3 w-20"></div></div>
              <div class="card p-5 space-y-3"><div class="skeleton h-3 w-24"></div><div class="skeleton h-7 w-28"></div><div class="skeleton h-3 w-20"></div></div>
              <div class="card p-5 space-y-3"><div class="skeleton h-3 w-24"></div><div class="skeleton h-7 w-36"></div><div class="skeleton h-3 w-20"></div></div>
            </div>
            <div class="card p-6 space-y-4">
              <div class="skeleton h-5 w-48"></div>
              <div class="skeleton h-12 w-full"></div>
              <div class="skeleton h-12 w-full"></div>
              <div class="skeleton h-12 w-full"></div>
            </div>
          </div>
        `;
      } else if (state === 'empty') {
        overlay.innerHTML = `
          <div class="card empty-state">
            <div class="empty-icon">${icon('inbox')}</div>
            <h2 class="text-lg font-bold">Belum ada data pada tampilan ini</h2>
            <p class="text-sm text-muted mt-1 max-w-md">Data akan muncul di sini setelah organisasi Anda memiliki aktivitas, langganan, atau riwayat yang sesuai filter.</p>
            <button type="button" class="btn btn-primary mt-5" data-reset-state>Kembali ke tampilan normal</button>
          </div>
        `;
      } else if (state === 'error') {
        overlay.innerHTML = `
          <div class="alert-banner danger">
            <div class="alert-icon text-accent">${icon('wifi-off')}</div>
            <div class="flex-1 min-w-[200px]">
              <div class="font-bold">Gagal memuat data sementara</div>
              <div class="text-sm text-muted mt-0.5">Koneksi ke layanan simulasi terputus. Perubahan lokal Anda aman dan tidak hilang.</div>
            </div>
            <button type="button" class="btn btn-primary" data-reset-state>${icon('refresh-cw')}<span>Coba lagi</span></button>
          </div>
        `;
      }
      refreshIcons();
      overlay.querySelector('[data-reset-state]')?.addEventListener('click', () => applyState('normal'));
    };

    stateBtns.forEach((btn) => btn.addEventListener('click', () => applyState(btn.dataset.simState)));
  }

  function setupPopovers() {
    const togglePopover = (btn, menuId) => {
      const menu = document.getElementById(menuId);
      if (!btn || !menu) return;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const willOpen = !menu.classList.contains('open');
        document.querySelectorAll('.popover-menu.open').forEach((m) => m.classList.remove('open'));
        menu.classList.toggle('open', willOpen);
        btn.setAttribute('aria-expanded', String(willOpen));
      });
    };
    togglePopover(document.getElementById('orgSwitcher'), 'orgPopover');
    togglePopover(document.getElementById('profileMenuBtn'), 'profilePopover');
    togglePopover(document.getElementById('bellBtn'), 'bellPopover');

    document.addEventListener('click', (e) => {
      if (!e.target.closest('.popover-wrap')) {
        document.querySelectorAll('.popover-menu.open').forEach((m) => m.classList.remove('open'));
      }
    });

    document.querySelectorAll('[data-switch-org]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const org = ORGS.find((o) => o.id === btn.dataset.switchOrg);
        if (!org) return;
        try { localStorage.setItem('reddie-active-org', org.id); } catch {}
        const nameEl = document.getElementById('activeOrgName');
        const headEl = document.getElementById('headerOrgName');
        if (nameEl) nameEl.textContent = org.name;
        if (headEl) headEl.textContent = `${org.name} · IDR`;
        document.getElementById('orgPopover')?.classList.remove('open');
        window.reddieToast('Organisasi diganti', `Menampilkan ruang kerja ${org.name}`, 'success');
      });
    });

    document.getElementById('btnNewOrgModal')?.addEventListener('click', () => {
      document.getElementById('orgPopover')?.classList.remove('open');
      document.getElementById('newOrgModal')?.classList.add('open');
    });

    document.getElementById('newOrgForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const val = document.getElementById('newOrgInput')?.value.trim() || 'Organisasi Baru';
      document.getElementById('newOrgModal')?.classList.remove('open');
      window.reddieToast('Organisasi dibuat (simulasi)', `${val} siap dikonfigurasi`, 'success');
    });
  }

  function setupTableFilters() {
    document.querySelectorAll('[data-filter-table]').forEach((table) => {
      const searchSel = table.dataset.searchInput;
      const filterAttr = table.dataset.filterAttr || 'status';
      const searchEl = searchSel ? document.querySelector(searchSel) : null;
      const filterBtns = document.querySelectorAll(`[data-table-target="${table.id}"]`);
      const countEl = document.querySelector(`[data-table-count="${table.id}"]`);
      let activeFilter = 'all';
      let query = '';

      const apply = () => {
        let visible = 0;
        const rows = table.querySelectorAll('tbody tr:not(.empty-row)');
        rows.forEach((row) => {
          const val = (row.dataset[filterAttr] || '').toLowerCase();
          const matchFilter = activeFilter === 'all' || val === activeFilter;
          const matchQuery = !query || row.textContent.toLowerCase().includes(query);
          const show = matchFilter && matchQuery;
          row.hidden = !show;
          if (show) visible++;
        });
        let emptyRow = table.querySelector('tbody tr.empty-row');
        if (!emptyRow) {
          const cols = table.querySelectorAll('thead th').length || 5;
          emptyRow = document.createElement('tr');
          emptyRow.className = 'empty-row';
          emptyRow.innerHTML = `<td colspan="${cols}" class="text-center py-10 text-muted text-sm">Tidak ada data yang sesuai dengan filter atau pencarian Anda.</td>`;
          table.querySelector('tbody')?.appendChild(emptyRow);
        }
        emptyRow.hidden = visible > 0;
        if (countEl) countEl.textContent = `Menampilkan ${visible} dari ${rows.length} data`;
      };

      searchEl?.addEventListener('input', (e) => { query = e.target.value.toLowerCase().trim(); apply(); });
      filterBtns.forEach((btn) => {
        btn.addEventListener('click', () => {
          activeFilter = btn.dataset.filterValue || 'all';
          filterBtns.forEach((b) => b.classList.toggle('active', b === btn));
          apply();
        });
      });
      table._reapplyFilter = apply;
      apply();
    });
  }

  function runScripts(container) {
    if (!container) return;
    container.querySelectorAll('script').forEach((oldScript) => {
      const s = document.createElement('script');
      for (const attr of oldScript.attributes) s.setAttribute(attr.name, attr.value);
      s.textContent = oldScript.textContent;
      oldScript.replaceWith(s);
    });
  }

  function init() {
    try {
      if (localStorage.getItem('reddie-theme') === 'dark') {
        document.documentElement.dataset.theme = 'dark';
      }
    } catch {}

    const authRoot = document.querySelector('[data-auth]');
    if (authRoot) {
      const template = document.getElementById('content-template');
      if (template) {
        authRoot.innerHTML = template.innerHTML;
        runScripts(authRoot);
      }
      refreshIcons();
      document.dispatchEvent(new CustomEvent('reddie:ready'));
      return;
    }

    renderShell();
    const template = document.getElementById('content-template');
    const pageContent = document.getElementById('page-content');
    if (template && pageContent) {
      pageContent.innerHTML = template.innerHTML;
      runScripts(pageContent);
    }

    const $ = (s) => document.querySelector(s);

    // Countdown (payment-status)
    const countdown = $('#countdown');
    if (countdown) {
      let seconds = 86399;
      const tick = () => {
        if (seconds > 0) seconds--;
        countdown.textContent = [
          Math.floor(seconds / 3600),
          Math.floor((seconds % 3600) / 60),
          seconds % 60
        ].map((n) => String(n).padStart(2, '0')).join(':');
      };
      tick();
      setInterval(tick, 1000);
    }

    // Drawer + theme
    const sidebar = $('#sidebar');
    const backdrop = $('#drawerBackdrop');
    const command = $('#command');
    $('#openDrawer')?.addEventListener('click', () => {
      sidebar?.classList.add('open');
      backdrop?.classList.add('open');
    });
    const closeDrawer = () => {
      sidebar?.classList.remove('open');
      backdrop?.classList.remove('open');
    };
    backdrop?.addEventListener('click', closeDrawer);
    $('#themeToggle')?.addEventListener('click', () => {
      const dark = document.documentElement.dataset.theme !== 'dark';
      document.documentElement.dataset.theme = dark ? 'dark' : 'light';
      try { localStorage.setItem('reddie-theme', dark ? 'dark' : 'light'); } catch {}
    });

    // Command palette
    const openCmd = () => {
      command?.classList.add('open');
      setTimeout(() => $('#commandInput')?.focus(), 20);
    };
    const closeCmd = () => command?.classList.remove('open');
    $('#openCommand')?.addEventListener('click', openCmd);
    $('#openCommandMobile')?.addEventListener('click', openCmd);
    $('#closeCommand')?.addEventListener('click', closeCmd);
    command?.addEventListener('click', (e) => { if (e.target === command) closeCmd(); });

    const cmdInput = $('#commandInput');
    const filterCmd = (val) => {
      const q = (val || '').toLowerCase().trim();
      let shown = 0;
      command?.querySelectorAll('[data-cmd-item]').forEach((a) => {
        const ok = !q || a.textContent.toLowerCase().includes(q);
        a.hidden = !ok;
        if (ok) shown++;
      });
      const emp = $('#commandEmpty');
      if (emp) emp.hidden = shown > 0;
    };
    cmdInput?.addEventListener('input', (e) => filterCmd(e.target.value));
    $('#commandReset')?.addEventListener('click', () => {
      if (cmdInput) { cmdInput.value = ''; cmdInput.focus(); }
      filterCmd('');
    });

    document.addEventListener('keydown', (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        openCmd();
      }
      if (e.key === 'Escape') {
        closeDrawer();
        closeCmd();
        document.querySelectorAll('.modal.open').forEach((m) => m.classList.remove('open'));
        document.querySelectorAll('.popover-menu.open').forEach((m) => m.classList.remove('open'));
      }
      if (e.key === 'Enter' && command?.classList.contains('open')) {
        command.querySelector('[data-cmd-item]:not([hidden])')?.click();
      }
    });

    // Modals (delegate so dynamic content works too)
    document.addEventListener('click', (e) => {
      const openTrigger = e.target.closest('[data-modal-open]');
      if (openTrigger) {
        document.getElementById(openTrigger.dataset.modalOpen)?.classList.add('open');
      }
      const closeTrigger = e.target.closest('[data-modal-close]');
      if (closeTrigger) {
        closeTrigger.closest('.modal')?.classList.remove('open');
      }
      if (e.target.classList?.contains('modal')) {
        e.target.classList.remove('open');
      }
    });

    // Tabs
    document.querySelectorAll('[data-tabs] .tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const wrap = btn.closest('[data-tabs]');
        const scope = wrap.closest('.modal-box') || document.getElementById('page-content') || document.body;
        const tabNames = new Set([...wrap.querySelectorAll('[data-tab]')].map((b) => b.dataset.tab).filter(Boolean));
        wrap.querySelectorAll('.tab-btn').forEach((x) => x.classList.toggle('active', x === btn));
        if (btn.dataset.tab && tabNames.size) {
          scope.querySelectorAll('[data-tab-panel]').forEach((p) => {
            if (tabNames.has(p.dataset.tabPanel)) {
              p.hidden = p.dataset.tabPanel !== btn.dataset.tab;
            }
          });
        }
      });
    });

    // Billing cycle toggle
    document.querySelectorAll('[data-billing-toggle]').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('[data-billing-toggle]').forEach((x) => x.classList.toggle('active', x === btn));
        const isYear = btn.dataset.billingToggle === 'year';
        document.querySelectorAll('[data-month-price]').forEach((el) => {
          const base = Number(el.dataset.monthPrice);
          if (!base) return;
          const shown = isYear ? Math.round(base * 0.8) : base;
          el.textContent = 'Rp' + shown.toLocaleString('id-ID') + '/bln' + (isYear ? ' · tagihan tahunan' : '');
        });
      });
    });

    // Hold buttons
    document.querySelectorAll('.hold-btn').forEach((btn) => {
      let timer;
      const start = (e) => {
        if (btn.dataset.confirmed === 'true') return;
        e.preventDefault();
        const fill = btn.querySelector('.hold-progress');
        if (fill) {
          fill.style.transition = 'width 1.4s linear';
          fill.style.width = '100%';
        }
        timer = setTimeout(() => {
          btn.dataset.confirmed = 'true';
          const span = btn.querySelector('span');
          if (span) span.textContent = btn.dataset.doneText || 'Permintaan tercatat';
          btn.classList.add('opacity-70');
          window.reddieToast('Konfirmasi diterima', btn.dataset.toast || 'Perubahan status telah dicatat.', 'warning');
          btn.dispatchEvent(new CustomEvent('reddie:hold-confirmed', { bubbles: true }));
        }, 1400);
      };
      const stop = () => {
        clearTimeout(timer);
        const fill = btn.querySelector('.hold-progress');
        if (fill && btn.dataset.confirmed !== 'true') {
          fill.style.transition = 'width .15s';
          fill.style.width = '0';
        }
      };
      btn.addEventListener('pointerdown', start);
      btn.addEventListener('keydown', (e) => {
        if ((e.key === ' ' || e.key === 'Enter') && btn.dataset.confirmed !== 'true') start(e);
      });
      btn.addEventListener('keyup', stop);
      ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => btn.addEventListener(ev, stop));
    });

    setupPopovers();
    setupStateSimulator();
    setupTableFilters();
    refreshIcons();
    document.dispatchEvent(new CustomEvent('reddie:ready'));
  }

  document.addEventListener('DOMContentLoaded', init);
})();
