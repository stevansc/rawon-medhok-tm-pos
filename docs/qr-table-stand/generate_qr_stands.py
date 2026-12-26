#!/usr/bin/env python3
"""
Reusable print-ready A6 Table QR Stand generator for Rawon Medhok TM.
Generates 300 DPI (1240 x 1748 px) PNG cards (and optional A4 4-up PDF sheets).

Example once social media handles are finalized:
  python docs/qr-table-stand/generate_qr_stands.py \
    --branches GAYUNG_SARI SIWALANKERTO \
    --tables 1-20 \
    --instagram "@rawonmedhoktm" \
    --tiktok "@rawonmedhoktm" \
    --whatsapp "0812xxxxxxxx" \
    --pdf
"""
import argparse
import os
import sys
import numpy as np
import qrcode
from qrcode.constants import ERROR_CORRECT_H
from PIL import Image, ImageDraw, ImageFont

W, H = 1240, 1748  # A6 Portrait at 300 DPI (10.5 x 14.8 cm)

BRANCH_LABELS = {
    "GAYUNG_SARI": "CABANG GAYUNG SARI",
    "SIWALANKERTO": "CABANG SIWALANKERTO",
}

def load_font(size: int, bold: bool = False):
    candidates = [
        r"C:\Windows\Fonts\arialbd.ttf" if bold else r"C:\Windows\Fonts\arial.ttf",
        r"C:\Windows\Fonts\segoeuib.ttf" if bold else r"C:\Windows\Fonts\segoeui.ttf",
        r"C:\Windows\Fonts\calibrib.ttf" if bold else r"C:\Windows\Fonts\calibri.ttf",
    ]
    for p in candidates:
        if os.path.exists(p):
            return ImageFont.truetype(p, size)
    return ImageFont.load_default()

def parse_table_range(spec: str) -> list[int]:
    nums: list[int] = []
    for part in spec.split(","):
        part = part.strip()
        if not part:
            continue
        if "-" in part:
            a, b = part.split("-", 1)
            nums.extend(range(int(a), int(b) + 1))
        else:
            nums.append(int(part))
    return sorted(set(nums))

def prepare_brand_assets(banner_path: str):
    banner = Image.open(banner_path).convert("RGB")
    barr = np.array(banner)
    dark = barr.max(axis=2) < 15
    barr[dark] = [11, 11, 11]
    banner_clean = Image.fromarray(barr)
    bw = 760
    bh = int(round(banner_clean.size[1] * bw / banner_clean.size[0]))
    banner_resized = banner_clean.resize((bw, bh), Image.Resampling.LANCZOS)

    b_arr = np.array(banner)
    red_mask = (b_arr[:, :, 0] > 170) & (b_arr[:, :, 1] < 60) & (b_arr[:, :, 2] < 60)
    rys, rxs = np.where(red_mask)
    tm_crop = banner.crop((int(rxs.min()), int(rys.min()), int(rxs.max()) + 1, int(rys.max()) + 1))
    tm_arr = np.array(tm_crop)
    tm_dark = tm_arr.max(axis=2) < 35
    tm_arr[tm_dark] = [255, 255, 255]
    tm_white = Image.fromarray(tm_arr)
    return banner_resized, tm_white

