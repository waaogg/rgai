"""Bounded, local plain-text extraction. No paths or commands come from uploads."""
import sys,io,logging,re,zipfile
from pathlib import Path
from xml.etree import ElementTree as XML
if sys.platform=='linux':
 import resource
 resource.setrlimit(resource.RLIMIT_CPU,(3,3))
 resource.setrlimit(resource.RLIMIT_AS,(176<<20,176<<20))
 resource.setrlimit(resource.RLIMIT_FSIZE,(0,0))
logging.disable(logging.CRITICAL)
body=io.BytesIO(sys.stdin.buffer.read(10*1024*1024+1))
if body.getbuffer().nbytes>10*1024*1024:sys.exit(1)
kind=sys.argv[1]
def chunks():
 if kind=='pdf':
  sys.path.insert(0,str(Path(__file__).with_name('pdf-reader.zip')))
  from pypdf import PdfReader
  doc=PdfReader(body,strict=False)
  if doc.is_encrypted:return
  for i,page in enumerate(doc.pages):
   if i>=64:break
   yield page.extract_text() or ''
  return
 if kind not in ('docx','xlsx','pptx'):return
 with zipfile.ZipFile(body) as z:
  eligible=re.compile(r'(?:word/document|xl/(?:sharedStrings|worksheets/sheet\d+)|ppt/slides/slide\d+)\.xml')
  budget=5*1024*1024
  for part in z.infolist():
   if not eligible.fullmatch(part.filename) or part.file_size>budget:continue
   xml=z.read(part)
   budget-=len(xml)
   if b'<!' in xml or b'\x00' in xml:continue
   for _,e in XML.iterparse(io.BytesIO(xml),events=('end',)):
    if e.tag.rsplit('}',1)[-1] in ('t','v') and e.text:yield e.text
    e.clear()
left=6500
for chunk in chunks():
 text=chunk.strip()[:left]
 if text:
  sys.stdout.buffer.write((text+'\n').encode('utf-8','replace'))
  left-=len(text)+1
 if left<=0:break
