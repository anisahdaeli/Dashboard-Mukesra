import openpyxl, glob, os, re, hashlib
OUT=r'd:\MUKESRA\Contoh dokumen Pensiun\testing_import'
for f in sorted(glob.glob(OUT+'\\*.xlsx')):
    wb=openpyxl.load_workbook(f); ws=wb.active
    rows=list(ws.iter_rows(values_only=True))
    hdr_i = 1 if rows[0][1] is None and rows[0][0] and str(rows[0][0]).startswith('UNIT') else 0
    h=rows[hdr_i]; data=rows[hdr_i+1:]
    ni=h.index('NIP') if 'NIP' in h else (h.index('NIP Baru') if 'NIP Baru' in h else None)
    types={type(r[ni]).__name__ for r in data}
    sci=[r[ni] for r in data if re.search(r'[eE]\+',str(r[ni]))]
    print(os.path.basename(f), 'sheet',ws.title,'hdrRow',hdr_i+1,'data',len(data),'cols',len(h),'nipTypes',types,'sci',len(sci), os.path.getsize(f))
