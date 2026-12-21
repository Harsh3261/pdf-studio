# The files redactleak.mjs opens: the word SECRET4471 under the mark, and again in one more place each. cd tests && python3 redactleak-fixture.py (needs pikepdf)
import pikepdf as P, os
from pikepdf import Name as N, Dictionary as D, Array as A, String as S
O='files/redact/';SEC='SECRET4471'
def base(content=None,res=None):
    p=P.new();pg=p.add_blank_page(page_size=(612,792))
    f=p.make_indirect(D(Type=N.Font,Subtype=N.Type1,BaseFont=N.Helvetica,Encoding=N.WinAnsiEncoding,FirstChar=32,LastChar=126,Widths=A([556]*95)))
    pg.obj.Resources=D(Font=D(F1=f)); c=content or f'BT /F1 14 Tf 72 700 Td ({SEC} name) Tj ET BT /F1 14 Tf 72 300 Td (KEEPME other line) Tj ET'
    pg.obj.Contents=p.make_stream(c.encode('latin1'));return p,pg,f
def sv(p,n):p.save(O+n+'.pdf')
p,g,f=base();sv(p,'00_plain')
h=SEC.encode('utf-16-be').hex()
p,g,f=base(f'/Span <</ActualText <FEFF{h}>>> BDC BT /F1 14 Tf 72 700 Td ({SEC}) Tj ET EMC BT /F1 14 Tf 72 300 Td (KEEPME) Tj ET');sv(p,'01_actualtext_stream')
p,g,f=base(f'/P <</MCID 0>> BDC BT /F1 14 Tf 72 700 Td ({SEC}) Tj ET EMC BT /F1 14 Tf 72 300 Td (KEEPME) Tj ET')
st=p.make_indirect(D(Type=N.StructTreeRoot));el=p.make_indirect(D(Type=N.StructElem,S=N.P,P=st,Pg=g.obj,K=0,ActualText=S(SEC),Alt=S(SEC)));st.K=A([el]);st.ParentTree=p.make_indirect(D(Nums=A([0,A([el])])));g.obj.StructParents=0;p.Root.StructTreeRoot=st;p.Root.MarkInfo=D(Marked=True);sv(p,'02_actualtext_tree')
# comment with popup in margin
p,g,f=base('BT /F1 14 Tf 72 700 Td (public words) Tj ET BT /F1 14 Tf 72 300 Td (KEEPME) Tj ET')
a=p.make_indirect(D(Type=N.Annot,Subtype=N.Highlight,Rect=A([72,696,170,714]),QuadPoints=A([72,714,170,714,72,696,170,696]),C=A([1,1,0]),Contents=S(SEC),T=S('Me')))
pop=p.make_indirect(D(Type=N.Annot,Subtype=N.Popup,Rect=A([450,400,600,500]),Parent=a,Open=False));a.Popup=pop;g.obj.Annots=A([a,pop]);sv(p,'03_popup')
# reply in thread located off mark? reply shares rect, kept simple; struct OBJR
p,g,f=base('BT /F1 14 Tf 72 700 Td (public words) Tj ET BT /F1 14 Tf 72 300 Td (KEEPME) Tj ET')
a=p.make_indirect(D(Type=N.Annot,Subtype=N.Text,Rect=A([72,696,92,714]),Contents=S(SEC),StructParent=1));g.obj.Annots=A([a])
st=p.make_indirect(D(Type=N.StructTreeRoot));el=p.make_indirect(D(Type=N.StructElem,S=N.Annot,P=st,Pg=g.obj,K=D(Type=N.OBJR,Obj=a,Pg=g.obj)));st.K=A([el]);st.ParentTree=p.make_indirect(D(Nums=A([1,el])));p.Root.StructTreeRoot=st;p.Root.MarkInfo=D(Marked=True);sv(p,'04_objr')
# inherited resources + form
p,g,f=base('/Fm0 Do BT /F1 14 Tf 72 300 Td (KEEPME) Tj ET')
fm=p.make_stream(f'BT /F1 14 Tf 72 700 Td ({SEC}) Tj ET'.encode(),Type=N.XObject,Subtype=N.Form,BBox=A([0,0,612,792]),Resources=D(Font=D(F1=f)));r=D(Font=D(F1=f),XObject=D(Fm0=fm));del g.obj.Resources;p.Root.Pages.Resources=r;sv(p,'05_inherited_form')
p,g,f=base();p.docinfo['/Title']='Offer for '+SEC
o=p.make_indirect(D(Title=S(SEC+' section'),Dest=A([g.obj,N.Fit])));ol=p.make_indirect(D(Type=N.Outlines,First=o,Last=o,Count=1));o.Parent=ol;p.Root.Outlines=ol;sv(p,'06_title_bookmark')
p,g,f=base();g.obj.PieceInfo=D(App=D(LastModified=S('D:20260101'),Private=p.make_stream(SEC.encode())));g.obj.LastModified=S('D:20260101');sv(p,'07_pieceinfo')
# font through ExtGState
p,g,f=base(f'BT /G1 gs 72 700 Td ({SEC}) Tj ET BT /F1 14 Tf 72 300 Td (KEEPME) Tj ET');g.obj.Resources.ExtGState=D(G1=D(Type=N.ExtGState,Font=A([f,14])));sv(p,'08_gsfont')
# tiling pattern with text
p,g,f=base('/Pattern cs /P1 scn 60 690 200 30 re f BT /F1 14 Tf 72 300 Td (KEEPME) Tj ET')
pt=p.make_stream(f'BT /F1 14 Tf 72 700 Td ({SEC}) Tj ET'.encode(),Type=N.Pattern,PatternType=1,PaintType=1,TilingType=1,BBox=A([0,0,612,792]),XStep=612,YStep=792,Resources=D(Font=D(F1=f)));g.obj.Resources.Pattern=D(P1=pt);sv(p,'09_pattern_partial')
# type3 font: codes for letters, big FontMatrix
p,g,f=base(f'BT /T3 14 Tf 72 700 Td ({SEC}) Tj ET BT /F1 14 Tf 72 300 Td (KEEPME) Tj ET')
cp=D();diff=[];
for i in range(33,127):
    n=f'/g{i}';cp[n]=p.make_stream(b'0.6 0 0 0 0.5 0.7 d1 0 0 0.5 0.7 re f');diff+= [i,N(n)] 
