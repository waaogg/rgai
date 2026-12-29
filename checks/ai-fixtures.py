"""Non-personal, minimal test files for the offline staff reader."""
from pathlib import Path
from zipfile import ZipFile,ZIP_DEFLATED
root=Path(__file__).resolve().parents[1]/'temp/assist-fixtures'
root.mkdir(parents=True,exist_ok=True)
for kind,main,content in [('docx','word/document.xml','word/document.xml'),('xlsx','xl/workbook.xml','xl/worksheets/sheet1.xml'),('pptx','ppt/presentation.xml','ppt/slides/slide1.xml')]:
 with ZipFile(root/('fixture.'+kind),'w',ZIP_DEFLATED) as z:
  z.writestr('[Content_Types].xml','<Types/>')
  if main!=content:z.writestr(main,'<root/>')
  z.writestr(content,'<root><t>样本标记 '+kind+'</t></root>')
payload=b'BT /F1 14 Tf 28 180 Td (Desk sample PDF) Tj ET'
parts=[b'<< /Type /Catalog /Pages 2 0 R >>',b'<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
 b'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 320 240] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
 b'<< /Length %d >>\nstream\n'%len(payload)+payload+b'\nendstream',b'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>']
buf=b'%PDF-1.4\n'
table=b'xref\n0 6\n0000000000 65535 f \n'
for n,part in enumerate(parts,1):
 table+=b'%010d 00000 n \n'%len(buf)
 buf+=b'%d 0 obj\n'%n+part+b'\nendobj\n'
buf+=table+b'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n%d\n'%len(buf)+b'%%EOF\n'
(root/'fixture.pdf').write_bytes(buf)
print('PASS generated four independent local attachment fixtures')