def render_card(
    base_url: str,
    branch: str,
    table_num: int,
    banner_resized: Image.Image,
    tm_white: Image.Image,
    instagram: str = "",
    tiktok: str = "",
    whatsapp: str = "",
) -> Image.Image:
    url = f"{base_url.rstrip('/')}/customer/{branch}/{table_num}"
    branch_label = BRANCH_LABELS.get(branch.upper(), f"CABANG {branch.replace('_', ' ').upper()}")
    has_social = any([instagram.strip(), tiktok.strip(), whatsapp.strip()])

    img = Image.new("RGB", (W, H), (11, 11, 11))
    draw = ImageDraw.Draw(img)

    def center_text(y: int, text: str, font, fill) -> int:
        bbox = draw.textbbox((0, 0), text, font=font)
        tw = bbox[2] - bbox[0]
        th = bbox[3] - bbox[1]
        draw.text(((W - tw) // 2, y - bbox[1]), text, font=font, fill=fill)
        return y + th

    # Crimson top & bottom accent bars
    draw.rectangle([0, 0, W, 24], fill=(220, 38, 38))
    draw.rectangle([0, H - 24, W, H], fill=(220, 38, 38))

    # Double gold border
    draw.rounded_rectangle([38, 50, W - 38, H - 50], radius=44, outline=(234, 179, 8), width=6)
    draw.rounded_rectangle([54, 66, W - 54, H - 66], radius=34, outline=(161, 120, 12), width=2)
    for cx, cy in [(74, 86), (W - 74, 86), (74, H - 86), (W - 74, H - 86)]:
        draw.polygon([(cx, cy - 10), (cx + 10, cy), (cx, cy + 10), (cx - 10, cy)], fill=(234, 179, 8))

    # Official Brand Banner
    bw, bh = banner_resized.size
    img.paste(banner_resized, ((W - bw) // 2, 96 if has_social else 100))

    # Branch ribbon
    ribbon_y0 = (96 if has_social else 100) + bh + 20
    ribbon_y1 = ribbon_y0 + 56
    draw.rounded_rectangle([290, ribbon_y0, W - 290, ribbon_y1], radius=28, fill=(234, 179, 8))
    f_ribbon = load_font(31, bold=True)
    rb_bbox = draw.textbbox((0, 0), branch_label, font=f_ribbon)
    center_text(ribbon_y0 + (56 - (rb_bbox[3] - rb_bbox[1])) // 2, branch_label, f_ribbon, (15, 15, 15))

    # Headline + Subtitle
    f_head = load_font(58, bold=True)
    f_sub = load_font(26, bold=False)
    y = ribbon_y1 + 32
    y = center_text(y, "SCAN UNTUK PESAN", f_head, (255, 255, 255))
    y += 12
    y = center_text(y, "Pesan langsung dari HP Anda — cepat & praktis", f_sub, (212, 212, 212))

    # White Rounded QR Card
    card_size = 556 if has_social else 580
    card_x0 = (W - card_size) // 2
    card_y0 = y + 30
    card_x1 = card_x0 + card_size
    card_y1 = card_y0 + card_size
    draw.rounded_rectangle([card_x0 - 8, card_y0 - 8, card_x1 + 8, card_y1 + 8], radius=40, outline=(234, 179, 8), width=4)
    draw.rounded_rectangle([card_x0, card_y0, card_x1, card_y1], radius=34, fill=(255, 255, 255))

    qr = qrcode.QRCode(version=None, error_correction=ERROR_CORRECT_H, box_size=14, border=2)
    qr.add_data(url)
    qr.make(fit=True)
    qr_img = qr.make_image(fill_color="#0B0B0B", back_color="#FFFFFF").convert("RGB")
    qr_target = card_size - 64
    qr_img = qr_img.resize((qr_target, qr_target), Image.Resampling.NEAREST)
    qx = card_x0 + (card_size - qr_target) // 2
    qy = card_y0 + (card_size - qr_target) // 2
    img.paste(qr_img, (qx, qy))

    badge_sz = int(qr_target * 0.20)
    bx0 = (W - badge_sz) // 2
    by0 = qy + (qr_target - badge_sz) // 2
    draw.rounded_rectangle([bx0 - 6, by0 - 6, bx0 + badge_sz + 6, by0 + badge_sz + 6], radius=18, fill=(255, 255, 255), outline=(220, 38, 38), width=4)
    inner_tm = int(badge_sz * 0.78)
    tm_w, tm_h = tm_white.size
    scale = min(inner_tm / tm_w, inner_tm / tm_h)
    tm_resized = tm_white.resize((int(tm_w * scale), int(tm_h * scale)), Image.Resampling.LANCZOS)
    img.paste(tm_resized, (bx0 + (badge_sz - tm_resized.size[0]) // 2, by0 + (badge_sz - tm_resized.size[1]) // 2))

    # Bold Table Badge
    tb_w, tb_h = 440, 118
    tb_x0 = (W - tb_w) // 2
    tb_y0 = card_y1 + 34
    draw.rounded_rectangle([tb_x0, tb_y0, tb_x0 + tb_w, tb_y0 + tb_h], radius=26, fill=(220, 38, 38), outline=(234, 179, 8), width=6)
    f_table = load_font(72, bold=True)
    table_text = f"MEJA {table_num:02d}"
    tb_bbox = draw.textbbox((0, 0), table_text, font=f_table)
    center_text(tb_y0 + (tb_h - (tb_bbox[3] - tb_bbox[1])) // 2, table_text, f_table, (255, 255, 255))

    # 3-Step Visual Guide
    div_y = tb_y0 + tb_h + 38
    draw.line([110, div_y, W - 110, div_y], fill=(110, 88, 22), width=2)
    steps_y = div_y + 26
    steps = [
        ("1", "Scan QR", "Buka kamera HP"),
        ("2", "Pilih Menu", "Kirim ke dapur"),
        ("3", "Bayar di Kasir", "Setelah makan"),
    ]
    col_xs = [255, W // 2, W - 255]
    f_num = load_font(32, bold=True)
    f_st = load_font(28, bold=True)
    f_ss = load_font(21, bold=False)
    for cx, (num, title, sub) in zip(col_xs, steps):
        r = 28
        draw.ellipse([cx - r, steps_y, cx + r, steps_y + 2 * r], fill=(234, 179, 8))
        nb = draw.textbbox((0, 0), num, font=f_num)
        nw, nh = nb[2] - nb[0], nb[3] - nb[1]
        draw.text((cx - nw // 2, steps_y + r - nh // 2 - nb[1]), num, font=f_num, fill=(15, 15, 15))
        tb = draw.textbbox((0, 0), title, font=f_st)
        draw.text((cx - (tb[2] - tb[0]) // 2, steps_y + 70), title, font=f_st, fill=(255, 255, 255))
        sb = draw.textbbox((0, 0), sub, font=f_ss)
        draw.text((cx - (sb[2] - sb[0]) // 2, steps_y + 106), sub, font=f_ss, fill=(195, 195, 195))

    # Footer
    foot_div_y = steps_y + 156
    draw.line([180, foot_div_y, W - 180, foot_div_y], fill=(65, 55, 20), width=1)
    f_foot = load_font(23, bold=True)
    fy = center_text(foot_div_y + 20, "Pesanan tambahan di meja yang sama otomatis 1 struk", f_foot, (234, 179, 8))

    if has_social:
        socials = []
        if instagram.strip():
            socials.append(f"IG: {instagram.strip()}")
        if tiktok.strip():
            socials.append(f"TikTok: {tiktok.strip()}")
        if whatsapp.strip():
            socials.append(f"WA: {whatsapp.strip()}")
        f_soc = load_font(24, bold=True)
        center_text(fy + 18, "  •  ".join(socials), f_soc, (255, 255, 255))
    else:
        f_url = load_font(20, bold=False)
        center_text(fy + 14, url.replace("https://", ""), f_url, (145, 145, 145))

    return img

def build_a4_pdf(cards: list[Image.Image], pdf_path: str):
    """Arrange 4 A6 cards per A4 page (2x2 grid with light cut marks) at 300 DPI."""
    A4_W, A4_H = 2480, 3508
    pages: list[Image.Image] = []
    for i in range(0, len(cards), 4):
        page = Image.new("RGB", (A4_W, A4_H), (255, 255, 255))
        draw = ImageDraw.Draw(page)
        batch = cards[i : i + 4]
        for slot, card in enumerate(batch):
            r, c = divmod(slot, 2)
            px = c * W
            py = r * H
            page.paste(card, (px, py))
        # Cut guide lines
        draw.line([W, 0, W, A4_H], fill=(180, 180, 180), width=2)
        draw.line([0, H, A4_W, H], fill=(180, 180, 180), width=2)
        pages.append(page)
    if pages:
        pages[0].save(pdf_path, "PDF", resolution=300.0, save_all=True, append_images=pages[1:])

def main():
    parser = argparse.ArgumentParser(description="Generate Rawon Medhok TM A6 QR table stands")
    parser.add_argument("--base-url", default="https://rawon-medhok-tm-pos.vercel.app")
    parser.add_argument("--banner", default=os.path.join("picture", "Banner.jpeg"))
    parser.add_argument("--branches", nargs="+", default=["GAYUNG_SARI", "SIWALANKERTO"])
    parser.add_argument("--tables", default="1-20")
    parser.add_argument("--instagram", default="")
    parser.add_argument("--tiktok", default="")
    parser.add_argument("--whatsapp", default="")
    parser.add_argument("--out-dir", default=os.path.join("docs", "qr-table-stand", "output"))
    parser.add_argument("--pdf", action="store_true")
    args = parser.parse_args()

    if not os.path.exists(args.banner):
        print(f"Banner not found: {args.banner}", file=sys.stderr)
        sys.exit(1)

    os.makedirs(args.out_dir, exist_ok=True)
    banner_resized, tm_white = prepare_brand_assets(args.banner)
    tables = parse_table_range(args.tables)

    for branch in args.branches:
        branch_dir = os.path.join(args.out_dir, branch)
        os.makedirs(branch_dir, exist_ok=True)
        cards = []
        for t in tables:
            card = render_card(
                base_url=args.base_url,
                branch=branch,
                table_num=t,
                banner_resized=banner_resized,
                tm_white=tm_white,
                instagram=args.instagram,
                tiktok=args.tiktok,
                whatsapp=args.whatsapp,
            )
            out_png = os.path.join(branch_dir, f"{branch}_meja_{t:02d}.png")
            card.save(out_png, "PNG", dpi=(300, 300), optimize=True)
            cards.append(card)
        print(f"Generated {len(cards)} PNG cards in {branch_dir}")
        if args.pdf:
            pdf_path = os.path.join(args.out_dir, f"PRINT_A4_{branch}_meja_{tables[0]:02d}-{tables[-1]:02d}.pdf")
            build_a4_pdf(cards, pdf_path)
            print(f"Generated printable A4 PDF: {pdf_path}")

if __name__ == "__main__":
    main()