t3=p.make_indirect(D(Type=N.Font,Subtype=N.Type3,FontBBox=A([0,0,1,1]),FontMatrix=A([1,0,0,1,0,0]),CharProcs=cp,Encoding=D(Type=N.Encoding,Differences=A(diff)),FirstChar=33,LastChar=126,Widths=A([0.6]*94),Resources=D()));g.obj.Resources.Font.T3=t3;sv(p,'10_type3')
# field with value, parent kid
p,g,f=base('BT /F1 14 Tf 72 300 Td (KEEPME) Tj ET')
par=p.make_indirect(D(FT=N.Tx,T=S('name'),V=S(SEC),DV=S(SEC)));w=p.make_indirect(D(Type=N.Annot,Subtype=N.Widget,Parent=par,Rect=A([72,690,250,715]),P=g.obj,DA=S('/F1 12 Tf 0 g')));par.Kids=A([w]);g.obj.Annots=A([w]);p.Root.AcroForm=p.make_indirect(D(Fields=A([par]),CO=A([par]),DR=D(Font=D(F1=f)),DA=S('/F1 12 Tf 0 g')));sv(p,'11_field')
# rotated page & shifted crop
p,g,f=base();g.obj.Rotate=90;g.obj.CropBox=A([20,20,600,780]);sv(p,'12_rotated')
# text partially: superscript rise / huge letterspacing / quote op
p,g,f=base(f'BT /F1 14 Tf 16 TL 72 716 Td 2 3 ({SEC}) " ET BT /F1 14 Tf 72 300 Td (KEEPME) Tj ET');sv(p,'13_quote')
# embedded thumbnail + xmp
p,g,f=base();p.Root.Metadata=p.make_stream(f'<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>{SEC}</dc:title></rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>'.encode(),Type=N.Metadata,Subtype=N.XML);sv(p,'14_xmp')
T=lambda s,x=72,y=700,f='F1',z=14:f'BT /{f} {z} Tf {x} {y} Td ({s}) Tj ET '
K=T('KEEPME',72,300)
# reply thread: reply placed elsewhere
p,g,f=base(T('public')+K)
a=p.make_indirect(D(Type=N.Annot,Subtype=N.Text,Rect=A([72,696,92,714]),Contents=S('hello')));r=p.make_indirect(D(Type=N.Annot,Subtype=N.Text,Rect=A([400,400,420,420]),Contents=S(SEC),IRT=a));g.obj.Annots=A([a,r]);sv(p,'20_reply')
# shared resources: form on page1 only, page 2 shares dict
p,g,f=base('/Fm0 Do '+K);fm=p.make_stream(T(SEC).encode(),Type=N.XObject,Subtype=N.Form,BBox=A([0,0,612,792]),Resources=D(Font=D(F1=f)));res=p.make_indirect(D(Font=D(F1=f),XObject=D(Fm0=fm)));g.obj.Resources=res;h2=p.add_blank_page(page_size=(612,792));h2.obj.Resources=res;h2.obj.Contents=p.make_stream(T('page two KEEPME').encode());sv(p,'21_shared_res')
# named properties ActualText
p,g,f=base('/Span /MC0 BDC '+T(SEC)+'EMC '+K);g.obj.Resources.Properties=D(MC0=D(ActualText=S(SEC),MCID=0));sv(p,'22_named_actualtext')
# widths missing (0)
p,g,f=base();f.Widths=A([0]*95);sv(p,'23_zero_width')
# space code is a letter
p,g,f=base(T('SECRET 4471')+K);sv(p,'24_space')
# unknown-width font before on same line
p,g,f=base(f'BT /F2 14 Tf 72 700 Td (ab) Tj /F1 14 Tf ({SEC}) Tj ET '+K);g.obj.Resources.Font.F2=p.make_indirect(D(Type=N.Font,Subtype=N.Type1,BaseFont=N.Mystery));sv(p,'25_after_unknown')
# struct on ancestor
p,g,f=base('/P <</MCID 0>> BDC '+T(SEC)+'EMC '+K);st=p.make_indirect(D(Type=N.StructTreeRoot));sec=p.make_indirect(D(Type=N.StructElem,S=N.Sect,P=st,ActualText=S('x '+SEC)));el=p.make_indirect(D(Type=N.StructElem,S=N.P,P=sec,Pg=g.obj,K=0));sec.K=A([el]);st.K=sec;st.ParentTree=p.make_indirect(D(Nums=A([0,A([el])])));g.obj.StructParents=0;p.Root.StructTreeRoot=st;sv(p,'26_ancestor_tag')
# XFA
p,g,f=base();p.Root.AcroForm=D(Fields=A([]),XFA=p.make_stream(f'<xdp><v>{SEC}</v></xdp>'.encode()));sv(p,'27_xfa')
# invisible OCR text
p,g,f=base(f'BT 3 Tr /F1 14 Tf 72 700 Td ({SEC}) Tj ET '+K);sv(p,'28_invisible')
# form using page resources (no own)
p,g,f=base('/Fm0 Do '+K);fm=p.make_stream(T(SEC).encode(),Type=N.XObject,Subtype=N.Form,BBox=A([60,680,400,725]));g.obj.Resources.XObject=D(Fm0=fm);sv(p,'29_form_noresources')
# unused leftover form
p,g,f=base();fm=p.make_stream(T(SEC).encode(),Type=N.XObject,Subtype=N.Form,BBox=A([0,0,612,792]),Resources=D(Font=D(F1=f)));g.obj.Resources.XObject=D(Old=fm);sv(p,'30_unused_form')
# nested pages tree with inherited stuff + other page keeps form
p,g,f=base('/Fm0 Do '+K);fm=p.make_stream(T('LETTERHEAD',72,760).encode(),Type=N.XObject,Subtype=N.Form,BBox=A([0,750,612,792]),Resources=D(Font=D(F1=f)));g.obj.Contents=p.make_stream(('/Fm0 Do '+T(SEC)+K).encode());g.obj.Resources.XObject=D(Fm0=fm);sv(p,'31_letterhead_kept')
# split TJ kerning
p,g,f=base('BT /F1 14 Tf 72 700 Td [(SEC) -20 (RET) 10 (4471 and the rest of this long line stays readable here)] TJ ET '+K);sv(p,'32_tj')
