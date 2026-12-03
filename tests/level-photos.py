# Photos for tests/level.mjs: a page photographed tight (no edges) with its text sloping, and on a dirty desk.
# python3 level-photos.py OUTDIR
import os
import numpy as np, json, sys
from PIL import Image, ImageDraw, ImageFont, ImageFilter
rng=np.random.default_rng(7)
def page(ang, tag, edges):
    W,H=1275,1650
    im=Image.new('L',(W,H),235); g=ImageDraw.Draw(im); F=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',26); FB=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',40)
    g.text((100,90),'RECEIVING INSPECTION',fill=20,font=FB)
    for i in range(30): g.text((100,190+i*45),'Lot %d  bore 25.00%d mm  thread M12x1.5  visual OK  signed HP'%(i,i%10),fill=30,font=F)
    g.rectangle([90,1560,1180,1600],outline=40,width=2)
    if edges:  # page on a dirty, textured desk
        bg=Image.fromarray((rng.normal(90,25,(1900,1600))).clip(0,255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(2))
        rot=im.rotate(ang,resample=Image.BICUBIC,expand=True,fillcolor=0)
        mask=Image.new('L',im.size,255).rotate(ang,expand=True,fillcolor=0)
        bg.paste(rot,(170,90),mask); out=bg
    else:      # the page fills the photo (a tight or edge-less shot): only the text shows the slope
        out=im.rotate(ang,resample=Image.BICUBIC,expand=False,fillcolor=235)
    a=np.asarray(out).astype(float)
    # dirt: specks and smudges
    for _ in range(300):
        y,x=rng.integers(0,a.shape[0]),rng.integers(0,a.shape[1]); a[y:y+rng.integers(1,4),x:x+rng.integers(1,4)]*=0.5
    a+=rng.normal(0,5,a.shape)
    a=np.clip(np.stack([a,a,a,np.full_like(a,255)],-1),0,255).astype(np.uint8)
    Image.fromarray(a[...,:3]).save(os.path.join(sys.argv[1],tag+'.jpg'),quality=88)
for ang in (3,-4.5,0,1.2): page(ang,'tight%g'%ang,False)
page(3.5,'desk3.5',True)
