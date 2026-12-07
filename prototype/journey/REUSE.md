# Wizard reuse map

Static HTML/vanilla-JS port. No reference repository files are modified. The two shells intentionally remain product-specific.

| Journey screen | Reused source | What is reused |
|---|---|---|
| `wizard.html` product, plan, billing period, trial/buy choice, DPP/PPN 11%, checkout, provisioning | `prototype/journey/wizard.html` existing path-A-D contract; ERPOS `src/features/onboarding/setup-frame.tsx`, `step-shell.tsx` | Two-panel SetupFrame layout, dark brand/step rail, compact progress, content header, sticky previous/next footer. Existing product selection, plan, pricing, checkout and payment simulation retained. |
| `wizard.html` account registration | ERPOS `src/app/(auth)/register/page.tsx`, `src/features/crm/public-form/components/trial-register-page.tsx`, `trial-signup-card.tsx` | Email first; optional Google CTA; then exact contact field order: Nama lengkap, No. HP (WhatsApp), Nama perusahaan. Google CTA is shown as a demo fallback because no Google client ID/backend exists in this static prototype. |
| `wizard.html` email verification | ERPOS `src/app/(auth)/register/verify/page.tsx`, `src/features/onboarding/trial-activation.tsx` (`TrialVerifyCard`) | Separate verify-email step between registration and password creation. OTP is simulated in prototype. |
| `wizard.html` password creation | ERPOS `src/app/(auth)/register/password/page.tsx`, `src/features/onboarding/trial-activation.tsx` (`TrialPasswordCard`) | Password is its own screen after email verification, with confirmation and minimum-length validation. |
| `wizard.html` ERP profile/setup step rail | ERPOS `src/features/onboarding/onboarding-wizard.tsx`, `setup-frame.tsx`, `step-shell.tsx`, `steps-setup.tsx`, `steps-modules.tsx`, `industry-picker.tsx`; labels from `src/lib/i18n/messages/id/onboarding.ts` | Eight ordered labels: Profil usaha, Industri dan kebutuhan, Modul, Cabang dan gudang, Keuangan dasar, Tim, Data contoh, Selesai. Uses the source profile field order, industry/needs choices, module cards, branch/warehouse, PKP/PPN, and footer action language. |
| `app-setup-erp.html` | Same ERPOS onboarding sources above | ERP-specific onboarding shell and ordered setup screens. |
| `app-setup-agent.html` | ReddieAgentic `trial/erp-wizard.html` and `trial/live-wizard.js` | Copied `fb-*` stylesheet in `assets/agent-wizard.css`; same dark step rail, `Step N of M` label, cards and primary/secondary buttons; setup labels and copy follow the live Agent setup (`Identitas Agent`, `AI Brain`, `Channel Chat`). |

CSS files are local copies/adaptations so the static prototype has no build dependency: `assets/agent-wizard.css` copies the source `fb-*` stylesheet; `assets/erpos-onboarding.css` ports ERPOS SetupFrame/StepShell structure into static CSS. Form submission, email verification, payment, provisioning and final activation are prototype simulations only.
