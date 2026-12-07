try {
  if (localStorage.getItem('reddie-theme') === 'dark') {
    document.documentElement.dataset.theme = 'dark';
  }
} catch {}

tailwind.config = {
  theme: {
    extend: {
      colors: {
        canvas: 'var(--canvas)',
        card: 'var(--card)',
        ink: 'var(--ink)',
        muted: 'var(--muted)',
        accent: 'var(--accent)',
        'accent-soft': 'var(--accent-soft)',
        info: 'var(--info)',
        'soft-blue': 'var(--soft-blue)',
        success: 'var(--success)',
        'success-soft': 'var(--success-soft)',
        warning: 'var(--warning)',
        'warning-soft': 'var(--warning-soft)',
        line: 'var(--line)'
      },
      fontFamily: {
        sans: ['DM Sans', 'sans-serif'],
        mono: ['JetBrains Mono', 'monospace']
      },
      boxShadow: {
        soft: '0 8px 28px rgba(16,17,18,.045)'
      }
    }
  }
};
