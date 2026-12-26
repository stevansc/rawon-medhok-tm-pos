# Rawon Medhok TM — Approved Table QR Stand Design

Status: **Base design approved** (pending final social media handles before batch-printing Tables `01–20` for **Gayung Sari** and **Siwalankerto**).

![Approved QR Stand Mockup](./mockup_meja_01_gayung_sari.png)

## Visual & Print Specifications
- **Format:** A6 Portrait (`10.5 × 14.8 cm`) at **300 DPI** (`1240 × 1748 px`) — fits standard restaurant acrylic L-stand / T-stand holders.
- **Color Palette:**
  - Canvas: Deep Black `#0B0B0B`
  - Accents: Crimson Red `#DC2626` (top/bottom bar & `MEJA XX` badge)
  - Borders & Ribbon: Gold `#EAB308` / `#A1780C`
  - QR Card: Crisp White `#FFFFFF` with dark QR modules (`#0B0B0B`)
- **QR Code:** `ERROR_CORRECT_H` (high error correction) with the red **TM** emblem centered safely inside.
- **Target URL Pattern:**
  - Gayung Sari: `https://rawon-medhok-tm-pos.vercel.app/customer/GAYUNG_SARI/{1..20}`
  - Siwalankerto: `https://rawon-medhok-tm-pos.vercel.app/customer/SIWALANKERTO/{1..20}`
- **Verified Live:** Public Incognito access confirmed working on mobile.

## Pending Before Batch Print
- [ ] Confirm final social media handles to place in the footer (`Instagram`, `TikTok`, `WhatsApp`).
- [ ] Generate all **40 cards** (Meja `01–20` × 2 branches) as individual PNGs + **A4 4-up PDF sheets** with cut lines.

## Batch Generator Command
Once social media handles are ready, run from the project root:

```powershell
python docs/qr-table-stand/generate_qr_stands.py `
  --branches GAYUNG_SARI SIWALANKERTO `
  --tables 1-20 `
  --instagram "@your_ig" `
  --tiktok "@your_tiktok" `
  --whatsapp "08xxxxxxxxxx" `
  --pdf
```

Output will be written to `docs/qr-table-stand/output/` (keep output out of git if large).
