import openpyxl, re
OUT=r'd:\MUKESRA\Contoh dokumen Pensiun\testing_import\\'
al={'nip':['nip','nip baru','nip18','nip pegawai','nomor induk pegawai'],'nama':['nama','nama lengkap','nama pegawai','nama pns'],'no_hp':['no hp','nomor hp','hp','telepon','no telp','whatsapp'],'email':['email','email dinas','surel'],'jabatan':['jabatan','nama jabatan','jabatan terakhir'],'pangkat_golongan':['pangkat golongan','pangkat','golongan','gol ruang'],'tmt_golongan':['tmt golongan','tmt gol','tmt pangkat'],'tgl_pensiun_simpeg':['tgl pensiun simpeg','tanggal pensiun','estimasi pensiun'],'jenis_pemberhentian':['jenis pemberhentian','jenis pensiun','alasan berhenti'],'tmt_pensiun':['tmt pensiun','tmt'],'instansi_asal':['instansi asal','instansi asal sebelum brin','eks instansi','instansi lama'],'instansi_penerima':['instansi penerima','instansi tujuan','tujuan mutasi'],'unit_kerja':['unit kerja','nama satker','satker','satuan kerja'],'unit_kerja_existing':['unit kerja existing','unit kerja','nama satker','satker'],'unor':['unor','unit organisasi','nama unor'],'lksdm':['lksdm','kawasan sdm','kode lksdm','layanan kawasan sdm'],'status_kepegawaian':['status kepegawaian','kedudukan hukum','status pegawai'],'no_sk_pensiun':['no sk pensiun','no sk','nomor sk'],'tmt_mutasi':['tmt mutasi','tmt'],'keterangan':['keterangan','ket','catatan']}
ent={'PEGAWAI':['nip','nama','no_hp','email','jabatan','pangkat_golongan','tmt_golongan','tgl_pensiun_simpeg','instansi_asal','unit_kerja','unor','lksdm','status_kepegawaian'],
'PENSIUN':['nip','nama','no_hp','jenis_pemberhentian','tmt_pensiun','instansi_asal','unit_kerja','lksdm','no_sk_pensiun','keterangan'],
'MUTASI':['nip','nama','no_hp','jabatan','instansi_penerima','tmt_mutasi','tmt_sk_pemberhentian','instansi_asal','unit_kerja_existing','lksdm','sk_mutasi_url','keterangan']}
def auto(headers,proc):
    used=set();m={}
    for h in headers:
        n=re.sub(r'[^a-z0-9]+',' ',str(h or '').lower()).strip(); mt=''
        for f in ent[proc]:
            if f in used: continue
            if n==f.replace('_',' ') or n in al.get(f,[]): mt=f;break
        m[h]=mt
        if mt: used.add(mt)
    return {k:v for k,v in m.items() if v}
import sys
for fn,proc,hr in [('01_import_awal_master.xlsx','PEGAWAI',2),('03_partial_update_kolom_tertentu.xlsx','PEGAWAI',1),('05_periode_atau_layanan_berbeda.xlsx','PENSIUN',1),('05c_layanan_mutasi_nip_sama.xlsx','MUTASI',1),('06_kolom_banyak_header_beda.xlsx','PEGAWAI',2),('09_salah_target_master.xlsx','PEGAWAI',1),('09_salah_target_master.xlsx','MUTASI',1)]:
    ws=openpyxl.load_workbook(OUT+fn).active
    h=[c.value for c in ws[hr]]
    print(fn,proc,auto(h,proc))
