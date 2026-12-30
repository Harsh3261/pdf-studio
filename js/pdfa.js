// PDF/A-2b (2.38), on the device: an archive copy of the document. Every font embedded (one that is not gets its
// bundled metric twin – Helvetica/Arial → Liberation Sans, Times → Liberation Serif, Courier → Liberation Mono – so
// nothing moves), an sRGB output intent (a profile written here from the published sRGB numbers), XMP metadata
// matching the document properties, a file identifier; comments and form fields flattened; scripts, attachments,
// forbidden actions and comments with no look of their own taken out (and listed). A file that cannot honestly be
// converted here – CMYK colour, a symbol font that is not embedded, a PostScript drawing – is refused with the reason.
// The result is checked against the main rules on the written file; it is not a formal validation (veraPDF is that).
import { PL, fontkit, el, baseName } from './lib.js?v=3.12.0';
import { S, srcById } from './state.js?v=3.12.0';
import { openSheet, closeSheet, toast, busy, deliverFile } from './ui.js?v=3.12.0';
// (generated) sRGB IEC61966-2.1 ICC v2.1 display profile, written by PDF Studio from the published sRGB numbers
const ICC_B64 = 'AAAJ3AAAAAACEAAAbW50clJHQiBYWVogB+oADAADAAAAAAAAYWNzcAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAPbWAAEAAAAA0y0AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAJZGVzYwAAAPAAAABsY3BydAAAAVwAAAAhd3RwdAAAAYAAAAAUclhZWgAAAZQAAAAUZ1hZWgAAAagAAAAUYlhZWgAAAbwAAAAUclRSQwAAAdAAAAgMZ1RSQwAAAdAAAAgMYlRSQwAAAdAAAAgMZGVzYwAAAAAAAAASc1JHQiBJRUM2MTk2Ni0yLjEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAdGV4dAAAAABObyBjb3B5cmlnaHQsIHVzZSBmcmVlbHkAAAAAWFlaIAAAAAAAAPbWAAEAAAAA0y1YWVogAAAAAAAAb6QAADj2AAADj1hZWiAAAAAAAABilgAAt4cAABjcWFlaIAAAAAAAACSiAAAPgwAAts9jdXJ2AAAAAAAABAAAAAAFAAoADwAUABkAHgAjACgALQAyADcAOwBAAEUASgBPAFQAWQBeAGMAaABtAHIAdwB8AIEAhgCLAJAAlQCaAJ8ApACpAK4AsgC3ALwAwQDGAMsA0ADVANsA4ADlAOsA8AD2APsBAQEHAQ0BEwEZAR8BJQErATIBOAE+AUUBTAFSAVkBYAFnAW4BdQF8AYMBiwGSAZoBoQGpAbEBuQHBAckB0QHZAeEB6QHyAfoCAwIMAhQCHQImAi8COAJBAksCVAJdAmcCcQJ6AoQCjgKYAqICrAK2AsECywLVAuAC6wL1AwADCwMWAyEDLQM4A0MDTwNaA2YDcgN+A4oDlgOiA64DugPHA9MD4APsA/kEBgQTBCAELQQ7BEgEVQRjBHEEfgSMBJoEqAS2BMQE0wThBPAE/gUNBRwFKwU6BUkFWAVnBXcFhgWWBaYFtQXFBdUF5QX2BgYGFgYnBjcGSAZZBmoGewaMBp0GrwbABtEG4wb1BwcHGQcrBz0HTwdhB3QHhgeZB6wHvwfSB+UH+AgLCB8IMghGCFoIbgiCCJYIqgi+CNII5wj7CRAJJQk6CU8JZAl5CY8JpAm6Cc8J5Qn7ChEKJwo9ClQKagqBCpgKrgrFCtwK8wsLCyILOQtRC2kLgAuYC7ALyAvhC/kMEgwqDEMMXAx1DI4MpwzADNkM8w0NDSYNQA1aDXQNjg2pDcMN3g34DhMOLg5JDmQOfw6bDrYO0g7uDwkPJQ9BD14Peg+WD7MPzw/sEAkQJhBDEGEQfhCbELkQ1xD1ERMRMRFPEW0RjBGqEckR6BIHEiYSRRJkEoQSoxLDEuMTAxMjE0MTYxODE6QTxRPlFAYUJxRJFGoUixStFM4U8BUSFTQVVhV4FZsVvRXgFgMWJhZJFmwWjxayFtYW+hcdF0EXZReJF64X0hf3GBsYQBhlGIoYrxjVGPoZIBlFGWsZkRm3Gd0aBBoqGlEadxqeGsUa7BsUGzsbYxuKG7Ib2hwCHCocUhx7HKMczBz1HR4dRx1wHZkdwx3sHhYeQB5qHpQevh7pHxMfPh9pH5Qfvx/qIBUgQSBsIJggxCDwIRwhSCF1IaEhziH7IiciVSKCIq8i3SMKIzgjZiOUI8Ij8CQfJE0kfCSrJNolCSU4JWgllyXHJfcmJyZXJocmtyboJxgnSSd6J6sn3CgNKD8ocSiiKNQpBik4KWspnSnQKgIqNSpoKpsqzysCKzYraSudK9EsBSw5LG4soizXLQwtQS12Last4S4WLkwugi63Lu4vJC9aL5Evxy/+MDUwbDCkMNsxEjFKMYIxujHyMioyYzKbMtQzDTNGM38zuDPxNCs0ZTSeNNg1EzVNNYc1wjX9Njc2cjauNuk3JDdgN5w31zgUOFA4jDjIOQU5Qjl/Obw5+To2OnQ6sjrvOy07azuqO+g8JzxlPKQ84z0iPWE9oT3gPiA+YD6gPuA/IT9hP6I/4kAjQGRApkDnQSlBakGsQe5CMEJyQrVC90M6Q31DwEQDREdEikTORRJFVUWaRd5GIkZnRqtG8Ec1R3tHwEgFSEtIkUjXSR1JY0mpSfBKN0p9SsRLDEtTS5pL4kwqTHJMuk0CTUpNk03cTiVObk63TwBPSU+TT91QJ1BxULtRBlFQUZtR5lIxUnxSx1MTU19TqlP2VEJUj1TbVShVdVXCVg9WXFapVvdXRFeSV+BYL1h9WMtZGllpWbhaB1pWWqZa9VtFW5Vb5Vw1XIZc1l0nXXhdyV4aXmxevV8PX2Ffs2AFYFdgqmD8YU9homH1YklinGLwY0Njl2PrZEBklGTpZT1lkmXnZj1mkmboZz1nk2fpaD9olmjsaUNpmmnxakhqn2r3a09rp2v/bFdsr20IbWBtuW4SbmtuxG8eb3hv0XArcIZw4HE6cZVx8HJLcqZzAXNdc7h0FHRwdMx1KHWFdeF2Pnabdvh3VnezeBF4bnjMeSp5iXnnekZ6pXsEe2N7wnwhfIF84X1BfaF+AX5ifsJ/I3+Ef+WAR4CogQqBa4HNgjCCkoL0g1eDuoQdhICE44VHhauGDoZyhteHO4efiASIaYjOiTOJmYn+imSKyoswi5aL/IxjjMqNMY2Yjf+OZo7OjzaPnpAGkG6Q1pE/kaiSEZJ6kuOTTZO2lCCUipT0lV+VyZY0lp+XCpd1l+CYTJi4mSSZkJn8mmia1ZtCm6+cHJyJnPedZJ3SnkCerp8dn4uf+qBpoNihR6G2oiailqMGo3aj5qRWpMelOKWpphqmi6b9p26n4KhSqMSpN6mpqhyqj6sCq3Wr6axcrNCtRK24ri2uoa8Wr4uwALB1sOqxYLHWskuywrM4s660JbSctRO1irYBtnm28Ldot+C4WbjRuUq5wro7urW7LrunvCG8m70VvY++Cr6Evv+/er/1wHDA7MFnwePCX8Lbw1jD1MRRxM7FS8XIxkbGw8dBx7/IPci8yTrJuco4yrfLNsu2zDXMtc01zbXONs62zzfPuNA50LrRPNG+0j/SwdNE08bUSdTL1U7V0dZV1tjXXNfg2GTY6Nls2fHadtr724DcBdyK3RDdlt4c3qLfKd+v4DbgveFE4cziU+Lb42Pj6+Rz5PzlhOYN5pbnH+ep6DLovOlG6dDqW+rl63Dr++yG7RHtnO4o7rTvQO/M8Fjw5fFy8f/yjPMZ86f0NPTC9VD13vZt9vv3ivgZ+Kj5OPnH+lf65/t3/Af8mP0p/br+S/7c/23//w==';
// WinAnsi, Standard and MacRoman encodings (code → Unicode) and the Adobe Glyph List names this needs
const ENC = {"win":[0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,32,33,34,35,36,37,38,39,40,41,42,43,44,45,46,47,48,49,50,51,52,53,54,55,56,57,58,59,60,61,62,63,64,65,66,67,68,69,70,71,72,73,74,75,76,77,78,79,80,81,82,83,84,85,86,87,88,89,90,91,92,93,94,95,96,97,98,99,100,101,102,103,104,105,106,107,108,109,110,111,112,113,114,115,116,117,118,119,120,121,122,123,124,125,126,127,8364,0,8218,402,8222,8230,8224,8225,710,8240,352,8249,338,0,381,0,0,8216,8217,8220,8221,8226,8211,8212,732,8482,353,8250,339,0,382,376,160,161,162,163,164,165,166,167,168,169,170,171,172,173,174,175,176,177,178,179,180,181,182,183,184,185,186,187,188,189,190,191,192,193,194,195,196,197,198,199,200,201,202,203,204,205,206,207,208,209,210,211,212,213,214,215,216,217,218,219,220,221,222,223,224,225,226,227,228,229,230,231,232,233,234,235,236,237,238,239,240,241,242,243,244,245,246,247,248,249,250,251,252,253,254,255],"std":[0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,32,33,34,35,36,37,38,8217,40,41,42,43,44,45,46,47,48,49,50,51,52,53,54,55,56,57,58,59,60,61,62,63,64,65,66,67,68,69,70,71,72,73,74,75,76,77,78,79,80,81,82,83,84,85,86,87,88,89,90,91,92,93,94,95,8216,97,98,99,100,101,102,103,104,105,106,107,108,109,110,111,112,113,114,115,116,117,118,119,120,121,122,123,124,125,126,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,161,162,163,8260,165,402,167,164,39,8220,171,8249,8250,0,0,0,8211,8224,8225,183,0,182,8226,8218,8222,8221,187,8230,8240,0,191,0,96,180,710,732,175,728,729,168,0,730,184,0,733,731,711,8212,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,198,0,170,0,0,0,0,321,216,338,186,0,0,0,0,0,230,0,0,0,305,0,0,322,248,339,223,0,0,0,0],"agl":{"AEmacron":482,"Abreveacute":7854,"Abrevecyrillic":1232,"Abrevedotbelow":7862,"Abrevegrave":7856,"Abrevehookabove":7858,"Abrevetilde":7860,"Acaron":461,"Acircumflexacute":7844,"Acircumflexdotbelow":7852,"Acircumflexgrave":7846,"Acircumflexhookabove":7848,"Acircumflextilde":7850,"Acyrillic":1040,"Adblgrave":512,"Adieresiscyrillic":1234,"Adieresismacron":478,"Adotbelow":7840,"Adotmacron":480,"Ahookabove":7842,"Aiecyrillic":1236,"Ainvertedbreve":514,"Aringbelow":7680,"Bdotaccent":7682,"Bdotbelow":7684,"Becyrillic":1041,"Bhook":385,"Blinebelow":7686,"Btopbar":386,"Ccedillaacute":7688,"Cdot":266,"Cheabkhasiancyrillic":1212,"Checyrillic":1063,"Chedescenderabkhasiancyrillic":1214,"Chedescendercyrillic":1206,"Chedieresiscyrillic":1268,"Chekhakassiancyrillic":1227,"Cheverticalstrokecyrillic":1208,"Chook":391,"DZ":497,"DZcaron":452,"Dafrican":393,"Dcedilla":7696,"Dcircumflexbelow":7698,"Ddotaccent":7690,"Ddotbelow":7692,"Decyrillic":1044,"Deicoptic":1006,"Deltagreek":916,"Dhook":394,"Digammagreek":988,"Djecyrillic":1026,"Dlinebelow":7694,"Dslash":272,"Dtopbar":395,"Dz":498,"Dzcaron":453,"Dzeabkhasiancyrillic":1248,"Dzecyrillic":1029,"Dzhecyrillic":1039,"Ecedillabreve":7708,"Ecircumflexacute":7870,"Ecircumflexbelow":7704,"Ecircumflexdotbelow":7878,"Ecircumflexgrave":7872,"Ecircumflexhookabove":7874,"Ecircumflextilde":7876,"Ecyrillic":1028,"Edblgrave":516,"Edot":278,"Edotbelow":7864,"Efcyrillic":1060,"Ehookabove":7866,"Einvertedbreve":518,"Eiotifiedcyrillic":1124,"Elcyrillic":1051,"Emacronacute":7702,"Emacrongrave":7700,"Emcyrillic":1052,"Encyrillic":1053,"Endescendercyrillic":1186,"Enghecyrillic":1188,"Enhookcyrillic":1223,"Eopen":400,"Ercyrillic":1056,"Ereversed":398,"Ereversedcyrillic":1069,"Escyrillic":1057,"Esdescendercyrillic":1194,"Esh":425,"Etilde":7868,"Etildebelow":7706,"Ezh":439,"Ezhcaron":494,"Ezhreversed":440,"Fdotaccent":7710,"Feicoptic":996,"Fhook":401,"Fitacyrillic":1138,"Gacute":500,"Gammaafrican":404,"Gangiacoptic":1002,"Gcedilla":290,"Gcommaaccent":290,"Gdot":288,"Gecyrillic":1043,"Ghemiddlehookcyrillic":1172,"Ghestrokecyrillic":1170,"Gheupturncyrillic":1168,"Ghook":403,"Gjecyrillic":1027,"Gmacron":7712,"Gsmallhook":667,"Gstroke":484,"Haabkhasiancyrillic":1192,"Hadescendercyrillic":1202,"Hardsigncyrillic":1066,"Hbrevebelow":7722,"Hcedilla":7720,"Hdieresis":7718,"Hdotaccent":7714,"Hdotbelow":7716,"Horicoptic":1000,"IAcyrillic":1071,"IUcyrillic":1070,"Icaron":463,"Icyrillic":1030,"Idblgrave":520,"Idieresisacute":7726,"Idieresiscyrillic":1252,"Idot":304,"Idotbelow":7882,"Iebrevecyrillic":1238,"Iecyrillic":1045,"Ihookabove":7880,"Iicyrillic":1048,"Iinvertedbreve":522,"Iishortcyrillic":1049,"Imacroncyrillic":1250,"Iocyrillic":1025,"Iotaafrican":406,"Istroke":407,"Itildebelow":7724,"Izhitsacyrillic":1140,"Izhitsadblgravecyrillic":1142,"Jecyrillic":1032,"Kabashkircyrillic":1184,"Kacute":7728,"Kacyrillic":1050,"Kadescendercyrillic":1178,"Kahookcyrillic":1219,"Kastrokecyrillic":1182,"Kaverticalstrokecyrillic":1180,"Kcaron":488,"Kcedilla":310,"Kcommaaccent":310,"Kdotbelow":7730,"Khacyrillic":1061,"Kheicoptic":998,"Khook":408,"Kjecyrillic":1036,"Klinebelow":7732,"Koppacyrillic":1152,"Koppagreek":990,"Ksicyrillic":1134,"LJ":455,"Lcedilla":315,"Lcircumflexbelow":7740,"Lcommaaccent":315,"Ldotaccent":319,"Ldotbelow":7734,"Ldotbelowmacron":7736,"Lj":456,"Ljecyrillic":1033,"Llinebelow":7738,"Macute":7742,"Mdotaccent":7744,"Mdotbelow":7746,"Mturned":412,"NJ":458,"Ncedilla":325,"Ncircumflexbelow":7754,"Ncommaaccent":325,"Ndotaccent":7748,"Ndotbelow":7750,"Nhookleft":413,"Nj":459,"Njecyrillic":1034,"Nlinebelow":7752,"Obarredcyrillic":1256,"Obarreddieresiscyrillic":1258,"Ocaron":465,"Ocenteredtilde":415,"Ocircumflexacute":7888,"Ocircumflexdotbelow":7896,"Ocircumflexgrave":7890,"Ocircumflexhookabove":7892,"Ocircumflextilde":7894,"Ocyrillic":1054,"Odblacute":336,"Odblgrave":524,"Odieresiscyrillic":1254,"Odotbelow":7884,"Ohm":8486,"Ohookabove":7886,"Ohornacute":7898,"Ohorndotbelow":7906,"Ohorngrave":7900,"Ohornhookabove":7902,"Ohorntilde":7904,"Oi":418,"Oinvertedbreve":526,"Omacronacute":7762,"Omacrongrave":7760,"Omegacyrillic":1120,"Omegagreek":937,"Omegaroundcyrillic":1146,"Omegatitlocyrillic":1148,"Oogonek":490,"Oogonekmacron":492,"Oopen":390,"Ostrokeacute":510,"Otcyrillic":1150,"Otildeacute":7756,"Otildedieresis":7758,"Pacute":7764,"Pdotaccent":7766,"Pecyrillic":1055,"Pemiddlehookcyrillic":1190,"Phook":420,"Psicyrillic":1136,"Rcedilla":342,"Rcommaaccent":342,"Rdblgrave":528,"Rdotaccent":7768,"Rdotbelow":7770,"Rdotbelowmacron":7772,"Rinvertedbreve":530,"Rlinebelow":7774,"Rsmallinverted":641,"Rsmallinvertedsuperior":694,"Sacutedotaccent":7780,"Sampigreek":992,"Scarondotaccent":7782,"Schwa":399,"Schwacyrillic":1240,"Schwadieresiscyrillic":1242,"Scommaaccent":536,"Sdotaccent":7776,"Sdotbelow":7778,"Sdotbelowdotaccent":7784,"Shacyrillic":1064,"Shchacyrillic":1065,"Sheicoptic":994,"Shhacyrillic":1210,"Shimacoptic":1004,"Softsigncyrillic":1068,"Stigmagreek":986,"Tcedilla":354,"Tcircumflexbelow":7792,"Tcommaaccent":354,"Tdotaccent":7786,"Tdotbelow":7788,"Tecyrillic":1058,"Tedescendercyrillic":1196,"Tetsecyrillic":1204,"Thook":428,"Tlinebelow":7790,"Tonefive":444,"Tonesix":388,"Tonetwo":423,"Tretroflexhook":430,"Tsecyrillic":1062,"Tshecyrillic":1035,"Ucaron":467,"Ucircumflexbelow":7798,"Ucyrillic":1059,"Udblacute":368,"Udblgrave":532,"Udieresisacute":471,"Udieresisbelow":7794,"Udieresiscaron":473,"Udieresiscyrillic":1264,"Udieresisgrave":475,"Udieresismacron":469,"Udotbelow":7908,"Uhookabove":7910,"Uhornacute":7912,"Uhorndotbelow":7920,"Uhorngrave":7914,"Uhornhookabove":7916,"Uhorntilde":7918,"Uhungarumlautcyrillic":1266,"Uinvertedbreve":534,"Ukcyrillic":1144,"Umacroncyrillic":1262,"Umacrondieresis":7802,"Upsilonacutehooksymbolgreek":979,"Upsilonafrican":433,"Upsilondieresishooksymbolgreek":980,"Upsilonhooksymbol":978,"Ushortcyrillic":1038,"Ustraightcyrillic":1198,"Ustraightstrokecyrillic":1200,"Utildeacute":7800,"Utildebelow":7796,"Vdotbelow":7806,"Vecyrillic":1042,"Vhook":434,"Vtilde":7804,"Wdotaccent":7814,"Wdotbelow":7816,"Xdieresis":7820,"Xdotaccent":7818,"Yatcyrillic":1122,"Ydotaccent":7822,"Ydotbelow":7924,"Yericyrillic":1067,"Yerudieresiscyrillic":1272,"Yhook":435,"Yhookabove":7926,"Yicyrillic":1031,"Ytilde":7928,"Yusbigcyrillic":1130,"Yusbigiotifiedcyrillic":1132,"Yuslittlecyrillic":1126,"Yuslittleiotifiedcyrillic":1128,"Zcircumflex":7824,"Zdot":379,"Zdotbelow":7826,"Zecyrillic":1047,"Zedescendercyrillic":1176,"Zedieresiscyrillic":1246,"Zhebrevecyrillic":1217,"Zhecyrillic":1046,"Zhedescendercyrillic":1174,"Zhedieresiscyrillic":1244,"Zlinebelow":7828,"Zstroke":437,"abreveacute":7855,"abrevecyrillic":1233,"abrevedotbelow":7863,"abrevegrave":7857,"abrevehookabove":7859,"abrevetilde":7861,"acaron":462,"acircumflexacute":7845,"acircumflexdotbelow":7853,"acircumflexgrave":7847,"acircumflexhookabove":7849,"acircumflextilde":7851,"acutebelowcmb":791,"acutecmb":769,"acutelowmod":719,"acutetonecmb":833,"acyrillic":1072,"adblgrave":513,"adieresiscyrillic":1235,"adieresismacron":479,"adotbelow":7841,"adotmacron":481,"aemacron":483,"afii00208":8213,"afii08941":8356,"afii10017":1040,"afii10018":1041,"afii10019":1042,"afii10020":1043,"afii10021":1044,"afii10022":1045,"afii10023":1025,"afii10024":1046,"afii10025":1047,"afii10026":1048,"afii10027":1049,"afii10028":1050,"afii10029":1051,"afii10030":1052,"afii10031":1053,"afii10032":1054,"afii10033":1055,"afii10034":1056,"afii10035":1057,"afii10036":1058,"afii10037":1059,"afii10038":1060,"afii10039":1061,"afii10040":1062,"afii10041":1063,"afii10042":1064,"afii10043":1065,"afii10044":1066,"afii10045":1067,"afii10046":1068,"afii10047":1069,"afii10048":1070,"afii10049":1071,"afii10050":1168,"afii10051":1026,"afii10052":1027,"afii10053":1028,"afii10054":1029,"afii10055":1030,"afii10056":1031,"afii10057":1032,"afii10058":1033,"afii10059":1034,"afii10060":1035,"afii10061":1036,"afii10062":1038,"afii10065":1072,"afii10066":1073,"afii10067":1074,"afii10068":1075,"afii10069":1076,"afii10070":1077,"afii10071":1105,"afii10072":1078,"afii10073":1079,"afii10074":1080,"afii10075":1081,"afii10076":1082,"afii10077":1083,"afii10078":1084,"afii10079":1085,"afii10080":1086,"afii10081":1087,"afii10082":1088,"afii10083":1089,"afii10084":1090,"afii10085":1091,"afii10086":1092,"afii10087":1093,"afii10088":1094,"afii10089":1095,"afii10090":1096,"afii10091":1097,"afii10092":1098,"afii10093":1099,"afii10094":1100,"afii10095":1101,"afii10096":1102,"afii10097":1103,"afii10098":1169,"afii10099":1106,"afii10100":1107,"afii10101":1108,"afii10102":1109,"afii10103":1110,"afii10104":1111,"afii10105":1112,"afii10106":1113,"afii10107":1114,"afii10108":1115,"afii10109":1116,"afii10110":1118,"afii10145":1039,"afii10146":1122,"afii10147":1138,"afii10148":1140,"afii10193":1119,"afii10194":1123,"afii10195":1139,"afii10196":1141,"afii10846":1241,"afii299":8206,"afii300":8207,"afii301":8205,"afii57636":8362,"afii57645":1470,"afii57658":1475,"afii57664":1488,"afii57665":1489,"afii57666":1490,"afii57667":1491,"afii57668":1492,"afii57669":1493,"afii57670":1494,"afii57671":1495,"afii57672":1496,"afii57673":1497,"afii57674":1498,"afii57675":1499,"afii57676":1500,"afii57677":1501,"afii57678":1502,"afii57679":1503,"afii57680":1504,"afii57681":1505,"afii57682":1506,"afii57683":1507,"afii57684":1508,"afii57685":1509,"afii57686":1510,"afii57687":1511,"afii57688":1512,"afii57689":1513,"afii57690":1514,"afii57694":64298,"afii57695":64299,"afii57700":64331,"afii57705":64287,"afii57716":1520,"afii57717":1521,"afii57718":1522,"afii57723":64309,"afii57793":1460,"afii57794":1461,"afii57795":1462,"afii57796":1467,"afii57797":1464,"afii57798":1463,"afii57799":1456,"afii57800":1458,"afii57801":1457,"afii57802":1459,"afii57803":1474,"afii57804":1473,"afii57806":1465,"afii57807":1468,"afii57839":1469,"afii57841":1471,"afii57842":1472,"afii57929":700,"afii61248":8453,"afii61289":8467,"afii61352":8470,"afii61573":8236,"afii61574":8237,"afii61575":8238,"afii61664":8204,"afii64937":701,"ahookabove":7843,"aiecyrillic":1237,"ainvertedbreve":515,"alef":1488,"alefdageshhebrew":64304,"alefhebrew":1488,"aleflamedhebrew":64335,"alefpatahhebrew":64302,"alefqamatshebrew":64303,"apostrophemod":700,"arighthalfring":7834,"aringbelow":7681,"arrowheaddownmod":709,"arrowheadleftmod":706,"arrowheadrightmod":707,"arrowheadupmod":708,"arrowupdownbase":8616,"ascript":593,"ascriptturned":594,"aturned":592,"ayin":1506,"ayinaltonehebrew":64288,"ayinhebrew":1506,"bdotaccent":7683,"bdotbelow":7685,"beamedsixteenthnotes":9836,"becyrillic":1073,"bet":1489,"betasymbolgreek":976,"betdagesh":64305,"betdageshhebrew":64305,"bethebrew":1489,"betrafehebrew":64332,"bhook":595,"bilabialclick":664,"blackcircle":9679,"blackdownpointingtriangle":9660,"blackleftpointingpointer":9668,"blackrectangle":9644,"blackrightpointingpointer":9658,"blacksmallsquare":9642,"blacksmilingface":9787,"blacksquare":9632,"blackuppointingtriangle":9650,"blinebelow":7687,"brevebelowcmb":814,"brevecmb":774,"breveinvertedbelowcmb":815,"breveinvertedcmb":785,"breveinverteddoublecmb":865,"bridgebelowcmb":810,"bridgeinvertedbelowcmb":826,"bstroke":384,"btopbar":387,"bulletinverse":9688,"bulletoperator":8729,"candrabinducmb":784,"careof":8453,"caronbelowcmb":812,"caroncmb":780,"ccedillaacute":7689,"ccurl":597,"cdot":267,"cedillacmb":807,"cheabkhasiancyrillic":1213,"checyrillic":1095,"chedescenderabkhasiancyrillic":1215,"chedescendercyrillic":1207,"chedieresiscyrillic":1269,"chekhakassiancyrillic":1228,"cheverticalstrokecyrillic":1209,"chook":392,"circlewithlefthalfblack":9680,"circlewithrighthalfblack":9681,"circumflexbelowcmb":813,"circumflexcmb":770,"clickalveolar":450,"clickdental":448,"clicklateral":449,"clickretroflex":451,"clubsuitblack":9827,"colonsign":8353,"colontriangularhalfmod":721,"colontriangularmod":720,"commaabovecmb":787,"commaaboverightcmb":789,"commareversedabovecmb":788,"commareversedmod":701,"commaturnedabovecmb":786,"commaturnedmod":699,"compass":9788,"cruzeiro":8354,"cstretched":663,"dagesh":1468,"dageshhebrew":1468,"dalet":1491,"daletdagesh":64307,"daletdageshhebrew":64307,"dalethebrew":1491,"dargahebrew":1447,"dargalefthebrew":1447,"dasiapneumatacyrilliccmb":1157,"dblarchinvertedbelowcmb":811,"dblarrowleft":8660,"dblgravecmb":783,"dbllowline":8215,"dbllowlinecmb":819,"dbloverlinecmb":831,"dblprimemod":698,"dblverticalbar":8214,"dblverticallineabovecmb":782,"dcedilla":7697,"dcircumflexbelow":7699,"ddotaccent":7691,"ddotbelow":7693,"decyrillic":1076,"dehihebrew":1453,"deicoptic":1007,"deltaturned":397,"dezh":676,"dhook":599,"dialytikatonos":901,"dialytikatonoscmb":836,"dieresisbelowcmb":804,"dieresiscmb":776,"divisionslash":8725,"djecyrillic":1106,"dlinebelow":7695,"dmacron":273,"dotaccentcmb":775,"dotbelowcmb":803,"dotlessjstrokehook":644,"dottedcircle":9676,"doubleyodpatah":64287,"doubleyodpatahhebrew":64287,"downtackbelowcmb":798,"downtackmod":725,"dtail":598,"dtopbar":396,"dz":499,"dzaltone":675,"dzcaron":454,"dzcurl":677,"dzeabkhasiancyrillic":1249,"dzecyrillic":1109,"dzhecyrillic":1119,"earth":9793,"ecedillabreve":7709,"ecircumflexacute":7871,"ecircumflexbelow":7705,"ecircumflexdotbelow":7879,"ecircumflexgrave":7873,"ecircumflexhookabove":7875,"ecircumflextilde":7877,"ecyrillic":1108,"edblgrave":517,"edot":279,"edotbelow":7865,"efcyrillic":1092,"ehookabove":7867,"eighthnotebeamed":9835,"eightinferior":8328,"eightsuperior":8312,"einvertedbreve":519,"eiotifiedcyrillic":1125,"elcyrillic":1083,"emacronacute":7703,"emacrongrave":7701,"emcyrillic":1084,"encyrillic":1085,"endescendercyrillic":1187,"enghecyrillic":1189,"enhookcyrillic":1224,"enspace":8194,"eopen":603,"eopenclosed":666,"eopenreversed":604,"eopenreversedclosed":606,"eopenreversedhook":605,"ercyrillic":1088,"ereversed":600,"ereversedcyrillic":1101,"escyrillic":1089,"esdescendercyrillic":1195,"esh":643,"eshcurl":646,"eshreversedloop":426,"eshsquatreversed":645,"etilde":7869,"etildebelow":7707,"etnahtafoukhhebrew":1425,"etnahtafoukhlefthebrew":1425,"etnahtahebrew":1425,"etnahtalefthebrew":1425,"eturned":477,"euro":8364,"ezh":658,"ezhcaron":495,"ezhcurl":659,"ezhreversed":441,"ezhtail":442,"fdotaccent":7711,"feicoptic":997,"fi":64257,"finalkaf":1498,"finalkafdagesh":64314,"finalkafdageshhebrew":64314,"finalkafhebrew":1498,"finalmem":1501,"finalmemhebrew":1501,"finalnun":1503,"finalnunhebrew":1503,"finalpe":1507,"finalpehebrew":1507,"finaltsadi":1509,"finaltsadihebrew":1509,"firsttonechinese":713,"fitacyrillic":1139,"fiveinferior":8325,"fivesuperior":8309,"fl":64258,"fourinferior":8324,"foursuperior":8308,"fourthtonechinese":715,"gacute":501,"gammalatinsmall":611,"gammasuperior":736,"gangiacoptic":1003,"gcedilla":291,"gcommaaccent":291,"gdot":289,"gecyrillic":1075,"gereshaccenthebrew":1436,"gereshhebrew":1523,"gereshmuqdamhebrew":1437,"gershayimaccenthebrew":1438,"gershayimhebrew":1524,"ghemiddlehookcyrillic":1173,"ghestrokecyrillic":1171,"gheupturncyrillic":1169,"ghook":608,"gimel":1490,"gimeldagesh":64306,"gimeldageshhebrew":64306,"gimelhebrew":1490,"gjecyrillic":1107,"glottalinvertedstroke":446,"glottalstop":660,"glottalstopinverted":662,"glottalstopmod":704,"glottalstopreversed":661,"glottalstopreversedmod":705,"glottalstopreversedsuperior":740,"glottalstopstroke":673,"glottalstopstrokereversed":674,"gmacron":7713,"gravebelowcmb":790,"gravecmb":768,"gravelowmod":718,"gravetonecmb":832,"gscript":609,"gstroke":485,"haabkhasiancyrillic":1193,"hadescendercyrillic":1203,"hardsigncyrillic":1098,"hatafpatah":1458,"hatafpatah16":1458,"hatafpatah23":1458,"hatafpatah2f":1458,"hatafpatahhebrew":1458,"hatafpatahnarrowhebrew":1458,"hatafpatahquarterhebrew":1458,"hatafpatahwidehebrew":1458,"hatafqamats":1459,"hatafqamats1b":1459,"hatafqamats28":1459,"hatafqamats34":1459,"hatafqamatshebrew":1459,"hatafqamatsnarrowhebrew":1459,"hatafqamatsquarterhebrew":1459,"hatafqamatswidehebrew":1459,"hatafsegol":1457,"hatafsegol17":1457,"hatafsegol24":1457,"hatafsegol30":1457,"hatafsegolhebrew":1457,"hatafsegolnarrowhebrew":1457,"hatafsegolquarterhebrew":1457,"hatafsegolwidehebrew":1457,"hbrevebelow":7723,"hcedilla":7721,"hdieresis":7719,"hdotaccent":7715,"hdotbelow":7717,"he":1492,"heartsuitblack":9829,"hedagesh":64308,"hedageshhebrew":64308,"hehebrew":1492,"henghook":615,"het":1495,"hethebrew":1495,"hhook":614,"hhooksuperior":689,"hiriq":1460,"hiriq14":1460,"hiriq21":1460,"hiriq2d":1460,"hiriqhebrew":1460,"hiriqnarrowhebrew":1460,"hiriqquarterhebrew":1460,"hiriqwidehebrew":1460,"hlinebelow":7830,"holam":1465,"holam19":1465,"holam26":1465,"holam32":1465,"holamhebrew":1465,"holamnarrowhebrew":1465,"holamquarterhebrew":1465,"holamwidehebrew":1465,"hookcmb":777,"hookpalatalizedbelowcmb":801,"hookretroflexbelowcmb":802,"horicoptic":1001,"horizontalbar":8213,"horncmb":795,"hsuperior":688,"hturned":613,"hungarumlautcmb":779,"hv":405,"hyphentwo":8208,"iacyrillic":1103,"icaron":464,"icyrillic":1110,"idblgrave":521,"idieresisacute":7727,"idieresiscyrillic":1253,"idotbelow":7883,"iebrevecyrillic":1239,"iecyrillic":1077,"ihookabove":7881,"iicyrillic":1080,"iinvertedbreve":523,"iishortcyrillic":1081,"ilde":732,"iluyhebrew":1452,"imacroncyrillic":1251,"increment":8710,"integralbottom":8993,"integraltop":8992,"iocyrillic":1105,"iotalatin":617,"istroke":616,"itildebelow":7725,"iucyrillic":1102,"izhitsacyrillic":1141,"izhitsadblgravecyrillic":1143,"jcaron":496,"jcrossedtail":669,"jdotlessstroke":607,"jecyrillic":1112,"jsuperior":690,"kabashkircyrillic":1185,"kacute":7729,"kacyrillic":1082,"kadescendercyrillic":1179,"kaf":1499,"kafdagesh":64315,"kafdageshhebrew":64315,"kafhebrew":1499,"kafrafehebrew":64333,"kahookcyrillic":1220,"kappasymbolgreek":1008,"kastrokecyrillic":1183,"kaverticalstrokecyrillic":1181,"kcaron":489,"kcedilla":311,"kcommaaccent":311,"kdotbelow":7731,"khacyrillic":1093,"kheicoptic":999,"khook":409,"kjecyrillic":1116,"klinebelow":7733,"koppacyrillic":1153,"koroniscmb":835,"ksicyrillic":1135,"kturned":670,"lambdastroke":411,"lamed":1500,"lameddagesh":64316,"lameddageshhebrew":64316,"lamedhebrew":1500,"lbar":410,"lbelt":620,"lcedilla":316,"lcircumflexbelow":7741,"lcommaaccent":316,"ldotaccent":320,"ldotbelow":7735,"ldotbelowmacron":7737,"leftangleabovecmb":794,"lefttackbelowcmb":792,"lezh":622,"lhookretroflex":621,"lj":457,"ljecyrillic":1113,"llinebelow":7739,"lmiddletilde":619,"logicalnotreversed":8976,"lowlinecmb":818,"lsquare":8467,"macronbelowcmb":817,"macroncmb":772,"macronlowmod":717,"macute":7743,"mahapakhhebrew":1444,"mahapakhlefthebrew":1444,"maqafhebrew":1470,"mars":9794,"masoracirclehebrew":1455,"mdotaccent":7745,"mdotbelow":7747,"mem":1502,"memdagesh":64318,"memdageshhebrew":64318,"memhebrew":1502,"merkhahebrew":1445,"merkhakefulahebrew":1446,"merkhakefulalefthebrew":1446,"merkhalefthebrew":1445,"mhook":625,"middot":183,"minusbelowcmb":800,"minusmod":727,"mlonglegturned":624,"mturned":623,"mu1":181,"mugreek":956,"munahhebrew":1443,"munahlefthebrew":1443,"musicsharpsign":9839,"nbspace":160,"ncedilla":326,"ncircumflexbelow":7755,"ncommaaccent":326,"ndotaccent":7749,"ndotbelow":7751,"newsheqelsign":8362,"nhookleft":626,"nhookretroflex":627,"nineinferior":8329,"ninesuperior":8313,"nj":460,"njecyrillic":1114,"nlegrightlong":414,"nlinebelow":7753,"nonbreakingspace":160,"notidentical":8802,"nsuperior":8319,"numeralsigngreek":884,"numeralsignlowergreek":885,"numero":8470,"nun":1504,"nundagesh":64320,"nundageshhebrew":64320,"nunhebrew":1504,"obarred":629,"obarredcyrillic":1257,"obarreddieresiscyrillic":1259,"ocaron":466,"ocircumflexacute":7889,"ocircumflexdotbelow":7897,"ocircumflexgrave":7891,"ocircumflexhookabove":7893,"ocircumflextilde":7895,"ocyrillic":1086,"odblacute":337,"odblgrave":525,"odieresiscyrillic":1255,"odotbelow":7885,"ogonekcmb":808,"ohookabove":7887,"ohornacute":7899,"ohorndotbelow":7907,"ohorngrave":7901,"ohornhookabove":7903,"ohorntilde":7905,"oi":419,"oinvertedbreve":527,"olehebrew":1451,"omacronacute":7763,"omacrongrave":7761,"omegacyrillic":1121,"omegalatinclosed":631,"omegaroundcyrillic":1147,"omegatitlocyrillic":1149,"oneinferior":8321,"onesuperior":185,"oogonek":491,"oogonekmacron":493,"oopen":596,"ostrokeacute":511,"otcyrillic":1151,"otildeacute":7757,"otildedieresis":7759,"overline":8254,"overlinecmb":773,"overscore":175,"pacute":7765,"palatalizationcyrilliccmb":1156,"palochkacyrillic":1216,"paseqhebrew":1472,"pashtahebrew":1433,"patah":1463,"patah11":1463,"patah1d":1463,"patah2a":1463,"patahhebrew":1463,"patahnarrowhebrew":1463,"patahquarterhebrew":1463,"patahwidehebrew":1463,"pazerhebrew":1441,"pdotaccent":7767,"pe":1508,"pecyrillic":1087,"pedagesh":64324,"pedageshhebrew":64324,"pefinaldageshhebrew":64323,"pehebrew":1508,"pemiddlehookcyrillic":1191,"perafehebrew":64334,"perispomenigreekcmb":834,"philatin":632,"phisymbolgreek":981,"phook":421,"pisymbolgreek":982,"plusbelowcmb":799,"plusmod":726,"primemod":697,"psicyrillic":1137,"psilipneumatacyrilliccmb":1158,"qadmahebrew":1448,"qamats":1464,"qamats10":1464,"qamats1a":1464,"qamats1c":1464,"qamats27":1464,"qamats29":1464,"qamats33":1464,"qamatsde":1464,"qamatshebrew":1464,"qamatsnarrowhebrew":1464,"qamatsqatanhebrew":1464,"qamatsqatannarrowhebrew":1464,"qamatsqatanquarterhebrew":1464,"qamatsqatanwidehebrew":1464,"qamatsquarterhebrew":1464,"qamatswidehebrew":1464,"qarneyparahebrew":1439,"qhook":672,"qof":1511,"qofdagesh":64327,"qofdageshhebrew":64327,"qofhebrew":1511,"quarternote":9833,"qubuts":1467,"qubuts18":1467,"qubuts25":1467,"qubuts31":1467,"qubutshebrew":1467,"qubutsnarrowhebrew":1467,"qubutsquarterhebrew":1467,"qubutswidehebrew":1467,"questiongreek":894,"quoteleftreversed":8219,"quoterightn":329,"rafe":1471,"rafehebrew":1471,"ramshorn":612,"rcedilla":343,"rcommaaccent":343,"rdblgrave":529,"rdotaccent":7769,"rdotbelow":7771,"rdotbelowmacron":7773,"resh":1512,"reshdageshhebrew":64328,"reshhebrew":1512,"reviahebrew":1431,"reviamugrashhebrew":1431,"rfishhook":638,"rfishhookreversed":639,"rhook":637,"rhookturned":635,"rhookturnedsuperior":693,"rhosymbolgreek":1009,"rhotichookmod":734,"rightangle":8735,"righttackbelowcmb":793,"ringbelowcmb":805,"ringcmb":778,"ringhalfleft":703,"ringhalfleftbelowcmb":796,"ringhalfleftcentered":723,"ringhalfright":702,"ringhalfrightbelowcmb":825,"ringhalfrightcentered":722,"rinvertedbreve":531,"rlinebelow":7775,"rlongleg":636,"rlonglegturned":634,"rturned":633,"rturnedsuperior":692,"sacutedotaccent":7781,"samekh":1505,"samekhdagesh":64321,"samekhdageshhebrew":64321,"samekhhebrew":1505,"scarondotaccent":7783,"schwa":601,"schwacyrillic":1241,"schwadieresiscyrillic":1243,"schwahook":602,"scommaaccent":537,"sdotaccent":7777,"sdotbelow":7779,"sdotbelowdotaccent":7785,"seagullbelowcmb":828,"secondtonechinese":714,"segol":1462,"segol13":1462,"segol1f":1462,"segol2c":1462,"segolhebrew":1462,"segolnarrowhebrew":1462,"segolquarterhebrew":1462,"segoltahebrew":1426,"segolwidehebrew":1462,"seveninferior":8327,"sevensuperior":8311,"sfthyphen":173,"shacyrillic":1096,"shadedark":9619,"shadelight":9617,"shademedium":9618,"shalshelethebrew":1427,"shchacyrillic":1097,"sheicoptic":995,"sheqel":8362,"sheqelhebrew":8362,"sheva":1456,"sheva115":1456,"sheva15":1456,"sheva22":1456,"sheva2e":1456,"shevahebrew":1456,"shevanarrowhebrew":1456,"shevaquarterhebrew":1456,"shevawidehebrew":1456,"shhacyrillic":1211,"shimacoptic":1005,"shin":1513,"shindagesh":64329,"shindageshhebrew":64329,"shindageshshindot":64300,"shindageshshindothebrew":64300,"shindageshsindot":64301,"shindageshsindothebrew":64301,"shindothebrew":1473,"shinhebrew":1513,"shinshindot":64298,"shinshindothebrew":64298,"shinsindot":64299,"shinsindothebrew":64299,"shook":642,"sigmafinal":962,"sigmalunatesymbolgreek":1010,"siluqhebrew":1469,"siluqlefthebrew":1469,"sindothebrew":1474,"sixinferior":8326,"sixsuperior":8310,"slong":383,"slongdotaccent":7835,"sofpasuqhebrew":1475,"softhyphen":173,"softsigncyrillic":1100,"soliduslongoverlaycmb":824,"solidusshortoverlaycmb":823,"spacehackarabic":32,"spadesuitblack":9824,"squarebelowcmb":827,"strokelongoverlaycmb":822,"strokeshortoverlaycmb":821,"tav":1514,"tavdages":64330,"tavdagesh":64330,"tavdageshhebrew":64330,"tavhebrew":1514,"tccurl":680,"tcedilla":355,"tcircumflexbelow":7793,"tcommaaccent":355,"tdieresis":7831,"tdotaccent":7787,"tdotbelow":7789,"tecyrillic":1090,"tedescendercyrillic":1197,"telishagedolahebrew":1440,"telishaqetanahebrew":1449,"tesh":679,"tet":1496,"tetdagesh":64312,"tetdageshhebrew":64312,"tethebrew":1496,"tetsecyrillic":1205,"tevirhebrew":1435,"tevirlefthebrew":1435,"thetasymbolgreek":977,"thook":429,"thousandcyrillic":1154,"threeinferior":8323,"threesuperior":179,"tildebelowcmb":816,"tildecmb":771,"tildedoublecmb":864,"tildeoverlaycmb":820,"tildeverticalcmb":830,"tipehahebrew":1430,"tipehalefthebrew":1430,"titlocyrilliccmb":1155,"tlinebelow":7791,"tonebarextrahighmod":741,"tonebarextralowmod":745,"tonebarhighmod":742,"tonebarlowmod":744,"tonebarmidmod":743,"tonefive":445,"tonesix":389,"tonetwo":424,"tpalatalhook":427,"tretroflexhook":648,"ts":678,"tsadi":1510,"tsadidagesh":64326,"tsadidageshhebrew":64326,"tsadihebrew":1510,"tsecyrillic":1094,"tsere":1461,"tsere12":1461,"tsere1e":1461,"tsere2b":1461,"tserehebrew":1461,"tserenarrowhebrew":1461,"tserequarterhebrew":1461,"tserewidehebrew":1461,"tshecyrillic":1115,"tturned":647,"twoinferior":8322,"twostroke":443,"twosuperior":178,"ubar":649,"ucaron":468,"ucircumflexbelow":7799,"ucyrillic":1091,"udblacute":369,"udblgrave":533,"udieresisacute":472,"udieresisbelow":7795,"udieresiscaron":474,"udieresiscyrillic":1265,"udieresisgrave":476,"udieresismacron":470,"udotbelow":7909,"uhookabove":7911,"uhornacute":7913,"uhorndotbelow":7921,"uhorngrave":7915,"uhornhookabove":7917,"uhorntilde":7919,"uhungarumlautcyrillic":1267,"uinvertedbreve":535,"ukcyrillic":1145,"umacroncyrillic":1263,"umacrondieresis":7803,"upperdothebrew":1476,"upsilonlatin":650,"uptackbelowcmb":797,"uptackmod":724,"ushortcyrillic":1118,"ustraightcyrillic":1199,"ustraightstrokecyrillic":1201,"utildeacute":7801,"utildebelow":7797,"vav":1493,"vavdagesh":64309,"vavdagesh65":64309,"vavdageshhebrew":64309,"vavhebrew":1493,"vavholam":64331,"vavholamhebrew":64331,"vavvavhebrew":1520,"vavyodhebrew":1521,"vdotbelow":7807,"vecyrillic":1074,"venus":9792,"verticalbar":124,"verticallineabovecmb":781,"verticallinebelowcmb":809,"verticallinelowmod":716,"verticallinemod":712,"vhook":651,"vtilde":7805,"vturned":652,"wdotaccent":7815,"wdotbelow":7817,"whitebullet":9702,"whitecircle":9675,"whitecircleinverse":9689,"whitesmallsquare":9643,"whitesmilingface":9786,"whitesquare":9633,"won":8361,"wring":7832,"wsuperior":695,"wturned":653,"wynn":447,"xabovecmb":829,"xdieresis":7821,"xdotaccent":7819,"xsuperior":739,"yatcyrillic":1123,"ydotaccent":7823,"ydotbelow":7925,"yerahbenyomohebrew":1450,"yerahbenyomolefthebrew":1450,"yericyrillic":1099,"yerudieresiscyrillic":1273,"yetivhebrew":1434,"yhook":436,"yhookabove":7927,"yicyrillic":1111,"yod":1497,"yoddagesh":64313,"yoddageshhebrew":64313,"yodhebrew":1497,"yodyodhebrew":1522,"yodyodpatahhebrew":64287,"yotgreek":1011,"ypogegrammeni":890,"ypogegrammenigreekcmb":837,"yr":422,"yring":7833,"ysuperior":696,"ytilde":7929,"yturned":654,"yusbigcyrillic":1131,"yusbigiotifiedcyrillic":1133,"yuslittlecyrillic":1127,"yuslittleiotifiedcyrillic":1129,"zaqefgadolhebrew":1429,"zaqefqatanhebrew":1428,"zarqahebrew":1432,"zayin":1494,"zayindagesh":64310,"zayindageshhebrew":64310,"zayinhebrew":1494,"zcircumflex":7825,"zcurl":657,"zdot":380,"zdotbelow":7827,"zecyrillic":1079,"zedescendercyrillic":1177,"zedieresiscyrillic":1247,"zeroinferior":8320,"zerowidthnonjoiner":8204,"zerowidthspace":8203,"zhebrevecyrillic":1218,"zhecyrillic":1078,"zhedescendercyrillic":1175,"zhedieresiscyrillic":1245,"zinorhebrew":1454,"zlinebelow":7829,"zretroflexhook":656,"zstroke":438,"A":65,"AE":198,"AEacute":508,"Aacute":193,"Abreve":258,"Acircumflex":194,"Adieresis":196,"Agrave":192,"Alpha":913,"Alphatonos":902,"Amacron":256,"Aogonek":260,"Aring":197,"Aringacute":506,"Atilde":195,"B":66,"Beta":914,"C":67,"Cacute":262,"Ccaron":268,"Ccedilla":199,"Ccircumflex":264,"Cdotaccent":266,"Chi":935,"D":68,"Dcaron":270,"Dcroat":272,"Delta":8710,"E":69,"Eacute":201,"Ebreve":276,"Ecaron":282,"Ecircumflex":202,"Edieresis":203,"Edotaccent":278,"Egrave":200,"Emacron":274,"Eng":330,"Eogonek":280,"Epsilon":917,"Epsilontonos":904,"Eta":919,"Etatonos":905,"Eth":208,"Euro":8364,"F":70,"G":71,"Gamma":915,"Gbreve":286,"Gcaron":486,"Gcircumflex":284,"Gdotaccent":288,"H":72,"H18533":9679,"H18543":9642,"H18551":9643,"H22073":9633,"Hbar":294,"Hcircumflex":292,"I":73,"IJ":306,"Iacute":205,"Ibreve":300,"Icircumflex":206,"Idieresis":207,"Idotaccent":304,"Ifraktur":8465,"Igrave":204,"Imacron":298,"Iogonek":302,"Iota":921,"Iotadieresis":938,"Iotatonos":906,"Itilde":296,"J":74,"Jcircumflex":308,"K":75,"Kappa":922,"L":76,"Lacute":313,"Lambda":923,"Lcaron":317,"Ldot":319,"Lslash":321,"M":77,"Mu":924,"N":78,"Nacute":323,"Ncaron":327,"Ntilde":209,"Nu":925,"O":79,"OE":338,"Oacute":211,"Obreve":334,"Ocircumflex":212,"Odieresis":214,"Ograve":210,"Ohorn":416,"Ohungarumlaut":336,"Omacron":332,"Omega":8486,"Omegatonos":911,"Omicron":927,"Omicrontonos":908,"Oslash":216,"Oslashacute":510,"Otilde":213,"P":80,"Phi":934,"Pi":928,"Psi":936,"Q":81,"R":82,"Racute":340,"Rcaron":344,"Rfraktur":8476,"Rho":929,"S":83,"SF010000":9484,"SF020000":9492,"SF030000":9488,"SF040000":9496,"SF050000":9532,"SF060000":9516,"SF070000":9524,"SF080000":9500,"SF090000":9508,"SF100000":9472,"SF110000":9474,"SF190000":9569,"SF200000":9570,"SF210000":9558,"SF220000":9557,"SF230000":9571,"SF240000":9553,"SF250000":9559,"SF260000":9565,"SF270000":9564,"SF280000":9563,"SF360000":9566,"SF370000":9567,"SF380000":9562,"SF390000":9556,"SF400000":9577,"SF410000":9574,"SF420000":9568,"SF430000":9552,"SF440000":9580,"SF450000":9575,"SF460000":9576,"SF470000":9572,"SF480000":9573,"SF490000":9561,"SF500000":9560,"SF510000":9554,"SF520000":9555,"SF530000":9579,"SF540000":9578,"Sacute":346,"Scaron":352,"Scedilla":350,"Scircumflex":348,"Sigma":931,"T":84,"Tau":932,"Tbar":358,"Tcaron":356,"Theta":920,"Thorn":222,"U":85,"Uacute":218,"Ubreve":364,"Ucircumflex":219,"Udieresis":220,"Ugrave":217,"Uhorn":431,"Uhungarumlaut":368,"Umacron":362,"Uogonek":370,"Upsilon":933,"Upsilon1":978,"Upsilondieresis":939,"Upsilontonos":910,"Uring":366,"Utilde":360,"V":86,"W":87,"Wacute":7810,"Wcircumflex":372,"Wdieresis":7812,"Wgrave":7808,"X":88,"Xi":926,"Y":89,"Yacute":221,"Ycircumflex":374,"Ydieresis":376,"Ygrave":7922,"Z":90,"Zacute":377,"Zcaron":381,"Zdotaccent":379,"Zeta":918,"a":97,"aacute":225,"abreve":259,"acircumflex":226,"acute":180,"acutecomb":769,"adieresis":228,"ae":230,"aeacute":509,"agrave":224,"alpha":945,"alphatonos":940,"amacron":257,"ampersand":38,"anoteleia":903,"aogonek":261,"approxequal":8776,"aring":229,"aringacute":507,"arrowboth":8596,"arrowdblboth":8660,"arrowdown":8595,"arrowleft":8592,"arrowright":8594,"arrowup":8593,"arrowupdn":8597,"arrowupdnbse":8616,"asciicircum":94,"asciitilde":126,"asterisk":42,"at":64,"atilde":227,"b":98,"backslash":92,"bar":124,"beta":946,"block":9608,"braceleft":123,"braceright":125,"bracketleft":91,"bracketright":93,"breve":728,"brokenbar":166,"bullet":8226,"c":99,"cacute":263,"caron":711,"ccaron":269,"ccedilla":231,"ccircumflex":265,"cdotaccent":267,"cedilla":184,"cent":162,"chi":967,"circle":9675,"circumflex":710,"club":9827,"colon":58,"colonmonetary":8353,"comma":44,"copyright":169,"currency":164,"d":100,"dagger":8224,"daggerdbl":8225,"dcaron":271,"dcroat":273,"degree":176,"delta":948,"diamond":9830,"dieresis":168,"dieresistonos":901,"divide":247,"dkshade":9619,"dnblock":9604,"dollar":36,"dong":8363,"dotaccent":729,"dotbelowcomb":803,"dotlessi":305,"e":101,"eacute":233,"ebreve":277,"ecaron":283,"ecircumflex":234,"edieresis":235,"edotaccent":279,"egrave":232,"eight":56,"ellipsis":8230,"emacron":275,"emdash":8212,"endash":8211,"eng":331,"eogonek":281,"epsilon":949,"epsilontonos":941,"equal":61,"equivalence":8801,"estimated":8494,"eta":951,"etatonos":942,"eth":240,"exclam":33,"exclamdbl":8252,"exclamdown":161,"f":102,"female":9792,"figuredash":8210,"filledbox":9632,"filledrect":9644,"five":53,"fiveeighths":8541,"florin":402,"four":52,"fraction":8260,"franc":8355,"g":103,"gamma":947,"gbreve":287,"gcaron":487,"gcircumflex":285,"gdotaccent":289,"germandbls":223,"grave":96,"gravecomb":768,"greater":62,"greaterequal":8805,"guillemotleft":171,"guillemotright":187,"guilsinglleft":8249,"guilsinglright":8250,"h":104,"hbar":295,"hcircumflex":293,"heart":9829,"hookabovecomb":777,"house":8962,"hungarumlaut":733,"hyphen":45,"i":105,"iacute":237,"ibreve":301,"icircumflex":238,"idieresis":239,"igrave":236,"ij":307,"imacron":299,"infinity":8734,"integral":8747,"integralbt":8993,"integraltp":8992,"intersection":8745,"invbullet":9688,"invcircle":9689,"invsmileface":9787,"iogonek":303,"iota":953,"iotadieresis":970,"iotadieresistonos":912,"iotatonos":943,"itilde":297,"j":106,"jcircumflex":309,"k":107,"kappa":954,"kgreenlandic":312,"l":108,"lacute":314,"lambda":955,"lcaron":318,"ldot":320,"less":60,"lessequal":8804,"lfblock":9612,"lira":8356,"logicalnot":172,"longs":383,"lozenge":9674,"lslash":322,"ltshade":9617,"m":109,"macron":175,"male":9794,"minus":8722,"minute":8242,"mu":181,"multiply":215,"musicalnote":9834,"musicalnotedbl":9835,"n":110,"nacute":324,"napostrophe":329,"ncaron":328,"nine":57,"notequal":8800,"ntilde":241,"nu":957,"numbersign":35,"o":111,"oacute":243,"obreve":335,"ocircumflex":244,"odieresis":246,"oe":339,"ogonek":731,"ograve":242,"ohorn":417,"ohungarumlaut":337,"omacron":333,"omega":969,"omega1":982,"omegatonos":974,"omicron":959,"omicrontonos":972,"one":49,"onedotenleader":8228,"oneeighth":8539,"onehalf":189,"onequarter":188,"onethird":8531,"openbullet":9702,"ordfeminine":170,"ordmasculine":186,"orthogonal":8735,"oslash":248,"oslashacute":511,"otilde":245,"p":112,"paragraph":182,"parenleft":40,"parenright":41,"partialdiff":8706,"percent":37,"period":46,"periodcentered":183,"perthousand":8240,"peseta":8359,"phi":966,"phi1":981,"pi":960,"plus":43,"plusminus":177,"prescription":8478,"product":8719,"psi":968,"q":113,"question":63,"questiondown":191,"quotedbl":34,"quotedblbase":8222,"quotedblleft":8220,"quotedblright":8221,"quoteleft":8216,"quotereversed":8219,"quoteright":8217,"quotesinglbase":8218,"quotesingle":39,"r":114,"racute":341,"radical":8730,"rcaron":345,"registered":174,"revlogicalnot":8976,"rho":961,"ring":730,"rtblock":9616,"s":115,"sacute":347,"scaron":353,"scedilla":351,"scircumflex":349,"second":8243,"section":167,"semicolon":59,"seven":55,"seveneighths":8542,"shade":9618,"sigma":963,"sigma1":962,"six":54,"slash":47,"smileface":9786,"space":32,"spade":9824,"sterling":163,"summation":8721,"sun":9788,"t":116,"tau":964,"tbar":359,"tcaron":357,"theta":952,"theta1":977,"thorn":254,"three":51,"threeeighths":8540,"threequarters":190,"tilde":732,"tildecomb":771,"tonos":900,"trademark":8482,"triagdn":9660,"triaglf":9668,"triagrt":9658,"triagup":9650,"two":50,"twodotenleader":8229,"twothirds":8532,"u":117,"uacute":250,"ubreve":365,"ucircumflex":251,"udieresis":252,"ugrave":249,"uhorn":432,"uhungarumlaut":369,"umacron":363,"underscore":95,"underscoredbl":8215,"uogonek":371,"upblock":9600,"upsilon":965,"upsilondieresis":971,"upsilondieresistonos":944,"upsilontonos":973,"uring":367,"utilde":361,"v":118,"w":119,"wacute":7811,"wcircumflex":373,"wdieresis":7813,"weierstrass":8472,"wgrave":7809,"x":120,"xi":958,"y":121,"yacute":253,"ycircumflex":375,"ydieresis":255,"yen":165,"ygrave":7923,"z":122,"zacute":378,"zcaron":382,"zdotaccent":380,"zero":48,"zeta":950},"mac":[0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,32,33,34,35,36,37,38,39,40,41,42,43,44,45,46,47,48,49,50,51,52,53,54,55,56,57,58,59,60,61,62,63,64,65,66,67,68,69,70,71,72,73,74,75,76,77,78,79,80,81,82,83,84,85,86,87,88,89,90,91,92,93,94,95,96,97,98,99,100,101,102,103,104,105,106,107,108,109,110,111,112,113,114,115,116,117,118,119,120,121,122,123,124,125,126,127,196,197,199,201,209,214,220,225,224,226,228,227,229,231,233,232,234,235,237,236,238,239,241,243,242,244,246,245,250,249,251,252,8224,176,162,163,167,8226,182,223,174,169,8482,180,168,8800,198,216,8734,177,8804,8805,165,181,8706,8721,8719,960,8747,170,186,937,230,248,191,161,172,8730,402,8776,8710,171,187,8230,160,192,195,213,338,339,8211,8212,8220,8221,8216,8217,247,9674,255,376,8260,8364,8249,8250,64257,64258,8225,183,8218,8222,8240,194,202,193,203,200,205,206,207,204,211,212,63743,210,218,219,217,305,710,732,175,728,729,730,184,733,731,711]};

