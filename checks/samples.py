"""Minimal, synthetic documents for the loopback tests. No personal data."""
from pathlib import Path
from zipfile import ZipFile,ZIP_DEFLATED
root=Path(__file__).resolve().parents[1]/"temp"
root.mkdir(parents=True,exist_ok=True)
for suffix,entry in (("docx","word/document.xml"),("xlsx","xl/workbook.xml"),("pptx","ppt/presentation.xml"),("docx-unsafe","word/document.xml")):
 with ZipFile(root/("sample."+suffix),"w",ZIP_DEFLATED) as z:
  z.writestr("[Content_Types].xml","<Types/>")
  z.writestr(entry,"<test/>")
  if "unsafe" in suffix:z.writestr("word/vbaProject.bin",b"test marker only")
(root/"sample.pdf").write_bytes(b"%PDF-1.4\n%empty test\n%%EOF\n")
