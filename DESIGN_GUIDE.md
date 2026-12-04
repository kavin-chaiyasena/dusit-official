# Dusit Design Guideline (Agent Design System)

> ใช้ไฟล์นี้เป็น **Single Source of Truth** ทุกครั้งที่เพิ่ม/แก้ไข UI
> ห้าม Hardcode สี/ระยะแบบมั่ว, ให้ใช้ Design Token ก่อนเสมอ

## 1. Design Principles
- **Minimal & Purposeful** – ทุกอย่างต้องมีเหตุผล, ไม่ใส่แค่เพราะสวย
- **Minecraft-inspired, Dusit-branded** – ใช้ภาษากลางของ community portal (masthead, กระดานข่าว, เอกสาร) แล้วเติม Minecraft ด้วยแถบ grass/dirt, item-slot frame และ pixel label เฉพาะจุด
- **Formal enough to feel civic, playful enough to feel Minecraft** – หน้าเว็บเป็นเว็บชุมชนของโลกสมมติ ไม่ใช่เว็บราชการจริง
- **Performance-first** – Animation เบา, ใช้ GPU-friendly (transform/opacity เท่านั้น)
- **Accessible by default** – รองรับ `prefers-reduced-motion`, Contrast เหมาะสม, Focus เห็นชัด
- **Thai-first UX** – ข้อความไทย กระชับ ชัดเจน
- **Subtly alive** – มี Micro-interaction เล็กน้อย ไม่รบกวนการอ่าน

## 2. Design Tokens (CSS Variables)

ใช้ใน `:root` (`css/style.css`)

```css
:root {
  /* Spacing (4pt scale) */
  --space-1: 0.25rem; /* 4 */
  --space-2: 0.5rem;  /* 8 */
  --space-3: 0.75rem; /* 12 */
  --space-4: 1rem;    /* 16 */
  --space-5: 1.25rem; /* 20 */
  --space-6: 1.5rem;  /* 24 */
  --space-7: 2rem;    /* 32 */
  --space-8: 2.5rem;  /* 40 */
  --space-9: 3rem;    /* 48 */
  --space-10: 4rem;   /* 64 */

  /* Radius */
  --radius-xs: 2px;
  --radius-sm: 4px;
  --radius-md: 6px;
  --radius-lg: 8px;
  --radius-xl: 12px;
  --radius-full: 999px;

  /* Elevation */
  --shadow-xs: 0 1px 1px rgba(0,0,0,.08);
  --shadow-sm: 0 1px 2px rgba(0,0,0,.08), 0 1px 3px rgba(0,0,0,.12);
  --shadow-md: 0 4px 6px -1px rgba(0,0,0,.08), 0 2px 4px -2px rgba(0,0,0,.08);
  --shadow-lg: 0 10px 15px -3px rgba(0,0,0,.08), 0 4px 6px -4px rgba(0,0,0,.08);

  /* Motion */
  --ease-in: cubic-bezier(.4,0,1,1);
  --ease-out: cubic-bezier(.16,1,.3,1);
  --ease-standard: cubic-bezier(.4,0,.2,1);
  --ease-spring: cubic-bezier(.175,.885,.32,1.275);
  --dur-instant: 60ms;
  --dur-fast: 120ms;
  --dur-base: 160ms;
  --dur-medium: 240ms;
  --dur-slow: 320ms;

  /* Surfaces/Brand */
  --bg-base: #ffffff;
  --bg-subtle: #f4f4f4;
  --border-subtle: #e0e0e0;
  --fg-primary: #161616;
  --fg-secondary: #525252;
  --accent: #0f62fe;
  --accent-hover: #0353e9;
  --success: #24a148;
  --warning: #f1c21b;
  --danger: #da1e28;
  --info: #0043ce;
}
```

## 3. Motion & Animation Rules
**กฎสำคัญ:** ใช้ `transform`, `opacity` เท่านั้นสำหรับ Reveal/Entrance เพื่อให้รันบน GPU

### Durations
- **Feedback (hover/click/focus)**: `120–160ms` (`--dur-fast/base`)
- **Entrance (reveal/stagger)**: `240ms` (`--dur-medium`)
- **Non-urgent (toast/modal)**: `240–320ms` (`--dur-medium/slow`)

### Easing
- **Ease-out** (`--ease-out`) – Entrance/Reveal (ดูธรรมชาติที่สุด)
- **Standard** (`--ease-standard`) – State change ทั่วไป
- **Spring** (`--ease-spring`) – Micro-feedback (button press) ใช้เบา ๆ