const PDFA_NOTE = 'Converted to PDF/A-2b; checked against the main rules';
const enc8 = new TextEncoder();
class PdfAError extends Error { constructor(reasons) { super(reasons.join(' ')); this.reasons = reasons; } }
export { PdfAError, PDFA_NOTE };

// ---------- a content stream, token by token ----------
// op(name, operands) for every operator; inline(start, end) gives the dictionary part of each inline picture (BI … ID)
const WS = new Set([0, 9, 10, 12, 13, 32]), DELIM = new Set([...'()<>[]{}/%'].map(c => c.charCodeAt(0)));
export function lexContent(s, { op, inline } = {}) {
  const n = s.length; let i = 0, stack = [];
  const word = () => { const a = i; while (i < n && !WS.has(s.charCodeAt(i)) && !DELIM.has(s.charCodeAt(i))) i++; return s.slice(a, i); };
  const lit = () => { // after "("
    let out = '', depth = 1;
    while (i < n) {
      const ch = s[i++];
      if (ch === '\\') { const e = s[i++]; if (e === 'n') out += '\n'; else if (e === 'r') out += '\r'; else if (e === 't') out += '\t'; else if (e === 'b') out += '\b'; else if (e === 'f') out += '\f'; else if (e >= '0' && e <= '7') { let o = e; while (o.length < 3 && s[i] >= '0' && s[i] <= '7') o += s[i++]; out += String.fromCharCode(parseInt(o, 8) & 255); } else if (e === '\r') { if (s[i] === '\n') i++; } else if (e !== '\n') out += e; }
      else if (ch === '(') { depth++; out += ch; } else if (ch === ')') { if (--depth === 0) break; out += ch; } else out += ch;
    }
    return out;
  };
  const MARK = { mark: 1 };
  while (i < n) {
    const c = s.charCodeAt(i);
    if (WS.has(c)) { i++; continue; }
    if (c === 37) { while (i < n && s[i] !== '\n' && s[i] !== '\r') i++; continue; } // %
    if (c === 40) { i++; stack.push({ str: lit() }); continue; } // (
    if (c === 60) { // < or <<
      if (s[i + 1] === '<') { i += 2; stack.push({ dictMark: 1 }); continue; }
      const e = s.indexOf('>', i); const h = s.slice(i + 1, e < 0 ? n : e).replace(/[^0-9a-fA-F]/g, ''); i = e < 0 ? n : e + 1;
      let out = ''; for (let k = 0; k < h.length; k += 2) out += String.fromCharCode(parseInt((h[k] + (h[k + 1] || '0')), 16)); stack.push({ str: out }); continue;
    }
    if (c === 62) { i += s[i + 1] === '>' ? 2 : 1; const k = stack.map(x => x?.dictMark).lastIndexOf(1); const items = k < 0 ? [] : stack.splice(k); items.shift(); stack.push({ dict: items }); continue; }
    if (c === 91) { i++; stack.push(MARK); continue; } // [
    if (c === 93) { i++; const k = stack.lastIndexOf(MARK); const items = k < 0 ? [] : stack.splice(k); items.shift(); stack.push(items); continue; } // ]
    if (c === 47) { i++; stack.push({ name: word() }); continue; } // /
    if (c === 123 || c === 125) { i++; continue; }
    const a = i, w = word(); if (i === a) { i++; continue; }
    if (/^[-+]?(\d+\.?\d*|\.\d+)$/.test(w)) { stack.push(+w); continue; }
    if (w === 'true' || w === 'false' || w === 'null') { stack.push(w === 'null' ? null : w === 'true'); continue; }
    if (w === 'BI') {
      const h0 = i; let h1 = -1;
      while (i < n) { const j = i; while (i < n && WS.has(s.charCodeAt(i))) i++; if (s.startsWith('ID', i) && (i + 2 >= n || WS.has(s.charCodeAt(i + 2)))) { h1 = i; i += 3; break; } if (s[i] === '(') { i++; lit(); } else if (s[i] === '/' ) { i++; word(); } else if (s[i] === '<' || s[i] === '>' || s[i] === '[' || s[i] === ']') i++; else { word(); if (i === j) i++; } }
      if (h1 < 0) break;
      inline?.(h0, h1);
      const m = /[\0\t\n\f\r ]EI(?=[\0\t\n\f\r ]|$)/g; m.lastIndex = i; const r = m.exec(s); i = r ? r.index + 3 : n;
      op?.('BI', []); stack = []; continue;
    }
    op?.(w, stack); stack = [];
  }
}

