import openpyxl
B=r'd:\MUKESRA\Contoh dokumen Pensiun\\'
wb=openpyxl.load_workbook(B+'01 - 16-12-2026_Nominatif_pegawai.xlsx',read_only=True); rows=list(wb.worksheets[0].iter_rows(values_only=True)); h=list(rows[1]); R=rows[2:]
db={str(r[h.index('NIP')]):r for r in R}
t=openpyxl.load_workbook(B+'testing_import\\03_partial_update_kolom_tertentu.xlsx').active
for i,r in enumerate(t.iter_rows(min_row=2,values_only=True),start=2):
    d=db.get(r[0])
    print(i, 'indb' if d else 'NOT', (r[1]==(d[h.index('NAMA SATKER')] if d else None)), r[2]==(d[h.index('NOMOR HP')] if d else None), r[3], d[h.index('TMT GOLONGAN')] if d else None)
p=openpyxl.load_workbook(B+'testing_import\\05_periode_atau_layanan_berbeda.xlsx').active
print([ (r[11], r[1][:10]) for r in p.iter_rows(min_row=2,values_only=True)])