### Accessibility (Must-have)
**ทุก Animation ต้องเคารพ `prefers-reduced-motion`**

```css
@media (prefers-reduced-motion: reduce) {
  *,
  *::before,
  *::after {
    animation-duration: .01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: .01ms !important;
    scroll-behavior: auto !important;
    transform: none !important;
  }
}
```

### Keyframes ที่อนุญาต (Subtly only)
- `fadeIn` – body/page load
- `fadeInUp` – section/card reveal
- `fadeInScale` – small element (badge/toast)
- `shimmer` – skeleton/loading เท่านั้น (เบา ไม่วนเร็วเกินไป)
- `pulse` – live/status indicator เท่านั้น

**ห้าม**: Spin วนรอบใหญ่, marquee เร็ว, flash/blur หนักเกินไป

## 4. Typography
- Base: `system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Noto Sans Thai', sans-serif`
- Scale ใช้ `rem`, line-height อ่านง่าย (1.5–1.7)
- หัวข้อกระชับ, Paragraph สั้น ชัด

## 5. Components Guideline

### Buttons
- Default: subtle border, background neutral
- Primary: `--accent` + hover `--accent-hover`
- Micro-interaction: `translateY(-1px)` บน hover, `translateY(0)` ตอน active (120ms)
- Focus ring ชัดเจน (outline หรือ box-shadow)

### Cards
- Background `#fff`, border `1px solid var(--border-subtle)`
- Hover: `translateY(-2px)`, `box-shadow: var(--shadow-md)`, `border-color` จางลงหรือใส่ accent แบบ subtle
- Entrance: `.reveal` + stagger ด้วย `delay` (20–40ms ต่ออัน)

### Links
- ใช้ underline subtle หรือ accent color, มี smooth color/opacity transition

### Badges/Chips
- ใช้ solid/subtle ตามสถานะ (PENDING=warning subtle, APPROVED=success, REJECTED=danger, INFO=info)
- มี `fadeInScale` เล็กน้อยตอนแสดง

### Toasts/Notifications
- มุมขวาบน (หรือ bottom-right), เรียบง่าย, แสดง 4–5s อัตโนมัติ
- Entrance `fadeInUp` + Exit `fadeInUp` reverse แบบเร็ว

## 6. Layout & Spacing
- Container max-width เหมาะสม, ใช้ `gap` กับ Grid/Flex
- 1px border grid บน Cards/List ให้ดูสะอาด ไม่รก
- Whitespace เยอะหน่อยดีกว่าแน่นเกินไป

## 7. Agent Rules (Do / Don't)

**DO**
- ใช้ CSS Variables จาก Token ทุกที่
- เพิ่ม `.reveal` + `data-animate="fade-up"` สำหรับ Section/Card ใหม่
- เคารพ `prefers-reduced-motion` เสมอ
- เขียน Animation แบบ GPU-safe (transform/opacity)
- ทำ Micro-interaction เบา ๆ ให้ Feedback ชัด
- เพิ่ม Empty State + Loading State ให้ครบ
- ใช้ Toast แทน `alert()` เสมอ
- ใช้ Confirm Modal ก่อน Action สำคัญ (Approve/Reject/Delete)

**DON'T**
- ใส่ Animation หนักทั่วทั้งหน้า
- ใช้ `top/left` animate (ใช้ `transform` แทน)
- Hardcode `#000`, `#fff`, spacing ตรง ๆ
- เพิ่ม Decoration เพียงเพื่อโชว์ (ต้องมี Utility)
- ใช้สีฉูดฉาดเกินจำเป็น

## 8. Implementation Notes
- Global reveal ใช้ IntersectionObserver (debounced, once)
- Stagger: `.reveal[data-stagger]` คำนวณ delay อัตโนมัติ
- JS: `js/animations.js` จัดการ reveal, toast, confirm modal (reuse ได้)

## 9. Definition of Done (UI)
- [ ] ใช้ Token ครบ
- [ ] มี Entrance animation เบา (reveal)
- [ ] Hover/Active states สวยสมเหตุสมผล
- [ ] Empty/Loading/Error states ครบ
- [ ] Mobile responsive ไม่แตก
- [ ] Lighthouse Performance ไม่ลดจาก Animation
- [ ] เคารพ reduced-motion