const OPS = new Set('b B b* B* BDC BI BMC BT BX c cm CS cs d d0 d1 Do DP EI EMC ET EX f F f* G g gs h i ID j J K k l m M MP n q Q re RG rg ri s S SC sc SCN scn sh T* Tc Td TD Tf Tj TJ TL Tm Tr Ts Tw Tz v w W W* y \' "'.split(' '));

// ---------- names, fonts ----------
const AGL = ENC.agl, U2N = new Map(Object.entries(AGL).map(([n, u]) => [u, n]));
const nameToU = (n) => { if (n in AGL) return AGL[n]; let m = /^uni([0-9A-F]{4})$/.exec(n) || /^u([0-9A-F]{4,6})$/.exec(n); return m ? parseInt(m[1], 16) : null; };
// a font that is not embedded → the bundled metric twin (same widths), or null
export function twinOf(baseFont) {
  const raw = String(baseFont || '').replace(/^[A-Z]{6}\+/, ''), k = raw.toLowerCase().replace(/[\s_-]/g, '').replace(/,/g, '');
  const bold = /bold|black|heavy|semibold|demi/.test(k), italic = /italic|oblique|inclined/.test(k);
  let fam = null;
  if (/^(helvetica|arial|arialmt|liberationsans|arimo|nimbussans)/.test(k)) fam = 'Sans';
  else if (/^(times|timesnewroman|timesroman|liberationserif|tinos|nimbusroman)/.test(k)) fam = 'Serif';
  else if (/^(courier|couriernew|liberationmono|cousine|nimbusmono)/.test(k)) fam = 'Mono';
  else if (/^centurygothic/.test(k)) fam = 'Gothic'; // (2.47.1: TeX Gyre Adventor, renamed, with Century Gothic's widths)
  if (!fam) return null;
  const st = bold && italic ? 'BoldItalic' : bold ? 'Bold' : italic ? 'Italic' : 'Regular';
  if (fam === 'Gothic') return { file: `PDFStudioGothic-${st}`, fam: 'Sans', bold, italic, ps: `PDFStudioGothic${st === 'Regular' ? '' : '-' + st}` };
  return { file: `Liberation${fam}-${st}`, fam, bold, italic, ps: `Liberation${fam}${st === 'Regular' ? '' : '-' + st}` };
}

