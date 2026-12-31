import openpyxl, collections, re
B=r'd:\MUKESRA\Contoh dokumen Pensiun\\'
def load(fn, hdr):
    wb=openpyxl.load_workbook(B+fn,read_only=True); ws=wb.worksheets[0]
    rows=list(ws.iter_rows(values_only=True)); return rows[hdr-1], rows[hdr:]
h1,r1=load('01 - 16-12-2026_Nominatif_pegawai.xlsx',2)
h2,r2=load('02 - 17 DES 26-Nominatif Pensiun  2027.xlsx',1)
h3,r3=load('03 - Nominatif_pegawai_2026-11-25 - eks instansi asal.xlsx',2)
h4,r4=load('04 - SIASN Pemberhentian.xlsx',4)
print(len(r1),len(r2),len(r3),len(r4))
def nipcol(h): return h.index('NIP')
for n,h,r in [(1,h1,r1),(2,h2,r2),(3,h3,r3),(4,h4,r4)]:
    i=nipcol(h); nips=[str(x[i]).strip() if x[i] is not None else '' for x in r]
    nz=[x for x in nips if x]
    c=collections.Counter(nz)
    bad=[x for x in nz if not re.fullmatch(r'\d{18}',x)]
    print(n,'rows',len(r),'nonempty',len(nz),'uniq',len(c),'dups',sum(1 for v in c.values() if v>1),'bad',len(bad),bad[:5], 'types',collections.Counter(type(x[i]).__name__ for x in r))
s=[set(str(x[nipcol(h)]).strip() for x in r if x[nipcol(h)]) for h,r in [(h1,r1),(h2,r2),(h3,r3),(h4,r4)]]
print('2 in 1',len(s[1]&s[0]),'4 in 1',len(s[3]&s[0]),'4 in 2',len(s[3]&s[1]),'3 in 1',len(s[2]&s[0]))
i=h2.index('TMT Pensiun'); print(collections.Counter(' '.join(str(x[i]).split()[1:]) for x in r2))
j=h4.index('TMT Pensiun'); print(collections.Counter(str(x[j])[:7] for x in r4))
print(collections.Counter(x[h4.index('Jenis Pemberhentian')] for x in r4))
print(collections.Counter(x[h4.index('Jenis Detail Pemberhentian')] for x in r4).most_common(6))
print([ (h,r4[0][k]) for k,h in enumerate(h4)])
print([ (h,r2[0][k]) for k,h in enumerate(h2)])
# tail rows / blank rows in 1
print(r1[-1][:4], r2[-1][:4], r4[-1][:4])
print(collections.Counter(x[h1.index('KAWASAN SDM')] for x in r1).most_common(10))
print(collections.Counter(x[h1.index('KEDUDUKAN HUKUM')] for x in r1).most_common(5), collections.Counter(x[h1.index('STATUS PEGAWAI')] for x in r1).most_common(5))
