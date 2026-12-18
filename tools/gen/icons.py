import sys
from PIL import Image, ImageDraw, ImageFont, ImageFilter
out = sys.argv[1]
def font(sz, bold=True):
    for p in ["/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf","/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf"]:
        try: return ImageFont.truetype(p, sz)
        except Exception: pass
    return ImageFont.load_default()
def grad(w,h,c1,c2):
    im = Image.new("RGB",(w,h)); px = im.load()
    for y in range(h):
        for x in range(w):
            t = (x/w*0.6 + y/h*0.4)
            px[x,y] = tuple(int(c1[i]+(c2[i]-c1[i])*t) for i in range(3))
    return im
def mic(d, cx, cy, s, col=(255,255,255)):
    w = s*0.34; h = s*0.52
    d.rounded_rectangle([cx-w/2, cy-h*0.72, cx+w/2, cy+h*0.28], radius=w/2, fill=col)
    lw = max(2,int(s*0.06))
    d.arc([cx-w*0.95, cy-h*0.45, cx+w*0.95, cy+h*0.55], 0, 180, fill=col, width=lw)
    d.line([cx, cy+h*0.55, cx, cy+h*0.78], fill=col, width=lw)
    d.line([cx-w*0.6, cy+h*0.8, cx+w*0.6, cy+h*0.8], fill=col, width=lw)
# ícone 512 -> reduz
S=512
bg = grad(S,S,(124,58,237),(236,72,153))
mask = Image.new("L",(S,S),0); ImageDraw.Draw(mask).rounded_rectangle([0,0,S-1,S-1], radius=110, fill=255)
icon = Image.new("RGBA",(S,S),(0,0,0,0)); icon.paste(bg,(0,0),mask)
d = ImageDraw.Draw(icon)
# estrela/brilho
d.ellipse([S*0.62,S*0.12,S*0.80,S*0.30], fill=(255,214,102))
mic(d, S/2, S/2+20, S*0.75)
for size,folder in [(192,"drawable-xxxhdpi"),(144,"drawable-xxhdpi"),(96,"drawable-xhdpi"),(72,"drawable-hdpi"),(48,"drawable-mdpi")]:
    import os; os.makedirs(f"{out}/{folder}",exist_ok=True)
    icon.resize((size,size),Image.LANCZOS).save(f"{out}/{folder}/icon.png")
# banner 320x180 (xhdpi)
W,H=640,360
b = grad(W,H,(17,10,40),(76,29,149)).convert("RGBA")
g = Image.new("RGBA",(W,H),(0,0,0,0)); gd=ImageDraw.Draw(g)
gd.ellipse([W*0.55,-H*0.4,W*1.2,H*0.9], fill=(236,72,153,90)); g=g.filter(ImageFilter.GaussianBlur(40))
b = Image.alpha_composite(b,g); d = ImageDraw.Draw(b)
small = icon.resize((200,200),Image.LANCZOS); b.paste(small,(48,80),small)
d.text((280,110),"Palco",font=font(110),fill=(255,255,255))
d.text((286,232),"KARAOKÊ",font=font(40),fill=(251,191,36))
import os; os.makedirs(f"{out}/drawable-xhdpi",exist_ok=True)
b.convert("RGB").resize((320,180),Image.LANCZOS).save(f"{out}/drawable-xhdpi/banner.png")
icon.save(sys.argv[2])