// what the document no longer reaches (a colour profile or colour formula replaced above) is left out
function pruneUnreached(doc) {
  const ctx = doc.context, t = ctx.trailerInfo, seen = new Set(), stack = [t.Root, t.Info].filter(Boolean);
  while (stack.length) {
    const o = stack.pop();
    if (o instanceof PL.PDFRef) { if (seen.has(o.tag)) continue; seen.add(o.tag); const v = ctx.lookup(o); if (v) stack.push(v); }
    else if (o instanceof PL.PDFDict) { for (const [, v] of o.entries()) stack.push(v); }
    else if (o instanceof PL.PDFArray) { for (const v of o.asArray()) stack.push(v); }
    else if (o instanceof PL.PDFStream) stack.push(o.dict);
  }
  for (const [ref] of [...ctx.enumerateIndirectObjects()]) if (!seen.has(ref.tag)) ctx.delete(ref);
}
// a date as PDF writes it (D:20240131120000+05'30') → Date, or null
function madeOn(v) {
  if (v instanceof Date) return isNaN(v) ? null : v;
  const m = /^(?:D:)?(\d{4})(\d\d)?(\d\d)?(\d\d)?(\d\d)?(\d\d)?(?:([-+Z])(\d\d)?'?(\d\d)?)?/.exec(typeof v === 'string' ? v : v?.decodeText?.() || ''); if (!m) return null;
  const off = m[7] === '+' || m[7] === '-' ? (m[7] === '+' ? 1 : -1) * ((+m[8] || 0) * 60 + (+m[9] || 0)) : 0;
  const d = new Date(Date.UTC(+m[1], (+m[2] || 1) - 1, +m[3] || 1, +m[4] || 0, +m[5] || 0, +m[6] || 0) - off * 60000); return isNaN(d) || +m[1] < 1970 ? null : d;
}
export async function toPdfA(bytes, { info = {}, fontBytes, onProgress } = {}) {
  const { PDFDocument, PDFName, PDFDict, PDFArray, PDFRef, PDFString, PDFHexString, PDFNumber, PDFRawStream, PDFStream, PDFHeader } = PL;
  const N = (s) => PDFName.of(s);
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const ctx = doc.context, cat = doc.catalog;
  const refuse = [], notes = [], done = { fonts: [], removed: [] };
  const look = (v) => v instanceof PDFRef ? ctx.lookup(v) : v;
  const nm = (v) => { v = look(v); return v instanceof PDFName ? v.decodeText() : null; };
  const dictOf = (o) => o instanceof PDFDict ? o : o instanceof PDFStream ? o.dict : null;
  // (2.47.1) a form setup with no fields (often left by the program that made the file) goes: its default fonts – a
  // ZapfDingbats nobody uses – are not in any page, and PDF/A asked for them to be embedded
  { const af = dictOf(look(cat.get(N('AcroForm')))); const fl = af ? look(af.get(N('Fields'))) : null; if (af && (!(fl instanceof PDFArray) || !fl.size())) cat.delete(N('AcroForm')); }
  // print (CMYK) colours turned into screen colours (sRGB) – as the viewer shows them – so no press colour profile is needed
  onProgress?.('Turning print colours into screen colours…');
  const { convertCmyk } = await import('./cmyk.js?v=3.12.0');
  const conv = await convertCmyk(doc);
  pruneUnreached(doc);
  if (conv.converted) notes.push('Print (CMYK) colours were turned into screen colours (sRGB), as they look on screen – printed on a press, colours may differ slightly.');
  onProgress?.('Checking colours, fonts and actions…');

  // ---- every object: colours, images, graphics states ----
  const FORBID_S = new Set(['Launch', 'Sound', 'Movie', 'ResetForm', 'ImportData', 'JavaScript', 'Hide', 'Rendition', 'Trans', 'GoTo3DView', 'SetOCGState', 'SetState', 'NOP']), PAGE_GO = new Set(['NextPage', 'PrevPage', 'FirstPage', 'LastPage']);
  const INTENT = new Set(['RelativeColorimetric', 'AbsoluteColorimetric', 'Perceptual', 'Saturation']);
  const cmykAt = new Set();
  // the pages a refusal comes from (3.13.0): every page that reaches one of these objects
  const onPages = (objs) => {
    const want = new Set(objs), hit = [];
    doc.getPages().forEach((p, i) => { const seen = new Set([p.node]), st = [...p.node.entries()].filter(([k]) => k.decodeText() !== 'Parent').map(([, v]) => v); if (want.has(p.node)) { hit.push(i + 1); return; } while (st.length) { const v = look(st.pop()); if (!v || seen.has(v)) continue; if (want.has(v) || want.has(v.dict)) { hit.push(i + 1); return; } seen.add(v); if (v instanceof PDFArray) st.push(...v.asArray()); else { const d = dictOf(v); if (d && nm(d.get(N('Type'))) !== 'Page') for (const [k, x] of d.entries()) if (!['Parent', 'P', 'Dest', 'A'].includes(k.decodeText())) st.push(x); } } });
    return hit.length ? ` (page${hit.length > 1 ? 's' : ''} ${hit.slice(0, 8).join(', ')}${hit.length > 8 ? ', …' : ''})` : '';
  };
  const walk = (v, f, seen = new Set()) => { if (v == null || seen.has(v)) return; seen.add(v); f(v); if (v instanceof PDFArray) for (const x of v.asArray()) if (!(x instanceof PDFRef)) walk(x, f, seen); const d = dictOf(v); if (d) for (const [, x] of d.entries()) if (!(x instanceof PDFRef)) walk(x, f, seen); };
  const fonts = [], forms = [];
  for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
    walk(obj, (v) => { if (v instanceof PDFName && v.decodeText() === 'DeviceCMYK') cmykAt.add(obj); });
    const d = dictOf(obj); if (!d) continue;
    const type = nm(d.get(N('Type'))), sub = nm(d.get(N('Subtype')));
    if (obj instanceof PDFStream) {
      for (const k of ['F', 'FFilter', 'FDecodeParms']) d.delete(N(k)); // streams kept in other files: not in PDF/A
      // LZW compression is not allowed: unpacked and packed again with Flate
      const fl = look(d.get(N('Filter'))), fls = fl instanceof PDFArray ? fl.asArray().map(nm) : fl ? [nm(fl)] : [];
      if (fls.includes('LZWDecode')) {
        if (fls.length === 1 && obj instanceof PDFRawStream) { try { const raw = PL.decodePDFRawStream(obj).decode(); d.delete(N('Filter')); d.delete(N('DecodeParms')); const ns = ctx.flateStream(raw); for (const [k, v] of d.entries()) if (!['Length', 'Filter', 'DecodeParms'].includes(k.decodeText())) ns.dict.set(k, v); ctx.assign(ref, ns); } catch { refuse.push(`It has LZW-compressed parts that could not be unpacked${onPages([obj])} (PDF/A does not allow LZW).`); } }
        else refuse.push(`It has LZW-compressed parts${onPages([obj])} (PDF/A does not allow LZW).`);
      }
    }
    const each = (d, ref, obj) => {
    const type = nm(d.get(N('Type'))), sub = nm(d.get(N('Subtype')));
    if (type === 'FontDescriptor') { d.delete(N('CIDSet')); d.delete(N('CharSet')); } // optional in PDF/A-2, and wrong ones are a fault
    if (type === 'Font' || (sub && ['Type1', 'TrueType', 'Type0', 'Type3', 'MMType1'].includes(sub) && d.has(N('BaseFont')))) fonts.push({ ref, d });
    if (sub === 'Image') { for (const k of ['Interpolate', 'Alternates', 'OPI']) d.delete(N(k)); if (d.has(N('Intent')) && !INTENT.has(nm(d.get(N('Intent'))))) d.delete(N('Intent')); }
    if (sub === 'Form') { if (d.has(N('Subtype2'))) refuse.push(`It contains a PostScript drawing${onPages([d])}, which PDF/A does not allow.`); if (d.has(N('Ref'))) refuse.push(`It contains a reference to another file’s page${onPages([d])}, which PDF/A does not allow.`); d.delete(N('OPI')); if (obj) forms.push(obj); }
    if (sub === 'PS') refuse.push(`It contains a PostScript drawing${onPages([d])}, which PDF/A does not allow.`);
    if (type === 'ExtGState' || d.has(N('TR')) || d.has(N('HTP'))) { d.delete(N('TR')); if (nm(d.get(N('TR2'))) !== 'Default') d.delete(N('TR2')); d.delete(N('HTP')); }
    // a printing press's own dot pattern (screens ignore it), a rendering intent PDF does not know, a list of blend modes
    if (type === 'ExtGState' || d.has(N('HTP')) || d.has(N('RI')) || d.has(N('BM'))) { d.delete(N('HT')); if (d.has(N('RI')) && !INTENT.has(nm(d.get(N('RI'))))) d.delete(N('RI')); const bm = look(d.get(N('BM'))); if (bm instanceof PDFArray) d.set(N('BM'), bm.size() ? bm.get(0) : N('Normal')); }
    };
    each(d, ref, obj instanceof PDFStream ? obj : null);
    // dictionaries written inside another one (a font or graphics state set directly in a page's resources)
    walk(obj, (v) => { if (v instanceof PDFDict && v !== d) each(v, null, null); });
    // a graphics state's own dictionary inside a page's resources (not indirect) is reached through the resources below
  }
  // direct ExtGState dicts in resources
  const cleanGS = (res) => { const gs = dictOf(look(res?.get(N('ExtGState')))); if (!gs) return; for (const [, v] of gs.entries()) { const g = dictOf(look(v)); if (g) { g.delete(N('TR')); if (nm(g.get(N('TR2'))) !== 'Default') g.delete(N('TR2')); g.delete(N('HTP')); } } };
  // content streams: colours set in DeviceCMYK (k / K), inline CMYK pictures
  const contentCMYK = (st) => {
    let b; try { b = st instanceof PDFRawStream ? PL.decodePDFRawStream(st).decode() : st.getContents?.(); } catch { return false; }
    if (!b) return false;
    let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
    s = s.replace(/\((?:\\.|[^\\)])*\)/g, '()'); // strings out of the way
    return /(?:^|[\s\]])(?:[-+]?(?:\d+\.?\d*|\.\d+)\s+){4}[kK](?=[\s/\[]|$)/.test(s) || /\bBI\b[\s\S]*?\/(CS|ColorSpace)\s*\/(CMYK|DeviceCMYK)\b/.test(s);
  };
  const pages = doc.getPages();
  for (const p of pages) {
    const c = p.node.get(N('Contents')), list = c instanceof PDFArray ? c.asArray() : c ? [c] : [];
    for (const r of list) { const st = look(r); if (st instanceof PDFStream && contentCMYK(st)) cmykAt.add(p.node); }
    cleanGS(dictOf(look(p.node.get(N('Resources')))));
  }
  for (const f of forms) { if (contentCMYK(f)) cmykAt.add(f); cleanGS(dictOf(look(f.dict.get(N('Resources'))))); }
  if (cmykAt.size) refuse.push(`It uses CMYK (print) colours that could not be turned into screen colours here${onPages(cmykAt)}${conv.left.length ? `: ${conv.left.join('; ')}` : ''}. A PDF/A file with CMYK needs a printing-press colour profile, which this app does not have – export it from the program that made it, as PDF/A with sRGB.`);
  // inline pictures inside the page text: "/I true" (interpolate) is not allowed either
  const contentRefs = new Set();
  for (const p of pages) { const c = p.node.get(N('Contents')); for (const r of c instanceof PDFArray ? c.asArray() : c ? [c] : []) if (r instanceof PDFRef) contentRefs.add(r); }
  for (const [ref, obj] of ctx.enumerateIndirectObjects()) if (obj instanceof PDFStream && nm(obj.dict.get(N('Subtype'))) === 'Form') contentRefs.add(ref);
  // (3.13.0) an operator PDF does not have, or a rendering intent it does not know, does nothing in a viewer but breaks the
  // rules: taken out. Settings saved (q) more than 28 deep are over the limit.
  const { ops: parseOps } = await import('./textstrip.js?v=3.12.0'); let deep = new Set();
  const tidyOps = (t, st) => {
    let list; try { list = parseOps(t); } catch { return t; }
    let out = '', at = 0, q = 0, most = 0;
    for (const o of list) { if (o.op === 'q') most = Math.max(most, ++q); else if (o.op === 'Q') q = Math.max(0, q - 1); else if ((o.op === 'ri' && !INTENT.has(o.args[0]?.name)) || (/^[A-Za-z]/.test(o.op) && !OPS.has(o.op))) { out += t.slice(at, o.start) + ' '; at = o.end; } }
    if (most > 28) deep.add(st);
    return at ? out + t.slice(at) : t;
  };
  for (const ref of contentRefs) {
    let st = ctx.lookup(ref); if (!(st instanceof PDFStream)) continue;
    let b; try { b = st instanceof PDFRawStream ? PL.decodePDFRawStream(st).decode() : st.getContents?.(); } catch { continue; }
    if (!b) continue;
    let t = ''; for (let i = 0; i < b.length; i += 0x8000) t += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
    const tidy = tidyOps(t, st), was = t; t = tidy;
    if (t === was && !/\bBI\b/.test(t)) continue;
    const parts = []; let at = 0, changed = t === was ? 0 : 1;
    lexContent(t, { inline: (h0, h1) => { const head = t.slice(h0, h1), nh = head.replace(/\/(I|Interpolate)(\s+)true\b/g, (m, k2, sp) => { changed++; return `/${k2}${sp}false`; }); parts.push(t.slice(at, h0), nh); at = h1; } });
    if (!changed) continue;
    parts.push(t.slice(at)); const nt = parts.join('');
    const out = new Uint8Array(nt.length); for (let i = 0; i < nt.length; i++) out[i] = nt.charCodeAt(i) & 255;
    const ns = ctx.flateStream(out); for (const [kk, v] of st.dict.entries()) if (!['Length', 'Filter', 'DecodeParms'].includes(kk.decodeText())) ns.dict.set(kk, v);
    ctx.assign(ref, ns);
    if (deep.delete(st)) deep.add(ns);
    const fi = forms.indexOf(st); if (fi >= 0) forms[fi] = ns;
  }
  if (deep.size) refuse.push(`Its drawing settings are nested more than 28 deep${onPages(deep)}, which PDF/A does not allow.`);

  // ---- fonts: every one embedded; ones that are not get their bundled metric twin ----
  onProgress?.('Embedding fonts…');
  const fileCache = new Map(), kitCache = new Map();
  const fk = await fontkit();
  const twinFile = async (t) => {
    if (!fileCache.has(t.file)) fileCache.set(t.file, (async () => {
      const buf = new Uint8Array(await fontBytes(t.file)), font = fk.create(buf);
      const st = ctx.flateStream(buf, { Length1: buf.length });
      return { font, ref: ctx.register(st) };
    })());
    return fileCache.get(t.file);
  };
  const hasProgram = (fd) => fd && (fd.has(N('FontFile')) || fd.has(N('FontFile2')) || fd.has(N('FontFile3')));
  // which fonts text is actually set in (a symbol font only listed in a form's defaults is never drawn)
  const usedNames = new Set(), namesOf = new Map();
  const textOf = (st) => { if (st?.joined) return st.joined.map(textOf).join('\n'); let b; try { b = st instanceof PDFRawStream ? PL.decodePDFRawStream(st).decode() : st.getContents?.(); } catch { return ''; } let t = ''; for (let i = 0; b && i < b.length; i += 0x8000) t += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return t; };
  // which fonts text is shown with, and which character codes of each (Tj, TJ, ' and "), read token by token
  const usedCodes = new Map(); // resource name → Set of codes
  const show = (font, str) => { if (!font) return; usedNames.add(font); if (!usedCodes.has(font)) usedCodes.set(font, new Set()); const u = usedCodes.get(font); for (let i = 0; i < str.length; i++) u.add(str.charCodeAt(i)); };
  const scanUse = (st) => { let cur = null; lexContent(textOf(st), { op: (o, args) => { if (o === 'Tf') { const n = args[args.length - 2]; if (n?.name) cur = n.name; } else if (o === 'Tj' || o === "'") { const a = args[args.length - 1]; if (a?.str != null) show(cur, a.str); } else if (o === '"') { const a = args[args.length - 1]; if (a?.str != null) show(cur, a.str); } else if (o === 'TJ') { const a = args[args.length - 1]; if (Array.isArray(a)) for (const x of a) if (x?.str != null) show(cur, x.str); } } }); };
  const pageText = (p) => { const c = p.node.get(N('Contents')); return (c instanceof PDFArray ? c.asArray() : c ? [c] : []).map(r => look(r)).filter(st => st instanceof PDFStream); };
  for (const p of pages) { const list = pageText(p); if (list.length) scanUse({ joined: list }); }
  for (const f of forms) scanUse(f);
  for (const [, obj] of ctx.enumerateIndirectObjects()) { const d = dictOf(obj); if (nm(d?.get(N('Subtype'))) === 'Type3') { const cp = dictOf(look(d.get(N('CharProcs')))); if (cp) for (const [, v] of cp.entries()) { const st = look(v); if (st instanceof PDFStream) scanUse(st); } } }
  // font object → the resource names it goes by
  const noteRes = (fd) => { fd = dictOf(look(fd)); if (!fd) return; for (const [k, v] of fd.entries()) { const f = dictOf(look(v)); if (!f) continue; if (!namesOf.has(f)) namesOf.set(f, new Set()); namesOf.get(f).add(k.decodeText()); } };
  const resWalk = (r) => { r = dictOf(look(r)); if (r) noteRes(r.get(N('Font'))); };
  for (const [, obj] of ctx.enumerateIndirectObjects()) { const d = dictOf(obj); if (!d) continue; if (d.has(N('Font')) && !nm(d.get(N('Type')))) noteRes(d.get(N('Font'))); resWalk(d.get(N('Resources'))); }
  for (const p of pages) resWalk(p.node.get(N('Resources')));
  const isUsed = (d) => { const ns = namesOf.get(d); return !ns || [...ns].some(n => usedNames.has(n)); };
  const codesOf = (d) => { const ns = namesOf.get(d); if (!ns) return null; const out = new Set(); for (const n of ns) for (const c of usedCodes.get(n) || []) out.add(c); return out; };
  for (const { ref, d } of fonts) {
    const sub = nm(d.get(N('Subtype'))), base = (nm(d.get(N('BaseFont'))) || '').replace(/^[A-Z]{6}\+/, '');
    if (sub === 'Type3' || sub === 'CIDFontType0' || sub === 'CIDFontType2') continue; // (a CID font goes with its Type0 parent)
    if (sub === 'Type0') {
      const df = dictOf(look(look(d.get(N('DescendantFonts')))?.get?.(0))), fd = dictOf(look(df?.get(N('FontDescriptor'))));
      if (!hasProgram(fd)) refuse.push(`The font “${base}” is not embedded and has no free twin here${onPages([d])}.`);
      continue;
    }
    const fd = dictOf(look(d.get(N('FontDescriptor'))));
    if (hasProgram(fd)) continue;
    const t = twinOf(base);
    if (!t && !isUsed(d)) continue; // never drawn with: nothing to embed (it goes with the clean-up below if nothing points to it)
    // (2.47.1) ZapfDingbats / Symbol (form check marks, bullets, Greek letters): the free stand-ins pdf.js itself uses,
    // whose every glyph has the standard font's width – embedded as they are, with the standard encoding written out
    const symKey = /^(itc)?zapfdingbats$|^dingbats$/i.test(base.replace(/[\s,_-]/g, '')) ? 'ZapfDingbats' : /^symbol(mt)?$/i.test(base.replace(/[\s,_-]/g, '')) ? 'Symbol' : null;
    if (!t && symKey) {
      try {
        const E = PL.StandardFontEmbedder.for(symKey), M = E.font, names = new Array(256).fill(null);
        for (const v of Object.values(E.encoding.unicodeMappings || {})) if (Array.isArray(v) && v[0] >= 0 && v[0] < 256) names[v[0]] = v[1];
        const e0 = look(d.get(N('Encoding'))), dif0 = e0 instanceof PDFDict ? look(e0.get(N('Differences'))) : null;
        if (dif0 instanceof PDFArray) { let code = 0; for (const x of dif0.asArray()) { const v = look(x); if (v instanceof PDFNumber) code = v.asNumber(); else if (v instanceof PDFName) names[code++] = v.decodeText(); } }
        const widthOf = (n) => { try { return n ? M.getWidthOfGlyph(n) || 0 : 0; } catch { return 0; } };
        const cff = new Uint8Array(await (await fetch(new URL(`../vendor/standard_fonts/${symKey === 'Symbol' ? 'FoxitSymbol' : 'FoxitDingbats'}.pfb`, import.meta.url))).arrayBuffer());
        const ff = ctx.register(ctx.flateStream(cff, { Subtype: 'Type1C' })), bb = M.FontBBox;
        const fdNew = ctx.obj({ Type: 'FontDescriptor', FontName: symKey, Flags: 4, FontBBox: bb, ItalicAngle: 0, Ascent: bb[3], Descent: bb[1], CapHeight: bb[3], StemV: M.StdVW || 90, FontFile3: ff });
        const dif = []; let last = -2; for (let c = 0; c < 256; c++) { if (!names[c]) continue; if (c !== last + 1) dif.push(PDFNumber.of(c)); dif.push(N(names[c])); last = c; }
        const toU = d.get(N('ToUnicode'));
        for (const key of [...d.keys()]) d.delete(key);
        d.set(N('Type'), N('Font')); d.set(N('Subtype'), N('Type1')); d.set(N('BaseFont'), N(symKey)); d.set(N('FirstChar'), PDFNumber.of(0)); d.set(N('LastChar'), PDFNumber.of(255));
        d.set(N('Widths'), ctx.obj(names.map(widthOf))); d.set(N('FontDescriptor'), ctx.register(fdNew)); d.set(N('Encoding'), ctx.obj({ Type: 'Encoding', Differences: dif }));
        if (toU) d.set(N('ToUnicode'), toU);
        if (!done.fonts.includes(`${base} → embedded`)) done.fonts.push(`${base} → embedded`);
        continue;
      } catch (e) { console.warn('symbol font', e); }
    }
    if (!t) { refuse.push(`The font “${base || 'unnamed'}” is not embedded and has no free twin here${/symbol|dingbat/i.test(base) ? ' (symbol fonts cannot be swapped)' : ''}${onPages([d])}.`); continue; }
    // the codes the text uses → Unicode, through the font's own encoding
    const e = look(d.get(N('Encoding')));
    let baseTab = sub === 'TrueType' ? ENC.win : ENC.std, diffs = null;
    const tabOf = (n) => n === 'WinAnsiEncoding' ? ENC.win : n === 'MacRomanEncoding' ? ENC.mac : n === 'StandardEncoding' ? ENC.std : null;
    if (e instanceof PDFName) baseTab = tabOf(e.decodeText()) || baseTab;
    else if (e instanceof PDFDict) { const be = nm(e.get(N('BaseEncoding'))); if (be) baseTab = tabOf(be) || baseTab; diffs = look(e.get(N('Differences'))); }
    const uni = baseTab.slice(); if (baseTab === ENC.win) for (const c of [127, 129, 141, 143, 144, 157]) uni[c] = 0x2022; // (the codes WinAnsi leaves empty stand for a bullet: lists made by common PDF writers use 127)
    const unknown = new Map();
    if (diffs instanceof PDFArray) { let code = 0; for (const x of diffs.asArray()) { const v = look(x); if (v instanceof PDFNumber) code = v.asNumber(); else if (v instanceof PDFName) { const u = nameToU(v.decodeText()); if (u == null) { unknown.set(code, v.decodeText()); uni[code] = 0; } else uni[code] = u; code++; } } }
    // only the codes the text really shows have to be right; a name in the encoding that is never drawn does not matter
    const used = codesOf(d), isShown = (c) => !used || used.has(c);
    const { font, ref: fileRef } = await twinFile(t), k = 1000 / font.unitsPerEm;
    const has = (u) => { if (!u) return false; const g = font.glyphForCodePoint(u); return !!(g && g.id); };
    const badUse = [];
    for (let c = 0; c < 256; c++) {
      if (has(uni[c])) continue;
      if (isShown(c) && used) badUse.push(unknown.get(c) || (uni[c] ? 'U+' + uni[c].toString(16).toUpperCase().padStart(4, '0') : 'code ' + c));
      uni[c] = has(ENC.win[c]) ? ENC.win[c] : 0; // not shown: it keeps the plain WinAnsi character, so the widths still match
    }
    if (badUse.length) { refuse.push(`The font “${base}” is not embedded and its text uses ${badUse.length > 1 ? 'characters' : 'a character'} (${badUse.slice(0, 4).join(', ')}) its twin does not have${onPages([d])}.`); continue; }
    const widths = uni.map(u => { if (!u) return 0; const g = font.glyphForCodePoint(u); return g && g.id ? Math.round(g.advanceWidth * k * 1000) / 1000 : 0; });
    // a simple TrueType font: WinAnsi as the base, the codes that differ named from the Glyph List
    const dif = []; let last = -2;
    for (let c = 0; c < 256; c++) { if (!uni[c] || uni[c] === ENC.win[c]) continue; const n = U2N.get(uni[c]) || 'uni' + uni[c].toString(16).toUpperCase().padStart(4, '0'); if (c !== last + 1) dif.push(PDFNumber.of(c)); dif.push(N(n)); last = c; }
    const bb = font.bbox;
    const fdNew = ctx.obj({ Type: 'FontDescriptor', FontName: t.ps, Flags: 32 | (t.fam === 'Serif' ? 2 : 0) | (t.fam === 'Mono' ? 1 : 0) | (t.italic ? 64 : 0), FontBBox: [bb.minX * k, bb.minY * k, bb.maxX * k, bb.maxY * k].map(Math.round), ItalicAngle: font.italicAngle || 0, Ascent: Math.round(font.ascent * k), Descent: Math.round(font.descent * k), CapHeight: Math.round((font.capHeight || font.ascent * 0.7) * k), StemV: t.bold ? 140 : 80, FontFile2: fileRef });
    const toU = d.get(N('ToUnicode'));
    for (const key of [...d.keys()]) d.delete(key);
    d.set(N('Type'), N('Font')); d.set(N('Subtype'), N('TrueType')); d.set(N('BaseFont'), N(t.ps)); d.set(N('FirstChar'), PDFNumber.of(0)); d.set(N('LastChar'), PDFNumber.of(255));
    d.set(N('Widths'), ctx.obj(widths)); d.set(N('FontDescriptor'), ctx.register(fdNew));
    d.set(N('Encoding'), dif.length ? ctx.obj({ Type: 'Encoding', BaseEncoding: 'WinAnsiEncoding', Differences: dif }) : N('WinAnsiEncoding'));
    if (toU) d.set(N('ToUnicode'), toU);
    if (!done.fonts.includes(`${base} → ${t.ps}`)) done.fonts.push(`${base} → ${t.ps}`);
  }
  if (refuse.length) throw new PdfAError([...new Set(refuse)]);

  // ---- actions, scripts, attachments, annotations ----
  onProgress?.('Removing what PDF/A does not allow…');
  const badAction = (a) => { a = dictOf(look(a)); for (let i = 0; a && i < 50; i++) { const s = nm(a.get(N('S'))); if (FORBID_S.has(s) || (s === 'Named' && !PAGE_GO.has(nm(a.get(N('N')))))) return true; a = dictOf(look(a.get(N('Next')))); } return false; };
  const dropAct = (d, key, what) => { if (d.has(N(key)) && (key === 'AA' || badAction(d.get(N(key))))) { d.delete(N(key)); done.removed.push(what); } };
  dropAct(cat, 'AA', 'document actions'); dropAct(cat, 'OpenAction', 'a script run on opening');
  const names = dictOf(look(cat.get(N('Names'))));
  if (names?.has(N('JavaScript'))) { names.delete(N('JavaScript')); done.removed.push('document scripts'); }
  if (names?.has(N('EmbeddedFiles'))) { names.delete(N('EmbeddedFiles')); done.removed.push('attached files'); }
  names?.delete(N('AlternatePresentations'));
  if (cat.has(N('AF'))) { cat.delete(N('AF')); done.removed.push('attached files'); } // associated files (PDF/A-3 has them, PDF/A-2 does not)
  for (const p of pages) { p.node.delete(N('AF')); p.node.delete(N('PresSteps')); }
  for (const k of ['Perms', 'Collection', 'NeedsRendering', 'Requirements']) cat.delete(N(k));
  const af = dictOf(look(cat.get(N('AcroForm'))));
  if (af) { af.delete(N('NeedAppearances')); af.delete(N('XFA')); const fl = look(af.get(N('Fields'))); if (!(fl instanceof PDFArray) || !fl.size()) cat.delete(N('AcroForm')); }
  // outline items' actions
  const outl = (it, n = 0) => { for (let i = 0; it && i < 100000; i++) { it = dictOf(look(it)); if (!it) break; dropAct(it, 'A', 'a bookmark’s script'); outl(it.get(N('First')), n + 1); it = it.get(N('Next')); } };
  outl(dictOf(look(cat.get(N('Outlines'))))?.get(N('First')));
  // optional content: every configuration named, no automatic states
  const ocp = dictOf(look(cat.get(N('OCProperties'))));
  if (ocp) { const cfgs = [dictOf(look(ocp.get(N('D')))), ...((look(ocp.get(N('Configs'))) instanceof PDFArray) ? look(ocp.get(N('Configs'))).asArray().map(x => dictOf(look(x))) : [])]; cfgs.forEach((c, i) => { if (!c) return; if (!c.has(N('Name'))) c.set(N('Name'), PDFString.of(i ? 'Layers ' + i : 'Layers')); c.delete(N('AS')); });
    // the list shown in a viewer's layers panel has to name every layer (3.13.0)
    const all = look(ocp.get(N('OCGs')));
    if (all instanceof PDFArray) for (const c of cfgs) { const ord = c && look(c.get(N('Order'))); if (!(ord instanceof PDFArray)) continue; const has = new Set(), seen = new Set(), go = (a) => { if (seen.has(a)) return; seen.add(a); for (const v of a.asArray()) { const x = look(v); if (x instanceof PDFArray) go(x); else if (v instanceof PDFRef) has.add(v.tag); } }; go(ord); for (const v of all.asArray()) if (v instanceof PDFRef && !has.has(v.tag) && look(v)) ord.push(v); } }
  const BAN = new Set(['Sound', 'Movie', 'Screen', '3D', 'RichMedia', 'FileAttachment', 'TrapNet']);
  let annDropped = 0;
  for (const p of pages) {
    p.node.delete(N('AA'));
    const an = look(p.node.get(N('Annots'))); if (!(an instanceof PDFArray)) continue;
    const keep = [];
    for (const r of an.asArray()) {
      const a = dictOf(look(r)); if (!a) continue;
      const st = nm(a.get(N('Subtype')));
      if (BAN.has(st)) { annDropped++; continue; }
      if (st !== 'Popup' && st !== 'Link') { const ap = dictOf(look(a.get(N('AP')))); if (!ap || !ap.has(N('N'))) { annDropped++; continue; } }
      if (st !== 'Popup') { const F = look(a.get(N('F'))); let f = F instanceof PDFNumber ? F.asNumber() : 0; f = (f | 4) & ~(1 | 2 | 32 | 256); if (st === 'Text') f |= 8 | 16; a.set(N('F'), PDFNumber.of(f)); }
      // its look: the normal appearance only (no rollover / down states)
      const ap = dictOf(look(a.get(N('AP')))); if (ap) { ap.delete(N('D')); ap.delete(N('R')); }
      a.delete(N('AA')); if (badAction(a.get(N('A')))) a.delete(N('A'));
      keep.push(r);
      // a form button left without its form (3.13.0): what it opens goes on a link of its own, as PDF/A asks
      if (st === 'Widget' && a.has(N('A'))) { keep.push(ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: a.get(N('Rect')), Border: [0, 0, 0], F: 4, A: a.get(N('A')) }))); a.delete(N('A')); }
    }
    if (keep.length !== an.size() || keep.some((v, i) => v !== an.get(i))) { p.node.set(N('Annots'), ctx.obj(keep)); }
  }
  if (annDropped) done.removed.push(`${annDropped} comment${annDropped > 1 ? 's' : ''} with no look of their own (or of a kind PDF/A does not allow)`);

  // ---- colour: the sRGB output intent ----
  const icc = Uint8Array.from(atob(ICC_B64), ch => ch.charCodeAt(0));
  const iccRef = ctx.register(ctx.flateStream(icc, { N: 3 }));
  cat.set(N('OutputIntents'), ctx.obj([ctx.obj({ Type: 'OutputIntent', S: 'GTS_PDFA1', OutputConditionIdentifier: PDFString.of('sRGB IEC61966-2.1'), Info: PDFString.of('sRGB IEC61966-2.1'), RegistryName: PDFString.of('http://www.color.org'), DestOutputProfile: iccRef })]));

  // ---- document information and the matching XMP ----
  const now = new Date(), pad = (n) => String(n).padStart(2, '0');
  const pdfDate = (d) => `D:${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
  const isoDate = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}Z`;
  // (3.13.0: the date the document was made stays; before, the archive copy said today)
  const created = madeOn(info.created) || madeOn(look(dictOf(look(ctx.trailerInfo.Info))?.get(N('CreationDate')))) || now;
  // characters XML cannot hold (a control code in a title) would make the archive data unreadable
  const plain = (v) => String(v || '').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, '').replace(/\r\n?/g, '\n');
  const I = { Title: plain(info.title), Author: plain(info.author), Subject: plain(info.subject), Keywords: plain(info.keywords), Creator: 'PDF Studio', Producer: 'PDF Studio (PDF/A-2b)' };
  const infoDict = ctx.obj({}); for (const [k, v] of Object.entries(I)) if (v) infoDict.set(N(k), PDFHexString.fromText(v));
  infoDict.set(N('CreationDate'), PDFString.of(pdfDate(created))); infoDict.set(N('ModDate'), PDFString.of(pdfDate(now)));
  ctx.trailerInfo.Info = ctx.register(infoDict);
  const x = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const xmp = `<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
 <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
  <rdf:Description rdf:about="" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/">
   <pdfaid:part>2</pdfaid:part>
   <pdfaid:conformance>B</pdfaid:conformance>
  </rdf:Description>
  <rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/">
   <dc:format>application/pdf</dc:format>${I.Title ? `
   <dc:title><rdf:Alt><rdf:li xml:lang="x-default">${x(I.Title)}</rdf:li></rdf:Alt></dc:title>` : ''}${I.Author ? `
   <dc:creator><rdf:Seq><rdf:li>${x(I.Author)}</rdf:li></rdf:Seq></dc:creator>` : ''}${I.Subject ? `
   <dc:description><rdf:Alt><rdf:li xml:lang="x-default">${x(I.Subject)}</rdf:li></rdf:Alt></dc:description>` : ''}
  </rdf:Description>
  <rdf:Description rdf:about="" xmlns:xmp="http://ns.adobe.com/xap/1.0/">
   <xmp:CreatorTool>${x(I.Creator)}</xmp:CreatorTool>
   <xmp:CreateDate>${isoDate(created)}</xmp:CreateDate>
   <xmp:ModifyDate>${isoDate(now)}</xmp:ModifyDate>
   <xmp:MetadataDate>${isoDate(now)}</xmp:MetadataDate>
  </rdf:Description>
  <rdf:Description rdf:about="" xmlns:pdf="http://ns.adobe.com/pdf/1.3/">
   <pdf:Producer>${x(I.Producer)}</pdf:Producer>${I.Keywords ? `
   <pdf:Keywords>${x(I.Keywords)}</pdf:Keywords>` : ''}
  </rdf:Description>
 </rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>`;
  const meta = ctx.stream(enc8.encode(xmp), { Type: 'Metadata', Subtype: 'XML' }); // not compressed (PDF/A)
  cat.set(N('Metadata'), ctx.register(meta));
  // ---- the file's identifier, and a 1.7 header ----
  const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
  ctx.trailerInfo.ID = ctx.obj([PDFHexString.of(id), PDFHexString.of(id)]);
  ctx.header = PDFHeader.forVersion(1, 7);
  ctx.trailerInfo.Encrypt = undefined;
  // what nothing points to any more (a removed script, attachment, comment) is not written
  const reach = new Set(), stack = [ctx.trailerInfo.Root, ctx.trailerInfo.Info].filter(Boolean);
  const push = (v) => { if (v instanceof PDFRef) stack.push(v); else if (v instanceof PDFArray) v.asArray().forEach(push); else { const d = dictOf(v); if (d) for (const [, x] of d.entries()) push(x); } };
  while (stack.length) { const r = stack.pop(); if (!(r instanceof PDFRef)) { push(r); continue; } const k = r.toString(); if (reach.has(k)) continue; reach.add(k); push(ctx.lookup(r)); }
  for (const [r] of ctx.enumerateIndirectObjects()) if (!reach.has(r.toString())) ctx.delete(r);
  onProgress?.('Writing the PDF/A file…');
  const out = await doc.save({ useObjectStreams: false, updateFieldAppearances: false });
  const checks = await selfCheck(out);
  if (checks.failed.length) throw new PdfAError(checks.failed.map(f => 'Check failed: ' + f + '.'));
  return { bytes: out, fonts: done.fonts, removed: done.removed, notes, checks };
}

