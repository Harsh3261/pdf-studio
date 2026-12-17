import glob,subprocess
from fontTools.ttLib import TTFont
from fontTools import subset
from fontTools.merge import Merger
W="⌖⏥⟂⊥⌭○⌒⌓⫽∥∠◎⌯↗⌰⏤⏊ⓂⓁⓈⓅⒻⓉⓊⒺⓇⒸⒶⒹⒼⓍ↧⌴⌵⌲⌳□⌀→←↑↓↔↕⇒▽△▷◁►★⚠✓✗✘☐☑☒⊕⊖⌱⌮●■▲▼◆◇✕✔"
B='node_modules/@expo-google-fonts/'
srcs=[glob.glob(B+p,recursive=True)[0] for p in('noto-sans-math/**/*400Regular.ttf','noto-sans-symbols/**/*400Regular.ttf','noto-sans-symbols-2/**/*400Regular.ttf')]
left=set(map(ord,W));parts=[]
for i,s in enumerate(srcs):
    f=TTFont(s);c=f.getBestCmap();take=[u for u in left if u in c];left-=set(take)
    o=subset.Options();o.layout_features=[];o.name_IDs=[0,1,2,3,4,5,6,13,14];o.notdef_outline=True;o.glyph_names=False;o.hinting=False
    for t in('MATH','GPOS','GSUB','GDEF','STAT'):
        if t in f: del f[t]
    S=subset.Subsetter(o);S.populate(unicodes=take);S.subset(f);f.save(f'p{i}.ttf');parts.append(f'p{i}.ttf');print(s.split('/')[-1],''.join(map(chr,sorted(take))))
print('none has:',''.join(map(chr,left)))
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.pens.recordingPen import DecomposingRecordingPen
order=['.notdef'];cmap={};glyphs={};adv={}
p=TTGlyphPen(None);p.moveTo((80,0));p.lineTo((80,700));p.lineTo((520,700));p.lineTo((520,0));p.closePath();p.moveTo((130,50));p.lineTo((470,50));p.lineTo((470,650));p.lineTo((130,650));p.closePath();glyphs['.notdef']=p.glyph();adv['.notdef']=600
for f in parts:
    t=TTFont(f);gs=t.getGlyphSet()
    for u,n in sorted(t.getBestCmap().items()):
        if chr(u) not in W: continue
        r=DecomposingRecordingPen(gs);gs[n].draw(r);q=TTGlyphPen(None);r.replay(q);k='uni%04X'%u;order.append(k);cmap[u]=k;glyphs[k]=q.glyph();adv[k]=t['hmtx'][n][0]
import math
from fontTools.pens.cu2quPen import Cu2QuPen
def circ(p,x,y,r,cw=True):
    k=.5522847*r;P=[(x+r,y),(x+r,y+k),(x+k,y+r),(x,y+r),(x-k,y+r),(x-r,y+k),(x-r,y),(x-r,y-k),(x-k,y-r),(x,y-r),(x+k,y-r),(x+r,y-k),(x+r,y)]
    if cw:P=P[::-1]
    p.moveTo(P[0]);[p.curveTo(*P[i:i+3]) for i in(1,4,7,10)];p.closePath()
def bar(p,a,b,w):
    dx,dy=b[0]-a[0],b[1]-a[1];L=math.hypot(dx,dy);nx,ny=-dy/L*w/2,dx/L*w/2
    p.moveTo((a[0]+nx,a[1]+ny));p.lineTo((b[0]+nx,b[1]+ny));p.lineTo((b[0]-nx,b[1]-ny));p.lineTo((a[0]-nx,a[1]-ny));p.closePath()
def own(u,w,f):
    q=TTGlyphPen(None);f(Cu2QuPen(q,1,reverse_direction=False));k='uni%04X'%u;glyphs[k]=q.glyph();adv[k]=w
def ring(p,x,y,r,t): circ(p,x,y,r);circ(p,x,y,r-t,False)
own(0x2316,860,lambda p:(ring(p,430,357,255,66),bar(p,(40,357),(820,357),62),bar(p,(430,-33),(430,747),62)))
own(0x2300,800,lambda p:(ring(p,400,357,300,70),bar(p,(105,-15),(695,729),66)))
own(0x25CB,760,lambda p:ring(p,380,357,320,66))
b=FontBuilder(1000,isTTF=True);b.setupGlyphOrder(order);b.setupCharacterMap(cmap);b.setupGlyf(glyphs);b.setupHorizontalMetrics({k:(adv[k],b.font['glyf'][k].xMin if hasattr(b.font['glyf'][k],'xMin') else 0) for k in order})
b.setupHorizontalHeader(ascent=905,descent=-212)
b.setupNameTable({'familyName':'Vista Symbols','styleName':'Regular','psName':'VistaSymbols-Regular','fullName':'Vista Symbols','copyright':'Glyphs from Noto Sans Math, Noto Sans Symbols and Noto Sans Symbols 2, Copyright The Noto Project Authors','licenseDescription':'SIL Open Font License 1.1','licenseInfoURL':'https://openfontlicense.org'})
b.setupOS2(sTypoAscender=905,sTypoDescender=-212,usWinAscent=1100,usWinDescent=300,sCapHeight=714);b.setupPost();b.save('VistaSymbols.ttf')
m=TTFont('VistaSymbols.ttf');m.flavor='woff2';m.save('VistaSymbols.woff2')
c=TTFont('VistaSymbols.ttf').getBestCmap();g=TTFont('VistaSymbols.ttf').getGlyphSet()
print(len(c),sorted({m2 for m2 in (TTFont('VistaSymbols.ttf')['hmtx'][c[u]][0] for u in c)}))
open('range.txt','w').write(','.join('U+%X'%u for u in sorted(c)))