// ---------- the main rules, checked on the written file ----------
export async function selfCheck(bytes) {
  const { PDFDocument, PDFName, PDFDict, PDFArray, PDFRef, PDFStream, PDFNumber } = PL;
  const N = (s) => PDFName.of(s), list = [], failed = [];
  const chk = (ok, what) => { list.push(what); if (!ok) failed.push(what); };
  const head = String.fromCharCode(...bytes.subarray(0, 20));
  chk(/^%PDF-1\.[0-7]\r?\n%[\x80-\xff]{4}/.test(head), 'PDF 1.7 or earlier, with the binary comment line');
  const doc = await PDFDocument.load(bytes, { updateMetadata: false }), ctx = doc.context, cat = doc.catalog;
  const look = (v) => v instanceof PDFRef ? ctx.lookup(v) : v, dictOf = (o) => o instanceof PDFDict ? o : o instanceof PDFStream ? o.dict : null;
  const nm = (v) => { v = look(v); return v instanceof PDFName ? v.decodeText() : null; };
  chk(!ctx.trailerInfo.Encrypt, 'not encrypted');
  chk(ctx.trailerInfo.ID instanceof PDFArray || look(ctx.trailerInfo.ID) instanceof PDFArray, 'file identifier (ID) in the trailer');
  const ois = look(cat.get(N('OutputIntents'))), oi = ois instanceof PDFArray ? dictOf(look(ois.get(0))) : null;
  chk(oi && nm(oi.get(N('S'))) === 'GTS_PDFA1' && look(oi.get(N('DestOutputProfile'))) instanceof PDFStream, 'an sRGB output intent with its ICC profile');
  const ms = look(cat.get(N('Metadata'))), mtxt = ms instanceof PDFStream && !ms.dict.has(N('Filter')) ? new TextDecoder().decode(ms.getContents()) : '';
  chk(/<pdfaid:part>2<\/pdfaid:part>/.test(mtxt) && /<pdfaid:conformance>B<\/pdfaid:conformance>/.test(mtxt), 'XMP metadata (not compressed) saying PDF/A-2b');
  const info = dictOf(look(ctx.trailerInfo.Info)), dec = (k) => { const v = look(info?.get(N(k))); return v?.decodeText?.() ?? ''; };
  const xmpOf = (re) => (re.exec(mtxt)?.[1] || '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
  chk(dec('Title') === xmpOf(/<dc:title><rdf:Alt><rdf:li xml:lang="x-default">([\s\S]*?)<\/rdf:li>/) && dec('Producer') === xmpOf(/<pdf:Producer>([\s\S]*?)<\/pdf:Producer>/) && dec('Author') === xmpOf(/<dc:creator><rdf:Seq><rdf:li>([\s\S]*?)<\/rdf:li>/), 'document properties and XMP agree');
  let fontsOk = true, nFonts = 0, cmyk = false, js = false, annOk = true, interp = 0;
  const all = [];
  const nest = (v, seen) => { if (v == null || v instanceof PDFRef || seen.has(v)) return; seen.add(v); const d = dictOf(v); if (d) { all.push(d); for (const [, x] of d.entries()) nest(x, seen); } else if (v instanceof PDFArray) v.asArray().forEach(x => nest(x, seen)); };
  for (const [, obj] of ctx.enumerateIndirectObjects()) nest(obj, new Set());
  for (const d of all) {
    const type = nm(d.get(N('Type'))), sub = nm(d.get(N('Subtype')));
    if (type === 'Font' && sub !== 'Type3') {
      nFonts++;
      const fd = sub === 'Type0' ? dictOf(look(dictOf(look(look(d.get(N('DescendantFonts')))?.get?.(0)))?.get(N('FontDescriptor')))) : dictOf(look(d.get(N('FontDescriptor'))));
      if (!fd || !(fd.has(N('FontFile')) || fd.has(N('FontFile2')) || fd.has(N('FontFile3')))) fontsOk = false;
    }
    if (nm(d.get(N('S'))) === 'JavaScript' || d.has(N('JS'))) js = true;
    if (sub === 'Image' && String(look(d.get(N('Interpolate')))) === 'true') interp++;
    for (const [k, v] of d.entries()) { if (nm(v) === 'DeviceCMYK') cmyk = true; if (k.decodeText() === 'ColorSpace' && look(v) instanceof PDFArray && look(v).asArray().some(x => nm(x) === 'DeviceCMYK')) cmyk = true; }
    if (type === 'Annot' || (sub && d.has(N('Rect')) && d.has(N('P')))) {
      const st = sub; if (st === 'Popup') continue;
      const F = look(d.get(N('F'))), f = F instanceof PDFNumber ? F.asNumber() : 0;
      if (!(f & 4) || (f & (1 | 2 | 32 | 256))) annOk = false;
      if (st !== 'Link' && !dictOf(look(d.get(N('AP'))))?.has(N('N'))) annOk = false;
    }
  }
  chk(fontsOk, `every font embedded (${nFonts})`);
  // pictures written into the page text (BI … ID) may not ask for interpolation either
  for (const [, obj] of ctx.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFStream) || obj.dict.has(N('Type')) && nm(obj.dict.get(N('Type'))) !== 'XObject' || obj.dict.has(N('Subtype')) && nm(obj.dict.get(N('Subtype'))) !== 'Form' || obj.dict.has(N('Length1')) || obj.dict.has(N('N'))) continue;
    let b; try { b = obj instanceof PL.PDFRawStream ? PL.decodePDFRawStream(obj).decode() : obj.getContents?.(); } catch { continue; }
    if (!b || b.length > 64e6) continue;
    let t = ''; for (let i = 0; i < b.length; i += 0x8000) t += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
    if (!/\bBI\b/.test(t)) continue;
    lexContent(t, { inline: (h0, h1) => { if (/\/(I|Interpolate)\s+true\b/.test(t.slice(h0, h1))) interp++; } });
  }
  chk(!interp, 'no picture set to be smoothed (Interpolate)');
  chk(!cmyk, 'no CMYK colour without a CMYK output intent');
  chk(!js && !dictOf(look(cat.get(N('Names'))))?.has(N('JavaScript')), 'no JavaScript');
  chk(!dictOf(look(cat.get(N('Names'))))?.has(N('EmbeddedFiles')) && !cat.has(N('AF')), 'no attached files');
  chk(annOk, 'comments and links: printable, visible, with their own look');
  const af = dictOf(look(cat.get(N('AcroForm'))));
  chk(!af || (!af.has(N('XFA')) && nm(af.get(N('NeedAppearances'))) !== 'true' && String(look(af.get(N('NeedAppearances')))) !== 'true'), 'no XFA form, no NeedAppearances');
  return { list, failed };
}

// ---------- the Export sheet ----------
// onMake: opens the Save sheet in PDF/A mode (panels.js), which makes the copy and delivers it with its own buttons
export function openPdfA(onMake) {
  if (!S.pages.length) { toast('Open a PDF first.', true); return; }
  openSheet('Save as PDF/A (archive)', (b) => {
    b.append(el('p', { class: 'hint', text: 'An archive copy (PDF/A-2b) that opens the same way for decades: every font embedded, an sRGB colour profile, archive metadata.' }));
    b.append(el('ul', { class: 'hint pdfa-list' }, ...['Comments and form fields are flattened into the page (they can no longer be edited).', 'Scripts, attached files and comments with no look of their own are taken out.', 'Fonts that were not embedded get their free twins (same widths).', 'Your open document is not changed.'].map(t => el('li', { text: t }))));
    const go = el('button', { type: 'button', class: 'btn primary', 'data-act': 'pdfa-make', text: 'Make PDF/A' });
    go.onclick = () => { closeSheet(true); onMake(); };
    b.append(el('div', { class: 'row save-actions' }, go, el('button', { type: 'button', class: 'btn', text: 'Cancel', onclick: () => closeSheet() })));
  }, { compact: true, kind: 'pdfa' });
}
// a document that cannot be a true PDF/A file: why, in a sheet of its own
export function showRefusal(e) {
  openSheet('Not converted to PDF/A', (bb) => {
    bb.append(el('p', { class: 'hint', text: 'This document cannot be made a true PDF/A file here:' }), el('ul', { class: 'pdfa-why' }, ...e.reasons.map(t => el('li', { text: t }))));
    bb.append(el('button', { type: 'button', class: 'btn primary', text: 'OK', onclick: () => closeSheet() }));
  }, { compact: true, kind: 'pdfa-no' });
}
